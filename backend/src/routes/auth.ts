import crypto from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.ts';
import type { App } from '../app.ts';
import { now } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { clearSessionCookie, createSession, destroySession, hashPassword, requireUser, SESSION_COOKIE, setSessionCookie, verifyPassword } from '../lib/auth.ts';
import { newId, removeUserDir } from '../lib/storage.ts';

const Register = z.object({
  email: z.email().max(200),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60).default(''),
});
const Login = z.object({ email: z.string().max(200), password: z.string().max(200) });

export default async function authRoutes(app: App) {
  const { db } = app.ctx;
  const authLimit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.post('/api/auth/register', authLimit, async (req, reply) => {
    const body = Register.parse(req.body);
    const exists = db.prepare('SELECT 1 FROM users WHERE email = ?').get(body.email);
    if (exists) throw new HttpError(409, 'An account with this email already exists', 'email_taken');
    const id = newId('usr');
    const ts = now();
    db.prepare('INSERT INTO users (id, email, password_hash, first_name, last_name, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, body.email.toLowerCase(), await hashPassword(body.password), body.firstName, body.lastName, ts);
    db.prepare('INSERT INTO profiles (user_id, updated_at) VALUES (?, ?)').run(id, ts);
    const s = createSession(db, id);
    setSessionCookie(reply, s.token, s.expires);
    return reply.code(201).send({ user: { id, email: body.email.toLowerCase(), firstName: body.firstName, lastName: body.lastName, createdAt: ts } });
  });

  app.post('/api/auth/login', authLimit, async (req, reply) => {
    const body = Login.parse(req.body);
    const row = db.prepare('SELECT id, email, password_hash, first_name, last_name, created_at FROM users WHERE email = ?').get(body.email.trim()) as
      { id: string; email: string; password_hash: string; first_name: string; last_name: string; created_at: string } | undefined;
    // Always run a hash to keep timing similar for unknown emails.
    const ok = row ? await verifyPassword(body.password, row.password_hash) : (await hashPassword(body.password), false);
    if (!row || !ok) throw new HttpError(401, 'Email or password is incorrect', 'invalid_credentials');
    const s = createSession(db, row.id);
    setSessionCookie(reply, s.token, s.expires);
    return { user: { id: row.id, email: row.email, firstName: row.first_name, lastName: row.last_name, createdAt: row.created_at } };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    destroySession(db, req.cookies[SESSION_COOKIE]);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => ({ user: requireUser(req) }));

  app.patch('/api/auth/me', async (req) => {
    const user = requireUser(req);
    const body = z.object({ firstName: z.string().trim().min(1).max(60), lastName: z.string().trim().max(60) }).parse(req.body);
    db.prepare('UPDATE users SET first_name = ?, last_name = ? WHERE id = ?').run(body.firstName, body.lastName, user.id);
    return { user: { ...user, ...body } };
  });

  app.delete('/api/auth/account', async (req, reply) => {
    const user = requireUser(req);
    const body = z.object({ password: z.string() }).parse(req.body);
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as { password_hash: string };
    if (!(await verifyPassword(body.password, row.password_hash))) throw new HttpError(403, 'Password is incorrect', 'invalid_credentials');
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id); // cascades to all user rows
    await removeUserDir(user.id);
    clearSessionCookie(reply);
    return { ok: true };
  });

  /**
   * Password reset. Always answers the same way (no account enumeration). Tokens are random,
   * stored hashed, single-use and valid for 30 minutes. Delivery: no email provider is configured,
   * so in development the link is printed to the server console; in production it is not sent.
   */
  app.post('/api/auth/forgot-password', { config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req) => {
    const { email } = z.object({ email: z.string().max(200) }).parse(req.body);
    const row = db.prepare('SELECT id FROM users WHERE email = ?').get(email.trim().toLowerCase()) as { id: string } | undefined;
    if (row) {
      const token = crypto.randomBytes(32).toString('base64url');
      const ts = new Date();
      db.prepare('DELETE FROM password_resets WHERE user_id = ? OR expires_at < ?').run(row.id, ts.toISOString());
      db.prepare('INSERT INTO password_resets (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
        .run(sha256(token), row.id, new Date(ts.getTime() + 30 * 60_000).toISOString(), ts.toISOString());
      const link = `${config.appOrigin}/reset-password?token=${token}`;
      if (config.mail.devConsole) console.info(`[fitme] password reset link (development only, no email provider configured): ${link}`);
      else req.log.warn('Password reset requested but no email provider is configured; link not delivered');
    }
    return { ok: true, delivery: config.mail.devConsole ? 'dev-console' : 'unavailable' };
  });

  app.post('/api/auth/reset-password', authLimit, async (req, reply) => {
    const body = z.object({ token: z.string().min(20).max(200), password: Register.shape.password }).parse(req.body);
    const row = db.prepare('SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?').get(sha256(body.token)) as { user_id: string; expires_at: string; used_at: string | null } | undefined;
    if (!row || row.used_at || row.expires_at < new Date().toISOString()) throw new HttpError(400, 'This reset link is invalid or has expired. Request a new one.', 'invalid_token');
    const hash = await hashPassword(body.password);
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, row.user_id);
      db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ?').run(now(), sha256(body.token));
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.user_id); // sign out everywhere
      db.exec('COMMIT');
    } catch (err) { db.exec('ROLLBACK'); throw err; }
    const s = createSession(db, row.user_id);
    setSessionCookie(reply, s.token, s.expires);
    const user = db.prepare('SELECT id, email, first_name AS firstName, last_name AS lastName, created_at AS createdAt FROM users WHERE id = ?').get(row.user_id);
    return { user };
  });
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
