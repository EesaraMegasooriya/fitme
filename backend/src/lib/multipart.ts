import type { FastifyRequest } from 'fastify';
import { badRequest, HttpError } from './errors.ts';

/** Reads a multipart request with one optional image file and a JSON `data` field. */
export async function readUpload(req: FastifyRequest, opts: { requireFile?: boolean } = {}) {
  if (!req.isMultipart()) throw badRequest('Expected a multipart/form-data upload');
  let file: Buffer | null = null;
  let data: unknown = {};
  try {
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'image' || file) { await part.toBuffer(); continue; }
        file = await part.toBuffer();
      } else if (part.fieldname === 'data') {
        try { data = JSON.parse(String(part.value)); } catch { throw badRequest('Invalid form data'); }
      }
    }
  } catch (err) {
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') throw new HttpError(413, 'Image is too large. The limit is 15 MB.', 'too_large');
    throw err;
  }
  if (opts.requireFile && !file?.length) throw badRequest('Please attach an image');
  return { file: file?.length ? file : null, data };
}
