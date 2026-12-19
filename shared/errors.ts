export class AppError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.name = 'AppError';
    this.code = code;
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
