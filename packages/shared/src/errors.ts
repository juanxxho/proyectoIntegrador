import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { logger } from "./logger.js";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends AppError {
  constructor(message: string, details?: unknown) {
    super(400, "BAD_REQUEST", message, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Autenticación requerida o token inválido.") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "No tienes permisos para realizar esta acción.") {
    super(403, "FORBIDDEN", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso no encontrado.") {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string) {
    super(409, "CONFLICT", message);
  }
}

interface PgLikeError {
  code?: string;
  constraint?: string;
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.headers["x-request-id"];

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
        requestId,
      },
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: {
        code: "VALIDATION_ERROR",
        message: "Los datos enviados no cumplen las validaciones requeridas.",
        details: err.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
        requestId,
      },
    });
    return;
  }

  // Handle Multer / file upload limits cleanly
  if (typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "LIMIT_FILE_SIZE") {
    res.status(413).json({
      error: {
        code: "FILE_TOO_LARGE",
        message: "El archivo supera el tamaño máximo permitido (5 MB).",
        requestId,
      },
    });
    return;
  }

  // Handle PostgreSQL constraint errors without leaking raw SQL
  const pgErr = err as PgLikeError;
  if (pgErr?.code === "23505") {
    res.status(409).json({
      error: {
        code: "DUPLICATE_RECORD",
        message: "Ya existe un registro con los mismos datos únicos.",
        requestId,
      },
    });
    return;
  }
  if (pgErr?.code === "23503") {
    res.status(400).json({
      error: {
        code: "INVALID_REFERENCE",
        message: "Referencia a un recurso inexistente.",
        requestId,
      },
    });
    return;
  }
  if (pgErr?.code === "23514") {
    res.status(400).json({
      error: {
        code: "CONSTRAINT_VIOLATION",
        message: "Los valores no cumplen las restricciones del sistema.",
        requestId,
      },
    });
    return;
  }

  logger.error({ err, requestId, path: req.path, method: req.method }, "Unhandled server error");

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "Error interno del servidor.",
      requestId,
    },
  });
}
