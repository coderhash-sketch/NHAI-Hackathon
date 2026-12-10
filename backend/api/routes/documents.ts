import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../../core/config.ts';
import { AppError } from '../../core/errors.ts';
import { resolveConfinedPath } from '../../core/security.ts';
import {
  getAuthorizedDocumentRecord,
  getSourceLocationRecord,
  ingestUploadedFiles,
  listProjectDocuments,
} from '../../ingestion/inventory.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';
import ExcelJS from 'exceljs';

export function createDocumentsRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 20,
    },
  });

  router.post(
    '/projects/:projectId/documents',
    auth,
    (req: AuthedRequest, _res, next) => {
      try {
        requireProjectAccess(db, req.params.projectId, req.user!, 'upload_document');
        next();
      } catch (err) {
        next(err);
      }
    },
    upload.fields([
      { name: 'files', maxCount: 20 },
      { name: 'file', maxCount: 20 },
    ]),
    async (req: AuthedRequest, res, next) => {
      try {
        const fileMap = req.files as Record<string, Express.Multer.File[]> | undefined;
        const files = [...(fileMap?.files || []), ...(fileMap?.file || [])];
        if (files.length === 0) {
          throw new AppError(400, 'NO_FILES_PROVIDED', 'At least one file must be uploaded.');
        }

        const versionTag = typeof req.body?.version_tag === 'string' ? req.body.version_tag : null;
        const outcome = await ingestUploadedFiles(db, {
          projectId: req.params.projectId,
          actorUserId: req.user!.id,
          files: files.map((f) => ({
            originalname: f.originalname,
            mimetype: f.mimetype,
            buffer: f.buffer,
            size: f.size,
          })),
          versionTag,
        });

        const uploadedItems = outcome.results.filter((r) => r.status === 'uploaded');
        const duplicateItems = outcome.results.filter((r) => r.status === 'duplicate_warning');
        const rejectedItems = outcome.results.filter((r) => r.status === 'rejected');

        if (uploadedItems.length === 0 && duplicateItems.length === 0 && rejectedItems.length > 0) {
          const firstErr = rejectedItems[0]?.error;
          const status =
            firstErr?.code === 'UPLOAD_TOO_LARGE'
              ? 413
              : firstErr?.code === 'UNSUPPORTED_FILE_TYPE'
                ? 415
                : 400;
          const message = firstErr?.message || 'Uploaded document could not be processed.';
          res.status(status).json({
            success: false,
            status: 'rejected',
            filename: rejectedItems[0]?.filename || null,
            message,
            error: {
              code: firstErr?.code || 'UPLOAD_REJECTED',
              message,
              request_id: req.requestId,
              details: rejectedItems.map((r) => ({
                field: r.filename,
                issue: r.error?.message || 'Rejected',
              })),
            },
            results: outcome.results,
            warnings: outcome.warnings,
          });
          return;
        }

        if (uploadedItems.length > 0) {
          const primary = uploadedItems[0];
          const primaryDoc = primary?.document as { id?: string; filename?: string } | undefined;
          res.status(201).json({
            success: true,
            document_id: primaryDoc?.id || null,
            filename: primaryDoc?.filename || primary?.filename || null,
            status: 'uploaded',
            message:
              uploadedItems.length === 1
                ? 'Document uploaded successfully'
                : `${uploadedItems.length} documents uploaded successfully`,
            results: outcome.results,
            warnings: outcome.warnings,
          });
          return;
        }

        const primaryDup = duplicateItems[0];
        const dupDoc = primaryDup?.document as { id?: string; filename?: string } | undefined;
        res.status(200).json({
          success: true,
          document_id: dupDoc?.id || null,
          filename: dupDoc?.filename || primaryDup?.filename || null,
          status: 'duplicate_warning',
          message: primaryDup?.warning || 'Duplicate document already inventoried.',
          results: outcome.results,
          warnings: outcome.warnings,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/projects/:projectId/documents', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      const data = listProjectDocuments(db, req.params.projectId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get('/documents/:documentId/source', auth, async (req: AuthedRequest, res, next) => {
    try {
      const doc = getAuthorizedDocumentRecord(db, req.params.documentId);
      requireProjectAccess(db, String(doc.project_id), req.user!, 'view_project');

      const filePath = resolveConfinedPath(config.uploadDir, String(doc.storage_key));
      if (!fs.existsSync(filePath)) {
        throw new AppError(404, 'SOURCE_FILE_MISSING', 'Stored source file could not be found.');
      }

      const mime = String(doc.mime_type);
      if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' && req.query.preview === 'sheet') {
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.readFile(filePath);
        const requestedSheet = typeof req.query.sheet === 'string' ? req.query.sheet : wb.worksheets[0]?.name;
        const ws = wb.worksheets.find((s) => s.name === requestedSheet) || wb.worksheets[0];
        if (!ws) {
          throw new AppError(404, 'SHEET_NOT_FOUND', 'Requested worksheet not found.');
        }
        const rows: Array<{ row_number: number; cells: Array<{ address: string; col: number; value: string }> }> = [];
        ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
          if (rowNumber > 250) return;
          const cells: Array<{ address: string; col: number; value: string }> = [];
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            if (colNumber > 16) return;
            const val =
              cell.value && typeof cell.value === 'object' && 'result' in cell.value
                ? String((cell.value as { result?: unknown }).result ?? '')
                : cell.text || String(cell.value ?? '');
            cells.push({
              address: cell.address,
              col: colNumber,
              value: val,
            });
          });
          rows.push({ row_number: rowNumber, cells });
        });
        res.json({
          document_id: doc.id,
          filename: doc.filename,
          sheet_names: wb.worksheets.map((s) => s.name),
          active_sheet: ws.name,
          rows,
        });
        return;
      }

      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(String(doc.filename))}"`);
      res.setHeader('Cache-Control', 'private, max-age=300');
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      next(err);
    }
  });

  router.get('/documents/:documentId/locations/:locationId', auth, (req: AuthedRequest, res, next) => {
    try {
      const doc = getAuthorizedDocumentRecord(db, req.params.documentId);
      requireProjectAccess(db, String(doc.project_id), req.user!, 'view_project');
      const location = getSourceLocationRecord(db, req.params.documentId, req.params.locationId);
      res.json(location);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
