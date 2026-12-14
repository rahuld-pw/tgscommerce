/** Expected business errors. `code` is stable and safe to show/map; `status` hints the HTTP status. */
export class DomainError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
    public readonly status = 400,
    public readonly details?: unknown,
  ) {
    super(message ?? code);
    this.name = 'DomainError';
  }
}

export const notFound = (what: string) => new DomainError('not_found', `${what} not found`, 404);
export const forbidden = (message = 'forbidden') => new DomainError('forbidden', message, 403);
export const conflict = (message: string) => new DomainError('conflict', message, 409);
export const invalid = (message: string, details?: unknown) =>
  new DomainError('invalid', message, 422, details);
