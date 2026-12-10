import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export interface ErrorDetail {
  field?: string;
  issue: string;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details: ErrorDetail[];

  constructor(statusCode: number, code: string, message: string, details: ErrorDetail[] = []) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = (req as Request & { requestId?: string }).requestId || randomUUID();

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message,
      error: {
        code: err.code,
        message: err.message,
        request_id: requestId,
        details: err.details,
      },
    });
    return;
  }

  const mulErr = err as { code?: string; message?: string; status?: number; type?: string; field?: string };
  if (mulErr?.code === 'LIMIT_FILE_SIZE' || mulErr?.type === 'entity.too.large' || mulErr?.status === 413) {
    const message = 'Uploaded file exceeds the configured maximum size limit.';
    res.status(413).json({
      success: false,
      message,
      error: {
        code: 'UPLOAD_TOO_LARGE',
        message,
        request_id: requestId,
        details: [],
      },
    });
    return;
  }

  if (mulErr?.code === 'LIMIT_UNEXPECTED_FILE') {
    const message = `Unexpected upload field "${mulErr.field || 'unknown'}". Expected multipart field "files" or "file".`;
    res.status(400).json({
      success: false,
      message,
      error: {
        code: 'UNEXPECTED_FILE_FIELD',
        message,
        request_id: requestId,
        details: [],
      },
    });
    return;
  }

  if (
    mulErr?.code === 'LIMIT_FILE_COUNT' ||
    mulErr?.code === 'LIMIT_PART_COUNT' ||
    mulErr?.code === 'LIMIT_FIELD_COUNT' ||
    mulErr?.code === 'LIMIT_FIELD_KEY' ||
    mulErr?.code === 'LIMIT_FIELD_VALUE'
  ) {
    const message = mulErr.message || 'Multipart upload exceeded configured limits.';
    res.status(400).json({
      success: false,
      message,
      error: {
        code: 'UPLOAD_LIMIT_EXCEEDED',
        message,
        request_id: requestId,
        details: [],
      },
    });
    return;
  }

  if (
    typeof mulErr?.message === 'string' &&
    (mulErr.message.includes('Multipart:') || mulErr.message.includes('Unexpected end of form'))
  ) {
    const message = `Invalid multipart/form-data upload request: ${mulErr.message}`;
    res.status(400).json({
      success: false,
      message,
      error: {
        code: 'INVALID_MULTIPART_REQUEST',
        message,
        request_id: requestId,
        details: [],
      },
    });
    return;
  }

  if (mulErr?.type === 'entity.parse.failed' || (err instanceof SyntaxError && mulErr?.status === 400)) {
    const message = 'Malformed JSON request body.';
    res.status(400).json({
      success: false,
      message,
      error: {
        code: 'INVALID_JSON',
        message,
        request_id: requestId,
        details: [],
      },
    });
    return;
  }

  console.error(`[${requestId}] Unhandled error:`, err);
  const fallbackMessage = 'An unexpected error occurred while processing the request.';
  res.status(500).json({
    success: false,
    message: fallbackMessage,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: fallbackMessage,
      request_id: requestId,
      details: [],
    },
  });
}
