import fs from 'node:fs';
import { Router } from 'express';
import multer from 'multer';
import type { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import { config } from '../../core/config.ts';
import { AppError } from '../../core/errors.ts';
import { resolveConfinedPath } from '../../core/security.ts';
import {
  getAuthorizedDocumentRecord,
  getSourceLocationRecord,
  ingestUploadedFiles,
  listProjectDocuments,
  reprocessSingleDocument,
  updateDocumentClassification,
} from '../../ingestion/inventory.ts';
import {
  buildWorkbookFromTabularBuffer,
  extractPreviewLinesForDocument,
  extractReadableStringsFromBinary,
} from '../../ingestion/multi_format_parser.ts';
import { evaluateProjectCompleteness } from '../../services/completeness.ts';
import { getProjectDiagnostics } from '../../services/diagnostics.ts';
import { compareProjectVersions } from '../../services/version_compare.ts';
import { requireAuth, requireProjectAccess, type AuthedRequest } from '../middleware/auth.ts';

function buildMergeRangeMap(ws: ExcelJS.Worksheet): Map<string, string> {
  const map = new Map<string, string>();
  const merges = (ws.model as { merges?: string[] })?.merges || [];
  for (const range of merges) {
    const [startAddr, endAddr] = range.split(':');
    if (!startAddr || !endAddr) continue;
    try {
      const s = ws.getCell(startAddr);
      const e = ws.getCell(endAddr);
      for (let r = Number(s.row); r <= Number(e.row); r++) {
        for (let c = Number(s.col); c <= Number(e.col); c++) {
          map.set(ws.getCell(r, c).address, range);
        }
      }
    } catch {
      map.set(startAddr, range);
    }
  }
  return map;
}

export function createDocumentsRouter(db: DatabaseSync): Router {
  const router = Router();
  const auth = requireAuth(db);

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxUploadBytes,
      files: 50,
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
      { name: 'files', maxCount: 50 },
      { name: 'file', maxCount: 50 },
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

  router.get('/projects/:projectId/completeness', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      res.json(evaluateProjectCompleteness(db, req.params.projectId));
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/version-compare', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      const baseline = typeof req.query.baseline === 'string' ? req.query.baseline : null;
      const target = typeof req.query.target === 'string' ? req.query.target : null;
      res.json(
        compareProjectVersions(db, {
          projectId: req.params.projectId,
          baselineVersion: baseline,
          targetVersion: target,
        })
      );
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:projectId/diagnostics', auth, (req: AuthedRequest, res, next) => {
    try {
      requireProjectAccess(db, req.params.projectId, req.user!, 'view_project');
      res.json(getProjectDiagnostics(db, req.params.projectId));
    } catch (err) {
      next(err);
    }
  });

  router.patch('/documents/:documentId/classification', auth, (req: AuthedRequest, res, next) => {
    try {
      const doc = getAuthorizedDocumentRecord(db, req.params.documentId);
      requireProjectAccess(db, String(doc.project_id), req.user!, 'upload_document');
      const { document_type, version_tag } = (req.body || {}) as {
        document_type?: string;
        version_tag?: string | null;
      };
      if (!document_type) {
        throw new AppError(400, 'MISSING_DOCUMENT_TYPE', 'document_type is required.');
      }
      const updated = updateDocumentClassification(db, {
        documentId: req.params.documentId,
        actorUserId: req.user!.id,
        documentType: document_type,
        versionTag: version_tag,
      });
      res.json({ document: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/documents/:documentId/reprocess', auth, async (req: AuthedRequest, res, next) => {
    try {
      const doc = getAuthorizedDocumentRecord(db, req.params.documentId);
      requireProjectAccess(db, String(doc.project_id), req.user!, 'start_processing');
      const updated = await reprocessSingleDocument(db, {
        documentId: req.params.documentId,
        actorUserId: req.user!.id,
      });
      res.json({ document: updated });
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
      const lowerFilename = String(doc.filename).toLowerCase();
      const isSpreadsheet =
        mime.includes('spreadsheetml') ||
        mime === 'application/vnd.ms-excel' ||
        mime === 'application/vnd.ms-excel.sheet.macroenabled.12' ||
        mime === 'text/csv' ||
        mime === 'text/tab-separated-values' ||
        lowerFilename.endsWith('.xlsx') ||
        lowerFilename.endsWith('.xlsm') ||
        lowerFilename.endsWith('.xls') ||
        lowerFilename.endsWith('.csv') ||
        lowerFilename.endsWith('.tsv');

      if (req.query.preview === 'text') {
        if (mime === 'application/pdf' || lowerFilename.endsWith('.pdf')) {
          const { extractPdfLines } = await import('../../ingestion/pdf_parser.ts');
          const buf = fs.readFileSync(filePath);
          const parsed = await extractPdfLines(buf);
          res.json({
            document_id: doc.id,
            filename: doc.filename,
            mime_type: mime,
            total_pages: Math.max(1, parsed.pageCount),
            note: parsed.hasTextLayer ? null : 'PDF lacks an embedded text layer.',
            lines: parsed.lines.map((l) => ({ page_number: l.pageNumber, text: l.text })),
          });
          return;
        }
        const preview = extractPreviewLinesForDocument({
          filePath,
          mimeType: mime,
          filename: String(doc.filename),
        });
        res.json({
          document_id: doc.id,
          filename: doc.filename,
          mime_type: mime,
          total_pages: preview.total_pages,
          note: preview.note,
          lines: preview.lines,
        });
        return;
      }

      if (isSpreadsheet && req.query.preview === 'sheet') {
        let wb: ExcelJS.Workbook;
        if (
          lowerFilename.endsWith('.csv') ||
          lowerFilename.endsWith('.tsv') ||
          lowerFilename.endsWith('.xls') ||
          mime === 'text/csv' ||
          mime === 'text/tab-separated-values' ||
          mime === 'application/vnd.ms-excel'
        ) {
          const buf = fs.readFileSync(filePath);
          const isCsv =
            lowerFilename.endsWith('.csv') ||
            lowerFilename.endsWith('.tsv') ||
            mime === 'text/csv' ||
            mime === 'text/tab-separated-values';
          const built = await buildWorkbookFromTabularBuffer(buf, isCsv ? 'csv' : 'xls', String(doc.filename));
          if (built.isBinaryLegacyXls) {
            wb = new ExcelJS.Workbook();
            const ws = wb.addWorksheet('ExtractedText');
            ws.addRow(['Legacy Binary .xls Extracted Line']);
            for (const line of extractReadableStringsFromBinary(buf).slice(0, 200)) {
              ws.addRow([line]);
            }
          } else {
            wb = built.workbook;
          }
        } else {
          wb = new ExcelJS.Workbook();
          await wb.xlsx.readFile(filePath);
        }

        const requestedSheet = typeof req.query.sheet === 'string' ? req.query.sheet : wb.worksheets[0]?.name;
        const ws = wb.worksheets.find((s) => s.name === requestedSheet) || wb.worksheets[0];
        if (!ws) {
          throw new AppError(404, 'SHEET_NOT_FOUND', 'Requested worksheet not found.');
        }
        const mergeLookup = buildMergeRangeMap(ws);
        const sheetMerges = (ws.model as { merges?: string[] })?.merges || [];
        const rows: Array<{
          row_number: number;
          cells: Array<{
            address: string;
            col: number;
            value: string;
            formula: string | null;
            numFmt: string | null;
            mergedRange: string | null;
          }>;
        }> = [];
        ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
          if (rowNumber > 250) return;
          const cells: Array<{
            address: string;
            col: number;
            value: string;
            formula: string | null;
            numFmt: string | null;
            mergedRange: string | null;
          }> = [];
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            if (colNumber > 16) return;
            const rawVal = cell.value;
            const isFormula = Boolean(rawVal && typeof rawVal === 'object' && 'result' in rawVal);
            const formula = isFormula && (rawVal as { formula?: string }).formula
              ? `=${(rawVal as { formula?: string }).formula}`
              : null;
            const val = isFormula
              ? String((rawVal as { result?: unknown }).result ?? '')
              : cell.text || String(rawVal ?? '');
            cells.push({
              address: cell.address,
              col: colNumber,
              value: val,
              formula,
              numFmt: cell.numFmt ? String(cell.numFmt) : null,
              mergedRange: mergeLookup.get(cell.address) || null,
            });
          });
          rows.push({ row_number: rowNumber, cells });
        });
        res.json({
          document_id: doc.id,
          filename: doc.filename,
          sheet_names: wb.worksheets.map((s) => s.name),
          active_sheet: ws.name,
          merges: sheetMerges,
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
