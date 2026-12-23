// Log only fixed event labels. Database/ORM errors can contain SQL values or
// connection details, so do not serialize the caught error into application logs.
export function logFailure(context: string, _error?: unknown): void {
  console.error(context);
}
