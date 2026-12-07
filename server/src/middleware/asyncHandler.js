// Express 4 does not catch rejected promises from route handlers,
// so wrap async handlers and forward errors to the error middleware.
export function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}
