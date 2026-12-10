import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import ExcelJS from 'exceljs';
import Decimal from 'decimal.js';
import { nowIso, withTransaction } from '../db/client.ts';
import { parseIndianNumber } from '../normalisation/indian_numbers.ts';
import { canonicalizeBoqCode } from '../normalisation/identifiers.ts';
import { normalizeGenericUnit } from '../normalisation/units.ts';

type SheetRole = 'abstract' | 'measurement' | 'recap' | 'boq' | 'other';

function inferSheetRole(sheetName: string, headerText: string): SheetRole {
  const s = sheetName.toLowerCase();
  const h = headerText.toLowerCase();
  if (s.includes('recap') || h.includes('ham') || h.includes('epc cost summary') || h.includes('recap')) {
    return 'recap';
  }
  if (s.includes('abstract') || h.includes('abstract amount') || h.includes('abstract')) {
    return 'abstract';
  }
  if (s.includes('meas') || s.includes('mb') || h.includes('measurement') || (h.includes('nos') && h.includes('length') && h.includes('breadth'))) {
    return 'measurement';
  }
  if (s.includes('boq') || s.includes('bill') || (h.includes('rate') && h.includes('amount'))) {
    return 'boq';
  }
  return 'other';
}

function readCellValue(cell: ExcelJS.Cell): { rawText: string; numericStr: string | null; isFormula: boolean } {
  const v = cell.value;
  if (v === null || v === undefined) {
    return { rawText: '', numericStr: null, isFormula: false };
  }
  if (typeof v === 'number') {
    return {
      rawText: cell.text || String(v),
      numericStr: Number.isFinite(v) ? new Decimal(v).toFixed() : null,
      isFormula: false,
    };
  }
  if (typeof v === 'object' && 'result' in v) {
    const res = (v as { result?: unknown }).result;
    if (typeof res === 'number' && Number.isFinite(res)) {
      return { rawText: String(res), numericStr: new Decimal(res).toFixed(), isFormula: true };
    }
    if (typeof res === 'string') {
      const parsed = parseIndianNumber(res);
      return { rawText: res, numericStr: parsed.valid ? parsed.decimalStr : null, isFormula: true };
    }
    return { rawText: '', numericStr: null, isFormula: true };
  }
  const str = cell.text || String(v);
  const parsed = parseIndianNumber(str);
  return { rawText: str.trim(), numericStr: parsed.valid ? parsed.decimalStr : null, isFormula: false };
}

