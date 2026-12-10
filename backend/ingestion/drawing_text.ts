import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { nowIso, withTransaction } from '../db/client.ts';
import { canonicalizeTcsIdentifier } from '../normalisation/identifiers.ts';
import { normalizeLengthUnit } from '../normalisation/units.ts';
import { extractPdfLines, type PdfLine } from './pdf_parser.ts';

const TCS_TAG_REGEX = /\b(?:TCS|TYPE)[-\s_]?0*\d+[A-Z]?\b/gi;
const DIM_REGEX = /(\d+(?:\.\d+)?)\s*(m|mm|cm)\b/gi;

export function extractDrawingTextFacts(lines: PdfLine[]) {
  const results: Array<{
    location: {
      page_number: number;
      bbox_x0: number;
      bbox_y0: number;
      bbox_x1: number;
      bbox_y1: number;
      locator_text: string;
    };
    parameter: string;
    raw_text: string;
    value_text: string;
    value_decimal: string | null;
    unit: string | null;
    confidence: string;
    normalisation_metadata: Record<string, unknown>;
  }> = [];

  for (const line of lines) {
    const tcsMatches = line.text.match(TCS_TAG_REGEX) || [];
    for (const rawTcs of tcsMatches) {
      const canonical = canonicalizeTcsIdentifier(rawTcs);
      if (!canonical) continue;
      results.push({
        location: {
          page_number: line.pageNumber,
          bbox_x0: line.bbox.x0,
          bbox_y0: line.bbox.y0,
          bbox_x1: line.bbox.x1,
          bbox_y1: line.bbox.y1,
          locator_text: `Drawing Page ${line.pageNumber}: ${line.text.slice(0, 100)}`,
        },
        parameter: 'drawing_tcs_tag',
        raw_text: rawTcs,
        value_text: canonical,
        value_decimal: null,
        unit: null,
        confidence: '0.85',
        normalisation_metadata: {
          embedded_text_only: true,
          page_width: line.pageWidth,
          page_height: line.pageHeight,
        },
      });
    }

    if (
      line.text.toLowerCase().includes('carriageway') ||
      line.text.toLowerCase().includes('width') ||
      line.text.toLowerCase().includes('shoulder')
    ) {
      const dimMatches = [...line.text.matchAll(DIM_REGEX)];
      for (const m of dimMatches) {
        const norm = normalizeLengthUnit(m[1], m[2]);
        results.push({
          location: {
            page_number: line.pageNumber,
            bbox_x0: line.bbox.x0,
            bbox_y0: line.bbox.y0,
            bbox_x1: line.bbox.x1,
            bbox_y1: line.bbox.y1,
            locator_text: `Drawing Page ${line.pageNumber}: ${line.text.slice(0, 100)}`,
          },
          parameter: 'drawing_dimension_text',
          raw_text: m[0],
          value_text: norm.canonicalValue,
          value_decimal: norm.canonicalValue,
          unit: norm.canonicalUnit,
          confidence: '0.78',
          normalisation_metadata: {
            embedded_text_only: true,
            note: 'Extracted from embedded drawing text only; no geometric interpretation.',
            page_width: line.pageWidth,
            page_height: line.pageHeight,
          },
        });
      }
    }
  }

  return results;
}

export async function parseAndPersistDrawingText(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    filePath: string;
  }
): Promise<{ factCount: number; hasTextLayer: boolean; parseStatus: 'parsed' | 'partial' }> {
  const buffer = fs.readFileSync(params.filePath);
  const { hasTextLayer, lines } = await extractPdfLines(buffer);

  if (!hasTextLayer) {
    db.prepare(`UPDATE documents SET has_text_layer = 0, parse_status = 'partial' WHERE id = ?`).run(
      params.documentId
    );
    return { factCount: 0, hasTextLayer: false, parseStatus: 'partial' };
  }

  const extracted = extractDrawingTextFacts(lines);
  const ts = nowIso();

  withTransaction(db, () => {
    const insertLoc = db.prepare(`
      INSERT INTO source_locations (
        id, document_id, page_number, sheet_name, cell_address,
        bbox_x0, bbox_y0, bbox_x1, bbox_y1, locator_text, created_at
      ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?)
    `);
    const insertFact = db.prepare(`
      INSERT INTO facts (
        id, project_id, document_id, source_location_id, entity_id,
        parameter, raw_text, value_text, value_decimal, value_integer,
        unit, extraction_method, confidence, normalisation_metadata, created_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, 'drawing_text', ?, ?, ?)
    `);

    for (const item of extracted) {
      const locId = randomUUID();
      insertLoc.run(
        locId,
        params.documentId,
        item.location.page_number,
        String(item.location.bbox_x0),
        String(item.location.bbox_y0),
        String(item.location.bbox_x1),
        String(item.location.bbox_y1),
        item.location.locator_text,
        ts
      );
      insertFact.run(
        randomUUID(),
        params.projectId,
        params.documentId,
        locId,
        item.parameter,
        item.raw_text,
        item.value_text,
        item.value_decimal,
        item.unit,
        item.confidence,
        JSON.stringify(item.normalisation_metadata),
        ts
      );
    }

    db.prepare(`UPDATE documents SET has_text_layer = 1, parse_status = ? WHERE id = ?`).run(
      extracted.length > 0 ? 'parsed' : 'partial',
      params.documentId
    );
  });

  return {
    factCount: extracted.length,
    hasTextLayer: true,
    parseStatus: extracted.length > 0 ? 'parsed' : 'partial',
  };
}
