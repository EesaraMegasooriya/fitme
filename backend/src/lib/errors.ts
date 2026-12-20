/** Error with an HTTP status and a message that is safe to show users. */
export class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found`, 'not_found');
export const badRequest = (msg: string) => new HttpError(400, msg, 'bad_request');
export const unauthorized = () => new HttpError(401, 'Please sign in to continue', 'unauthorized');
