import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openPdfDocument } from './pdf_loader.ts';
import { parseChainage } from '../normalisation/chainage.ts';
import { parseIndianNumber } from '../normalisation/indian_numbers.ts';
import { normalizeLengthUnit } from '../normalisation/units.ts';
import { canonicalizeTcsIdentifier } from '../normalisation/identifiers.ts';
import { nowIso, withTransaction } from '../db/client.ts';

export interface PdfLine {
  pageNumber: number;
  pageWidth: number;
  pageHeight: number;
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export interface ExtractedFactDraft {
  location: {
    page_number: number;
    bbox_x0: number;
    bbox_y0: number;
    bbox_x1: number;
    bbox_y1: number;
    table_id?: string | null;
    row_index?: number | null;
    col_index?: number | null;
    locator_text: string;
  };
  facts: Array<{
    parameter: string;
    raw_text: string;
    value_text: string | null;
    value_decimal: string | null;
    value_integer: number | null;
    unit: string | null;
    extraction_method: 'pdf_text' | 'drawing_text';
    confidence: string;
    normalisation_metadata: Record<string, unknown>;
  }>;
}

export async function extractPdfLines(buffer: Buffer): Promise<{
  pageCount: number;
  hasTextLayer: boolean;
  lines: PdfLine[];
}> {
  const doc = await openPdfDocument(buffer);
  const lines: PdfLine[] = [];
  let totalChars = 0;

  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const viewport = page.getViewport({ scale: 1.0 });
      const textContent = await page.getTextContent();

      interface ItemBox {
        str: string;
        x0: number;
        y0: number;
        x1: number;
        y1: number;
      }

      const items: ItemBox[] = [];
      for (const rawItem of textContent.items) {
        if (!('str' in rawItem) || !rawItem.str.trim()) continue;
        totalChars += rawItem.str.trim().length;

        const tx = pdfjsLib.Util.transform(viewport.transform, rawItem.transform);
        const fontHeight = Math.max(Math.hypot(tx[2], tx[3]), rawItem.height || 10);
        const x0 = tx[4];
        const y1 = tx[5];
        const y0 = y1 - fontHeight;
        const x1 = x0 + (rawItem.width || rawItem.str.length * (fontHeight * 0.5));

        items.push({
          str: rawItem.str,
          x0: Math.max(0, Number(x0.toFixed(2))),
          y0: Math.max(0, Number(y0.toFixed(2))),
          x1: Math.min(viewport.width, Number(x1.toFixed(2))),
          y1: Math.min(viewport.height, Number(y1.toFixed(2))),
        });
      }

      items.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
      const grouped: ItemBox[][] = [];
      for (const item of items) {
        const lastGroup = grouped[grouped.length - 1];
        if (lastGroup && Math.abs(lastGroup[0].y0 - item.y0) <= 3.5) {
          lastGroup.push(item);
        } else {
          grouped.push([item]);
        }
      }

      for (const grp of grouped) {
        grp.sort((a, b) => a.x0 - b.x0);
        const text = grp.map((i) => i.str).join(' ').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const x0 = Math.min(...grp.map((i) => i.x0));
        const y0 = Math.min(...grp.map((i) => i.y0));
        const x1 = Math.max(...grp.map((i) => i.x1));
        const y1 = Math.max(...grp.map((i) => i.y1));
        lines.push({
          pageNumber: p,
          pageWidth: Number(viewport.width.toFixed(2)),
          pageHeight: Number(viewport.height.toFixed(2)),
          text,
          bbox: { x0, y0, x1, y1 },
        });
      }
    }

    return {
      pageCount: doc.numPages,
      hasTextLayer: totalChars > 20,
      lines,
    };
  } finally {
    const maybeDoc = doc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
    if (typeof maybeDoc.destroy === 'function') {
      await maybeDoc.destroy();
    } else if (typeof maybeDoc.cleanup === 'function') {
      await maybeDoc.cleanup();
    }
  }
}

const CHAINAGE_REGEX = /\b\d{1,4}\+\d{1,5}(?:\.\d+)?\b/g;
const TCS_REGEX = /\b(?:TCS|TYPE)[-\s_]?0*\d+[A-Z]?\b/i;