export async function parseAndPersistWorkbook(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    filePath: string;
  }
): Promise<{ factCount: number; parseStatus: 'parsed' | 'partial' }> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(params.filePath);

  const ts = nowIso();
  let factCount = 0;

  interface CellFactDraft {
    sheetName: string;
    cellAddress: string;
    locatorText: string;
    parameter: string;
    rawText: string;
    valueText: string | null;
    valueDecimal: string | null;
    unit: string | null;
    confidence: string;
    meta: Record<string, unknown>;
  }

  const drafts: CellFactDraft[] = [];

  for (const ws of wb.worksheets) {
    // Locate header row in top 12 rows by scanning column keywords
    let headerRowNum = -1;
    const colMap: Record<string, number> = {};
    let headerJoined = '';

    for (let r = 1; r <= Math.min(12, ws.rowCount); r++) {
      const row = ws.getRow(r);
      const candidates: Record<string, number> = {};
      const cellTexts: string[] = [];

      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const txt = (cell.text || String(cell.value ?? '')).trim().toLowerCase();
        if (!txt) return;
        cellTexts.push(txt);
        if (txt.includes('item') && (txt.includes('code') || txt.includes('no') || txt.includes('sl'))) {
          candidates.code = colNumber;
        } else if (txt.includes('desc') || txt.includes('particular')) {
          candidates.description = colNumber;
        } else if (txt === 'unit' || txt === 'units' || txt === 'uom') {
          candidates.unit = colNumber;
        } else if (txt.includes('qty') || txt.includes('quantity')) {
          candidates.qty = colNumber;
        } else if (txt === 'rate' || txt.includes('unit rate')) {
          candidates.rate = colNumber;
        } else if (txt.includes('amount') || txt.includes('cost') || txt === 'total') {
          candidates.amount = colNumber;
        } else if (txt.includes('ref') || txt.includes('chainage') || txt.includes('schedule')) {
          candidates.ref = colNumber;
        }
      });

      if ((candidates.description || candidates.code) && (candidates.amount || candidates.qty)) {
        headerRowNum = r;
        Object.assign(colMap, candidates);
        headerJoined = cellTexts.join(' ');
        break;
      }
    }

    const sheetRole = inferSheetRole(ws.name, headerJoined);

    // Handle Recap summary sheets (label + amount pairs)
    if (sheetRole === 'recap' && headerRowNum === -1) {
      let rowSeq = 0;
      ws.eachRow({ includeEmpty: false }, (row, rNum) => {
        const c1 = readCellValue(row.getCell(1));
        const c2 = readCellValue(row.getCell(2));
        const c3 = readCellValue(row.getCell(3));
        const label = c1.rawText || c2.rawText;
        const valCell = c3.numericStr ? { ...c3, cell: row.getCell(3) } : c2.numericStr ? { ...c2, cell: row.getCell(2) } : null;
        if (!label || !valCell) return;
        rowSeq += 1;
        const isTotal = label.toLowerCase().includes('total') || label.toLowerCase().includes('grand');
        drafts.push({
          sheetName: ws.name,
          cellAddress: valCell.cell.address,
          locatorText: `${ws.name}!${valCell.cell.address} (${label})`,
          parameter: isTotal ? 'recap_total' : 'recap_component',
          rawText: valCell.rawText,
          valueText: label,
          valueDecimal: valCell.numericStr,
          unit: 'INR',
          confidence: '0.96',
          meta: { sheet_role: 'recap', row_number: rNum, row_seq: rowSeq, label },
        });
      });
      continue;
    }

    if (headerRowNum === -1) continue;

    for (let r = headerRowNum + 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const codeCell = colMap.code ? row.getCell(colMap.code) : null;
      const descCell = colMap.description ? row.getCell(colMap.description) : null;
      const unitCell = colMap.unit ? row.getCell(colMap.unit) : null;
      const qtyCell = colMap.qty ? row.getCell(colMap.qty) : null;
      const rateCell = colMap.rate ? row.getCell(colMap.rate) : null;
      const amtCell = colMap.amount ? row.getCell(colMap.amount) : null;
      const refCell = colMap.ref ? row.getCell(colMap.ref) : null;

      const codeVal = codeCell ? readCellValue(codeCell) : { rawText: '', numericStr: null, isFormula: false };
      const descVal = descCell ? readCellValue(descCell) : { rawText: '', numericStr: null, isFormula: false };
      const unitVal = unitCell ? readCellValue(unitCell) : { rawText: '', numericStr: null, isFormula: false };
      const qtyVal = qtyCell ? readCellValue(qtyCell) : { rawText: '', numericStr: null, isFormula: false };
      const rateVal = rateCell ? readCellValue(rateCell) : { rawText: '', numericStr: null, isFormula: false };
      const amtVal = amtCell ? readCellValue(amtCell) : { rawText: '', numericStr: null, isFormula: false };
      const refVal = refCell ? readCellValue(refCell) : { rawText: '', numericStr: null, isFormula: false };

      if (!codeVal.rawText && !descVal.rawText) continue;

      const lowerDesc = descVal.rawText.toLowerCase();
      const itemCode = canonicalizeBoqCode(codeVal.rawText);
      const unitNorm = normalizeGenericUnit(unitVal.rawText);
      const rowGroupKey = `${ws.name}:${r}`;

      if (lowerDesc.includes('total') || lowerDesc.includes('grand total')) {
        if (amtCell && amtVal.numericStr) {
          drafts.push({
            sheetName: ws.name,
            cellAddress: amtCell.address,
            locatorText: `${ws.name}!${amtCell.address} (${descVal.rawText})`,
            parameter: sheetRole === 'recap' ? 'recap_total' : 'sheet_total_amount',
            rawText: amtVal.rawText,
            valueText: descVal.rawText,
            valueDecimal: amtVal.numericStr,
            unit: 'INR',
            confidence: '0.96',
            meta: { sheet_role: sheetRole, row_number: r, row_group: rowGroupKey },
          });
        }
        continue;
      }

      const commonMeta = {
        sheet_role: sheetRole,
        row_number: r,
        row_group: rowGroupKey,
        item_code: itemCode,
        schedule_ref: refVal.rawText || null,
      };

      if (codeCell && itemCode) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: codeCell.address,
          locatorText: `${ws.name}!${codeCell.address}`,
          parameter: 'boq_item_code',
          rawText: codeVal.rawText,
          valueText: itemCode,
          valueDecimal: null,
          unit: null,
          confidence: '0.98',
          meta: commonMeta,
        });
      }

      if (descCell && descVal.rawText) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: descCell.address,
          locatorText: `${ws.name}!${descCell.address}`,
          parameter: 'boq_description',
          rawText: descVal.rawText,
          valueText: descVal.rawText,
          valueDecimal: null,
          unit: null,
          confidence: '0.98',
          meta: commonMeta,
        });
      }

      if (qtyCell && qtyVal.numericStr) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: qtyCell.address,
          locatorText: `${ws.name}!${qtyCell.address}`,
          parameter: sheetRole === 'abstract' ? 'abstract_qty' : sheetRole === 'measurement' ? 'measurement_qty' : 'boq_quantity',
          rawText: qtyVal.rawText,
          valueText: qtyVal.numericStr,
          valueDecimal: qtyVal.numericStr,
          unit: unitNorm || null,
          confidence: qtyVal.isFormula ? '0.94' : '0.98',
          meta: commonMeta,
        });
      }

      if (rateCell && rateVal.numericStr) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: rateCell.address,
          locatorText: `${ws.name}!${rateCell.address}`,
          parameter: 'boq_rate',
          rawText: rateVal.rawText,
          valueText: rateVal.numericStr,
          valueDecimal: rateVal.numericStr,
          unit: 'INR',
          confidence: '0.98',
          meta: commonMeta,
        });
      }

      if (amtCell && amtVal.numericStr) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: amtCell.address,
          locatorText: `${ws.name}!${amtCell.address}`,
          parameter: sheetRole === 'abstract' ? 'abstract_amount' : sheetRole === 'measurement' ? 'measurement_sum' : 'boq_amount',
          rawText: amtVal.rawText,
          valueText: amtVal.numericStr,
          valueDecimal: amtVal.numericStr,
          unit: 'INR',
          confidence: amtVal.isFormula ? '0.94' : '0.98',
          meta: commonMeta,
        });
      }
    }
  }

  withTransaction(db, () => {
    const insertLoc = db.prepare(`
      INSERT INTO source_locations (
        id, document_id, page_number, sheet_name, cell_address,
        bbox_x0, bbox_y0, bbox_x1, bbox_y1, locator_text, created_at
      ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?)
    `);

    const insertFact = db.prepare(`
      INSERT INTO facts (
        id, project_id, document_id, source_location_id, entity_id,
        parameter, raw_text, value_text, value_decimal, value_integer,
        unit, extraction_method, confidence, normalisation_metadata, created_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?, 'workbook_cell', ?, ?, ?)
    `);

    for (const d of drafts) {
      const locId = randomUUID();
      insertLoc.run(locId, params.documentId, d.sheetName, d.cellAddress, d.locatorText, ts);
      insertFact.run(
        randomUUID(),
        params.projectId,
        params.documentId,
        locId,
        d.parameter,
        d.rawText,
        d.valueText,
        d.valueDecimal,
        d.unit,
        d.confidence,
        JSON.stringify(d.meta),
        ts
      );
      factCount += 1;
    }

    db.prepare(`UPDATE documents SET parse_status = ? WHERE id = ?`).run(
      factCount > 0 ? 'parsed' : 'partial',
      params.documentId
    );
  });

  return {
    factCount,
    parseStatus: factCount > 0 ? 'parsed' : 'partial',
  };
}
