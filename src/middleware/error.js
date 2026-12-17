export function notFound(req, res) {
  res.status(404).json({ message: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message || "Something went wrong.";
  if (err.name === "MulterError") { status = 400; message = err.code === "LIMIT_FILE_SIZE" ? "Image must be 4MB or smaller." : message; }
  if (err.message === "Not allowed by CORS") status = 403;
  if (status >= 500) {
    console.error(err);
    if (process.env.NODE_ENV === "production") message = "Internal server error.";
  }
  res.status(status).json({ message, ...(err.errors ? { errors: err.errors } : {}) });
}