function detectSectionKind(
  text: string
):
  | 'service_road'
  | 'slip_road'
  | 'bridge'
  | 'culvert'
  | 'underpass'
  | 'junction'
  | 'toll_plaza'
  | 'retaining_wall'
  | 'section' {
  const lower = text.toLowerCase();
  if (lower.includes('service road') || /\bsr[-\s]?\d*/i.test(lower)) return 'service_road';
  if (lower.includes('slip road') || lower.includes('ramp')) return 'slip_road';
  if (lower.includes('major bridge') || lower.includes('minor bridge') || /\bmjb\b|\bmnb\b|\brob\b|\brub\b/i.test(lower)) {
    return 'bridge';
  }
  if (lower.includes('culvert') || /\bhpc\b|\bbox culvert\b/i.test(lower)) return 'culvert';
  if (lower.includes('underpass') || /\bvup\b|\blvup\b|\bpup\b|\bsvup\b/i.test(lower)) return 'underpass';
  if (lower.includes('junction') || lower.includes('interchange')) return 'junction';
  if (lower.includes('toll plaza')) return 'toll_plaza';
  if (lower.includes('retaining wall') || lower.includes('re wall')) return 'retaining_wall';
  return 'section';
}

function extractStructureIdentifier(text: string): string | null {
  const m = text.match(
    /\b(?:MJB|MNB|ROB|RUB|VUP|LVUP|SVUP|PUP|HPC|BC|CUL|BR|STR)[-\s_/]?\d+[A-Z]?\b/i
  );
  if (m) return m[0].toUpperCase().replace(/\s+/g, '-');
  return null;
}

function extractLengthAndWidth(textWithoutChainages: string): {
  lengthVal: string | null;
  lengthUnit: string | null;
  lengthRaw: string | null;
  lhsLength: string | null;
  rhsLength: string | null;
  widthVal: string | null;
  widthRaw: string | null;
} {
  let lhsLength: string | null = null;
  let rhsLength: string | null = null;

  const lhsMatch = textWithoutChainages.match(/\bLHS\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(m|km)?\b/i);
  const rhsMatch = textWithoutChainages.match(/\bRHS\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(m|km)?\b/i);

  if (lhsMatch) {
    const parsed = parseIndianNumber(lhsMatch[1]);
    if (parsed.valid && parsed.decimalStr) {
      lhsLength = normalizeLengthUnit(parsed.decimalStr, lhsMatch[2] || 'm').canonicalValue;
    }
  }
  if (rhsMatch) {
    const parsed = parseIndianNumber(rhsMatch[1]);
    if (parsed.valid && parsed.decimalStr) {
      rhsLength = normalizeLengthUnit(parsed.decimalStr, rhsMatch[2] || 'm').canonicalValue;
    }
  }

  let widthVal: string | null = null;
  let widthRaw: string | null = null;
  const widthMatch = textWithoutChainages.match(
    /(?:width|cw|carriageway)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*(m|mm)?/i
  );
  if (widthMatch) {
    const parsed = parseIndianNumber(widthMatch[1]);
    if (parsed.valid && parsed.decimalStr) {
      widthVal = normalizeLengthUnit(parsed.decimalStr, widthMatch[2] || 'm').canonicalValue;
      widthRaw = widthMatch[0];
    }
  }

  let lengthVal: string | null = null;
  let lengthUnit: string | null = null;
  let lengthRaw: string | null = null;

  const explicitLen = textWithoutChainages.match(
    /(?:len(?:gth)?|total)\s*[:=]?\s*([\d,]+(?:\.\d+)?)\s*(km|m|mtrs?|metres?)?/i
  );
  if (explicitLen) {
    const parsed = parseIndianNumber(explicitLen[1]);
    if (parsed.valid && parsed.decimalStr) {
      const norm = normalizeLengthUnit(parsed.decimalStr, explicitLen[2] || 'm');
      lengthVal = norm.canonicalValue;
      lengthUnit = norm.canonicalUnit;
      lengthRaw = explicitLen[0];
    }
  } else {
    const stripped = textWithoutChainages
      .replace(/(?:width|cw|carriageway)\s*[:=]?\s*\d+(?:\.\d+)?\s*(?:m|mm)?/gi, ' ')
      .replace(/\b(?:LHS|RHS)\s*[:=]?\s*[\d,]+(?:\.\d+)?\s*(?:m|km)?/gi, ' ')
      .replace(TCS_REGEX, ' ');

    const unitLen = stripped.match(/\b([\d,]+(?:\.\d+)?)\s*(km|m|mtrs?|metres?)\b/i);
    if (unitLen) {
      const parsed = parseIndianNumber(unitLen[1]);
      if (parsed.valid && parsed.decimalStr) {
        const norm = normalizeLengthUnit(parsed.decimalStr, unitLen[2]);
        lengthVal = norm.canonicalValue;
        lengthUnit = norm.canonicalUnit;
        lengthRaw = unitLen[0];
      }
    } else {
      const tokens = stripped.match(/\b[\d,]+(?:\.\d+)?\b/g) || [];
      const candidate = tokens.find((t, idx) => {
        const n = Number(t.replace(/,/g, ''));
        if (idx === 0 && tokens.length > 1 && Number.isInteger(n) && n <= 200) return false;
        return Number.isFinite(n) && n > 0;
      });
      if (candidate) {
        const parsed = parseIndianNumber(candidate);
        if (parsed.valid && parsed.decimalStr) {
          lengthVal = parsed.decimalStr;
          lengthUnit = 'm';
          lengthRaw = candidate;
        }
      }
    }
  }

  return { lengthVal, lengthUnit, lengthRaw, lhsLength, rhsLength, widthVal, widthRaw };
}

export function parseStructuredPdfLines(
  lines: PdfLine[],
  documentType: string
): ExtractedFactDraft[] {
  const drafts: ExtractedFactDraft[] = [];
  let rowSeq = 0;
  let activeTableId = `${documentType}_t1`;

  for (const line of lines) {
    const text = line.text;
    const lower = text.toLowerCase();

    if (lower.includes('schedule') && (lower.includes(':') || lower.includes('table'))) {
      activeTableId = `${documentType}_p${line.pageNumber}_${rowSeq + 1}`;
    }

    // 1. Explicit width specification lines (for R-B04 when documented)
    const specMatch = text.match(
      /spec(?:ified)?\s+width\s+(service[_\s]road|slip[_\s]road|mainline|section|2-lane|4-lane)\s*[:=]\s*(\d+(?:\.\d+)?)\s*(?:-|to)\s*(\d+(?:\.\d+)?)\s*m/i
    );
    if (specMatch) {
      rowSeq += 1;
      drafts.push({
        location: {
          page_number: line.pageNumber,
          bbox_x0: line.bbox.x0,
          bbox_y0: line.bbox.y0,
          bbox_x1: line.bbox.x1,
          bbox_y1: line.bbox.y1,
          table_id: activeTableId,
          row_index: rowSeq,
          locator_text: `Page ${line.pageNumber}, Spec Line: ${text.slice(0, 120)}`,
        },
        facts: [
          {
            parameter: 'spec_width_min',
            raw_text: specMatch[2],
            value_text: specMatch[2],
            value_decimal: specMatch[2],
            value_integer: null,
            unit: 'm',
            extraction_method: 'pdf_text',
            confidence: '0.96',
            normalisation_metadata: {
              row_seq: rowSeq,
              section_type: specMatch[1].toLowerCase().replace(/\s+/g, '_'),
              page_width: line.pageWidth,
              page_height: line.pageHeight,
            },
          },
          {
            parameter: 'spec_width_max',
            raw_text: specMatch[3],
            value_text: specMatch[3],
            value_decimal: specMatch[3],
            value_integer: null,
            unit: 'm',
            extraction_method: 'pdf_text',
            confidence: '0.96',
            normalisation_metadata: {
              row_seq: rowSeq,
              section_type: specMatch[1].toLowerCase().replace(/\s+/g, '_'),
              page_width: line.pageWidth,
              page_height: line.pageHeight,
            },
          },
        ],
      });
      continue;
    }

    // 2. Explicit IRC / Technical Clause threshold & Pavement/Traffic parameters (for R-E01)
    const ircMatch = text.match(/\b(IRC\s*[:\-]?\s*(?:SP\s*[:\-]?\s*)?\d+(?:\s*[-:]\s*\d{4})?)\b/i);
    const clauseNumMatch = text.match(/\bclause\s+(\d+(?:\.\d+)*)\b/i);
    const cbrMatch = text.match(/\b(?:subgrade\s+)?cbr\s*[:=]?\s*(\d+(?:\.\d+)?)\s*%/i);
    const msaMatch = text.match(/\b(?:design\s+traffic|msa)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*msa\b/i);
    const aadtMatch = text.match(/\baadt\s*[:=]?\s*([\d,]+)\s*(?:veh|pcu)?/i);

    if (ircMatch || cbrMatch || msaMatch || aadtMatch) {
      const techFacts: ExtractedFactDraft['facts'] = [];
      if (ircMatch) {
        techFacts.push({
          parameter: 'irc_code_reference',
          raw_text: ircMatch[0],
          value_text: ircMatch[1].toUpperCase().replace(/\s+/g, ''),
          value_decimal: null,
          value_integer: null,
          unit: null,
          extraction_method: 'pdf_text',
          confidence: '0.92',
          normalisation_metadata: {
            clause_number: clauseNumMatch?.[1] || null,
            raw_line: text.slice(0, 180),
            page_width: line.pageWidth,
            page_height: line.pageHeight,
          },
        });
      }
      if (cbrMatch) {
        techFacts.push({
          parameter: 'subgrade_cbr_pct',
          raw_text: cbrMatch[0],
          value_text: cbrMatch[1],
          value_decimal: cbrMatch[1],
          value_integer: null,
          unit: '%',
          extraction_method: 'pdf_text',
          confidence: '0.94',
          normalisation_metadata: { page_width: line.pageWidth, page_height: line.pageHeight },
        });
      }
      if (msaMatch) {
        techFacts.push({
          parameter: 'design_traffic_msa',
          raw_text: msaMatch[0],
          value_text: msaMatch[1],
          value_decimal: msaMatch[1],
          value_integer: null,
          unit: 'MSA',
          extraction_method: 'pdf_text',
          confidence: '0.94',
          normalisation_metadata: { page_width: line.pageWidth, page_height: line.pageHeight },
        });
      }
      if (aadtMatch) {
        const parsedAadt = parseIndianNumber(aadtMatch[1]);
        if (parsedAadt.valid && parsedAadt.decimalStr) {
          techFacts.push({
            parameter: 'traffic_aadt',
            raw_text: aadtMatch[0],
            value_text: parsedAadt.decimalStr,
            value_decimal: parsedAadt.decimalStr,
            value_integer: Math.round(Number(parsedAadt.decimalStr)),
            unit: 'veh/day',
            extraction_method: 'pdf_text',
            confidence: '0.91',
            normalisation_metadata: { page_width: line.pageWidth, page_height: line.pageHeight },
          });
        }
      }
      if (techFacts.length > 0) {
        rowSeq += 1;
        drafts.push({
          location: {
            page_number: line.pageNumber,
            bbox_x0: line.bbox.x0,
            bbox_y0: line.bbox.y0,
            bbox_x1: line.bbox.x1,
            bbox_y1: line.bbox.y1,
            row_index: rowSeq,
            locator_text: `Page ${line.pageNumber}, Technical Spec: ${text.slice(0, 120)}`,
          },
          facts: techFacts,
        });
      }
    }

    // 3. Cross-Reference Pointers (for R-D02: Refer Schedule-C, Refer Drawing No..., Refer Annexure-IV, Refer TCS-8A)
    const refMatch = text.match(
      /\b(?:refer|see|as\s+per)\s+(schedule[-\s]?[a-d]|annexure[-\s]?[ivx0-9a-z]+|drawing\s+no\.?\s*[a-z0-9\-/]+|tcs[-\s]?\d+[a-z]?|traffic\s+survey(?:\s+report)?|pavement\s+design(?:\s+report)?)\b/i
    );
    if (refMatch) {
      rowSeq += 1;
      drafts.push({
        location: {
          page_number: line.pageNumber,
          bbox_x0: line.bbox.x0,
          bbox_y0: line.bbox.y0,
          bbox_x1: line.bbox.x1,
          bbox_y1: line.bbox.y1,
          row_index: rowSeq,
          locator_text: `Page ${line.pageNumber}, Cross-Ref: ${text.slice(0, 120)}`,
        },
        facts: [
          {
            parameter: 'cross_reference_pointer',
            raw_text: refMatch[0],
            value_text: refMatch[1].trim(),
            value_decimal: null,
            value_integer: null,
            unit: null,
            extraction_method: 'pdf_text',
            confidence: '0.92',
            normalisation_metadata: {
              row_seq: rowSeq,
              source_document_type: documentType,
              page_width: line.pageWidth,
              page_height: line.pageHeight,
            },
          },
        ],
      });
    }

    // 4. Schedule B Table Total line (e.g. "Total Service Road Length = 4250 m")
    if (
      documentType === 'schedule_b' &&
      (lower.includes('total length') || lower.includes('sub-total') || lower.includes('total service road') || lower.includes('total slip road'))
    ) {
      const totalMatch = text.match(/([\d,]+(?:\.\d+)?)\s*(km|m|mtrs?|metres?)?\s*$/i);
      if (totalMatch) {
        const parsed = parseIndianNumber(totalMatch[1]);
        if (parsed.valid && parsed.decimalStr) {
          rowSeq += 1;
          const norm = normalizeLengthUnit(parsed.decimalStr, totalMatch[2] || 'm');
          const kind = detectSectionKind(text);
          drafts.push({
            location: {
              page_number: line.pageNumber,
              bbox_x0: line.bbox.x0,
              bbox_y0: line.bbox.y0,
              bbox_x1: line.bbox.x1,
              bbox_y1: line.bbox.y1,
              table_id: activeTableId,
              row_index: rowSeq,
              locator_text: `Page ${line.pageNumber}, Summary Total: ${text.slice(0, 120)}`,
            },
            facts: [
              {
                parameter: 'table_total_length',
                raw_text: totalMatch[0],
                value_text: norm.canonicalValue,
                value_decimal: norm.canonicalValue,
                value_integer: Math.round(Number(norm.canonicalValue)),
                unit: norm.canonicalUnit,
                extraction_method: 'pdf_text',
                confidence: '0.95',
                normalisation_metadata: {
                  row_seq: rowSeq,
                  section_kind: kind,
                  conversion: norm,
                  page_width: line.pageWidth,
                  page_height: line.pageHeight,
                },
              },
            ],
          });
          continue;
        }
      }
    }

    // 5. Chainage-indexed table rows & structures
    const chainages: string[] = Array.from(text.match(CHAINAGE_REGEX) ?? []);
    const structId = extractStructureIdentifier(text);

    if (chainages.length >= 2) {
      const fromRaw = chainages[0] ?? '';
      const toRaw = chainages[1] ?? '';
      const fromParsed = parseChainage(fromRaw);
      const toParsed = parseChainage(toRaw);
      if (!fromParsed.valid || !toParsed.valid) {
        rowSeq += 1;
        drafts.push({
          location: {
            page_number: line.pageNumber,
            bbox_x0: line.bbox.x0,
            bbox_y0: line.bbox.y0,
            bbox_x1: line.bbox.x1,
            bbox_y1: line.bbox.y1,
            table_id: activeTableId,
            row_index: rowSeq,
            locator_text: `Page ${line.pageNumber}, Unparsed Row: ${text.slice(0, 120)}`,
          },
          facts: [
            {
              parameter: 'malformed_chainage_row',
              raw_text: text,
              value_text: `${chainages[0]} -> ${chainages[1]}`,
              value_decimal: null,
              value_integer: null,
              unit: null,
              extraction_method: 'pdf_text',
              confidence: '0.35',
              normalisation_metadata: {
                row_seq: rowSeq,
                error: fromParsed.reason || toParsed.reason,
                page_width: line.pageWidth,
                page_height: line.pageHeight,
              },
            },
          ],
        });
        continue;
      }

      rowSeq += 1;
      const tcsMatch = text.match(TCS_REGEX);
      const tcsCanonical = tcsMatch ? canonicalizeTcsIdentifier(tcsMatch[0]) : null;
      const sectionKind = detectSectionKind(text);
      const stripped = text.replace(CHAINAGE_REGEX, ' ');
      const dims = extractLengthAndWidth(stripped);

      const confidence =
        dims.lengthVal !== null && (tcsCanonical !== null || documentType === 'schedule_b')
          ? '0.96'
          : dims.lengthVal !== null
            ? '0.88'
            : '0.68';

      const baseMeta = {
        row_seq: rowSeq,
        table_id: activeTableId,
        section_kind: sectionKind,
        document_type: documentType,
        structure_id: structId,
        page_width: line.pageWidth,
        page_height: line.pageHeight,
      };

      const rowFacts: ExtractedFactDraft['facts'] = [
        {
          parameter: 'from_chainage',
          raw_text: fromRaw,
          value_text: fromParsed.display,
          value_decimal: String(fromParsed.metres),
          value_integer: fromParsed.metres,
          unit: 'm',
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: { ...baseMeta, format: fromParsed.format },
        },
        {
          parameter: 'to_chainage',
          raw_text: toRaw,
          value_text: toParsed.display,
          value_decimal: String(toParsed.metres),
          value_integer: toParsed.metres,
          unit: 'm',
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: { ...baseMeta, format: toParsed.format },
        },
      ];

      if (dims.lengthVal !== null) {
        rowFacts.push({
          parameter: 'stated_length',
          raw_text: dims.lengthRaw || dims.lengthVal,
          value_text: dims.lengthVal,
          value_decimal: dims.lengthVal,
          value_integer: Math.round(Number(dims.lengthVal)),
          unit: dims.lengthUnit || 'm',
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: baseMeta,
        });
      }

      if (dims.lhsLength !== null) {
        rowFacts.push({
          parameter: 'lhs_length',
          raw_text: dims.lhsLength,
          value_text: dims.lhsLength,
          value_decimal: dims.lhsLength,
          value_integer: Math.round(Number(dims.lhsLength)),
          unit: 'm',
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: baseMeta,
        });
      }

      if (dims.rhsLength !== null) {
        rowFacts.push({
          parameter: 'rhs_length',
          raw_text: dims.rhsLength,
          value_text: dims.rhsLength,
          value_decimal: dims.rhsLength,
          value_integer: Math.round(Number(dims.rhsLength)),
          unit: 'm',
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: baseMeta,
        });
      }

      if (tcsCanonical) {
        rowFacts.push({
          parameter: 'tcs_number',
          raw_text: tcsMatch![0],
          value_text: tcsCanonical,
          value_decimal: null,
          value_integer: null,
          unit: null,
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: baseMeta,
        });
      }

      if (structId) {
        rowFacts.push({
          parameter: 'structure_identifier',
          raw_text: structId,
          value_text: structId,
          value_decimal: null,
          value_integer: null,
          unit: null,
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: baseMeta,
        });
      }

      if (dims.widthVal !== null) {
        rowFacts.push({
          parameter: 'width',
          raw_text: dims.widthRaw || dims.widthVal,
          value_text: dims.widthVal,
          value_decimal: dims.widthVal,
          value_integer: null,
          unit: 'm',
          extraction_method: 'pdf_text',
          confidence,
          normalisation_metadata: baseMeta,
        });
      }

      rowFacts.push({
        parameter: 'section_type',
        raw_text: text,
        value_text: sectionKind,
        value_decimal: null,
        value_integer: null,
        unit: null,
        extraction_method: 'pdf_text',
        confidence,
        normalisation_metadata: baseMeta,
      });

      drafts.push({
        location: {
          page_number: line.pageNumber,
          bbox_x0: line.bbox.x0,
          bbox_y0: line.bbox.y0,
          bbox_x1: line.bbox.x1,
          bbox_y1: line.bbox.y1,
          table_id: activeTableId,
          row_index: rowSeq,
          locator_text: `Page ${line.pageNumber}, Row ${rowSeq}: ${text.slice(0, 120)}`,
        },
        facts: rowFacts,
      });
    } else if (chainages.length === 1 && (structId || detectSectionKind(text) !== 'section')) {
      // Point infrastructure structure (Culvert / Minor Bridge / VUP / Junction at single chainage)
      const ptParsed = parseChainage(chainages[0]);
      if (ptParsed.valid) {
        rowSeq += 1;
        const kind = detectSectionKind(text);
        const baseMeta = {
          row_seq: rowSeq,
          table_id: activeTableId,
          section_kind: kind,
          document_type: documentType,
          structure_id: structId,
          page_width: line.pageWidth,
          page_height: line.pageHeight,
        };
        const ptFacts: ExtractedFactDraft['facts'] = [
          {
            parameter: 'from_chainage',
            raw_text: chainages[0],
            value_text: ptParsed.display,
            value_decimal: String(ptParsed.metres),
            value_integer: ptParsed.metres,
            unit: 'm',
            extraction_method: 'pdf_text',
            confidence: '0.90',
            normalisation_metadata: baseMeta,
          },
          {
            parameter: 'section_type',
            raw_text: text,
            value_text: kind,
            value_decimal: null,
            value_integer: null,
            unit: null,
            extraction_method: 'pdf_text',
            confidence: '0.90',
            normalisation_metadata: baseMeta,
          },
        ];
        if (structId) {
          ptFacts.push({
            parameter: 'structure_identifier',
            raw_text: structId,
            value_text: structId,
            value_decimal: null,
            value_integer: null,
            unit: null,
            extraction_method: 'pdf_text',
            confidence: '0.92',
            normalisation_metadata: baseMeta,
          });
        }
        drafts.push({
          location: {
            page_number: line.pageNumber,
            bbox_x0: line.bbox.x0,
            bbox_y0: line.bbox.y0,
            bbox_x1: line.bbox.x1,
            bbox_y1: line.bbox.y1,
            table_id: activeTableId,
            row_index: rowSeq,
            locator_text: `Page ${line.pageNumber}, Structure ${structId || kind}: ${text.slice(0, 120)}`,
          },
          facts: ptFacts,
        });
      }
    }
  }

  return drafts;
}

export async function parseAndPersistPdfDocument(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    documentType: string;
    filePath: string;
  }
): Promise<{ factCount: number; hasTextLayer: boolean; parseStatus: 'parsed' | 'partial'; durationMs: number }> {
  const t0 = Date.now();
  const buffer = fs.readFileSync(params.filePath);
  const { hasTextLayer, lines } = await extractPdfLines(buffer);

  if (!hasTextLayer) {
    const durationMs = Date.now() - t0;
    db.prepare(
      `UPDATE documents SET has_text_layer = 0, parse_status = 'partial', processing_duration_ms = ?, error_details = ? WHERE id = ?`
    ).run(durationMs, 'No embedded text layer found (OCR is disabled by default; requires manual verification).', params.documentId);
    return { factCount: 0, hasTextLayer: false, parseStatus: 'partial', durationMs };
  }

  const drafts = parseStructuredPdfLines(lines, params.documentType);
  const ts = nowIso();
  let factCount = 0;

  withTransaction(db, () => {
    const insertLoc = db.prepare(`
      INSERT INTO source_locations (
        id, document_id, page_number, sheet_name, cell_address,
        bbox_x0, bbox_y0, bbox_x1, bbox_y1, table_id, row_index, col_index, locator_text, created_at
      ) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertFact = db.prepare(`
      INSERT INTO facts (
        id, project_id, document_id, source_location_id, entity_id,
        parameter, raw_text, value_text, value_decimal, value_integer,
        unit, extraction_method, confidence, normalisation_metadata, created_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const draft of drafts) {
      const locId = randomUUID();
      insertLoc.run(
        locId,
        params.documentId,
        draft.location.page_number,
        String(draft.location.bbox_x0),
        String(draft.location.bbox_y0),
        String(draft.location.bbox_x1),
        String(draft.location.bbox_y1),
        draft.location.table_id ?? null,
        draft.location.row_index ?? null,
        draft.location.col_index ?? null,
        draft.location.locator_text,
        ts
      );

      for (const f of draft.facts) {
        insertFact.run(
          randomUUID(),
          params.projectId,
          params.documentId,
          locId,
          f.parameter,
          f.raw_text,
          f.value_text,
          f.value_decimal,
          f.value_integer,
          f.unit,
          f.extraction_method,
          f.confidence,
          JSON.stringify(f.normalisation_metadata),
          ts
        );
        factCount += 1;
      }
    }

    const durationMs = Date.now() - t0;
    const parseStatus = factCount > 0 ? 'parsed' : 'partial';
    db.prepare(
      `UPDATE documents SET has_text_layer = 1, parse_status = ?, processing_duration_ms = ?, error_details = ? WHERE id = ?`
    ).run(
      parseStatus,
      durationMs,
      factCount === 0 ? 'Embedded text present, but no structured chainage/technical rows matched extraction patterns.' : null,
      params.documentId
    );
  });

  return {
    factCount,
    hasTextLayer: true,
    parseStatus: factCount > 0 ? 'parsed' : 'partial',
    durationMs: Date.now() - t0,
  };
}
