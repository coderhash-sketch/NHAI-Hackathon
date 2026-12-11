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

function readCellValue(cell: ExcelJS.Cell): {
  rawText: string;
  numericStr: string | null;
  isFormula: boolean;
  formulaText: string | null;
  numberFormat: string | null;
} {
  const v = cell.value;
  const numFmt = cell.numFmt ? String(cell.numFmt) : null;
  if (v === null || v === undefined) {
    return { rawText: '', numericStr: null, isFormula: false, formulaText: null, numberFormat: numFmt };
  }
  if (typeof v === 'number') {
    return {
      rawText: cell.text || String(v),
      numericStr: Number.isFinite(v) ? new Decimal(v).toFixed() : null,
      isFormula: false,
      formulaText: null,
      numberFormat: numFmt,
    };
  }
  if (typeof v === 'object' && 'result' in v) {
    const fObj = v as { formula?: string; result?: unknown };
    const formulaText = fObj.formula ? `=${fObj.formula}` : null;
    const res = fObj.result;
    if (typeof res === 'number' && Number.isFinite(res)) {
      return {
        rawText: String(res),
        numericStr: new Decimal(res).toFixed(),
        isFormula: true,
        formulaText,
        numberFormat: numFmt,
      };
    }
    if (typeof res === 'string') {
      const parsed = parseIndianNumber(res);
      return {
        rawText: res,
        numericStr: parsed.valid ? parsed.decimalStr : null,
        isFormula: true,
        formulaText,
        numberFormat: numFmt,
      };
    }
    return { rawText: '', numericStr: null, isFormula: true, formulaText, numberFormat: numFmt };
  }
  const str = cell.text || String(v);
  const parsed = parseIndianNumber(str);
  return {
    rawText: str.trim(),
    numericStr: parsed.valid ? parsed.decimalStr : null,
    isFormula: false,
    formulaText: null,
    numberFormat: numFmt,
  };
}

function buildMergedRangeLookup(ws: ExcelJS.Worksheet): Map<string, string> {
  const map = new Map<string, string>();
  const merges = (ws.model as { merges?: string[] })?.merges || [];
  for (const range of merges) {
    const [startAddr, endAddr] = range.split(':');
    if (!startAddr || !endAddr) continue;
    try {
      const startCell = ws.getCell(startAddr);
      const endCell = ws.getCell(endAddr);
      const r1 = Number(startCell.row);
      const c1 = Number(startCell.col);
      const r2 = Number(endCell.row);
      const c2 = Number(endCell.col);
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          map.set(ws.getCell(r, c).address, range);
        }
      }
    } catch {
      map.set(startAddr, range);
    }
  }
  return map;
}

export async function parseAndPersistWorkbook(
  db: DatabaseSync,
  params: {
    projectId: string;
    documentId: string;
    filePath: string;
    workbookOverride?: ExcelJS.Workbook;
    note?: string | null;
  }
): Promise<{ factCount: number; parseStatus: 'parsed' | 'partial'; durationMs: number }> {
  const t0 = Date.now();
  let wb: ExcelJS.Workbook;
  if (params.workbookOverride) {
    wb = params.workbookOverride;
  } else {
    wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(params.filePath);
  }

  const ts = nowIso();
  let factCount = 0;

  interface CellFactDraft {
    sheetName: string;
    cellAddress: string;
    rowIndex: number;
    colIndex: number;
    formulaText: string | null;
    numberFormat: string | null;
    mergedRange: string | null;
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
    const mergeLookup = buildMergedRangeLookup(ws);
    const sheetMerges = (ws.model as { merges?: string[] })?.merges || [];

    // Locate header row in top 12 rows by scanning column keywords
    let headerRowNum = -1;
    const colMap: Record<string, number> = {};
    const headerLabels: Record<string, string> = {};
    let headerJoined = '';

    for (let r = 1; r <= Math.min(12, ws.rowCount); r++) {
      const row = ws.getRow(r);
      const candidates: Record<string, number> = {};
      const labels: Record<string, string> = {};
      const cellTexts: string[] = [];

      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        const rawTxt = (cell.text || String(cell.value ?? '')).trim();
        const txt = rawTxt.toLowerCase();
        if (!txt) return;
        cellTexts.push(txt);
        if (txt.includes('item') && (txt.includes('code') || txt.includes('no') || txt.includes('sl'))) {
          candidates.code = colNumber;
          labels.code = rawTxt;
        } else if (txt.includes('desc') || txt.includes('particular')) {
          candidates.description = colNumber;
          labels.description = rawTxt;
        } else if (txt === 'unit' || txt === 'units' || txt === 'uom') {
          candidates.unit = colNumber;
          labels.unit = rawTxt;
        } else if (txt.includes('qty') || txt.includes('quantity')) {
          candidates.qty = colNumber;
          labels.qty = rawTxt;
        } else if (txt === 'rate' || txt.includes('unit rate')) {
          candidates.rate = colNumber;
          labels.rate = rawTxt;
        } else if (txt.includes('amount') || txt.includes('cost') || txt === 'total') {
          candidates.amount = colNumber;
          labels.amount = rawTxt;
        } else if (txt.includes('ref') || txt.includes('chainage') || txt.includes('schedule')) {
          candidates.ref = colNumber;
          labels.ref = rawTxt;
        }
      });

      if ((candidates.description || candidates.code) && (candidates.amount || candidates.qty)) {
        headerRowNum = r;
        Object.assign(colMap, candidates);
        Object.assign(headerLabels, labels);
        headerJoined = cellTexts.join(' ');
        break;
      }
    }

    const sheetRole = inferSheetRole(ws.name, headerJoined);

    // Handle Recap summary sheets (label + amount pairs)
    if (sheetRole === 'recap') {
      let rowSeq = 0;
      ws.eachRow({ includeEmpty: false }, (row, rNum) => {
        if (rNum === 1) return;
        const c1 = readCellValue(row.getCell(1));
        const c2 = readCellValue(row.getCell(2));
        const c3 = readCellValue(row.getCell(3));
        const label = c1.rawText || c2.rawText;
        const valCell = c3.numericStr
          ? { ...c3, cell: row.getCell(3), colIndex: 3 }
          : c2.numericStr
            ? { ...c2, cell: row.getCell(2), colIndex: 2 }
            : null;
        if (!label || !valCell) return;
        rowSeq += 1;
        const isTotal = label.toLowerCase().includes('total') || label.toLowerCase().includes('grand');
        drafts.push({
          sheetName: ws.name,
          cellAddress: valCell.cell.address,
          rowIndex: rNum,
          colIndex: valCell.colIndex,
          formulaText: valCell.formulaText,
          numberFormat: valCell.numberFormat,
          mergedRange: mergeLookup.get(valCell.cell.address) || null,
          locatorText: `${ws.name}!${valCell.cell.address} (${label})`,
          parameter: isTotal ? 'recap_total' : 'recap_component',
          rawText: valCell.rawText,
          valueText: label,
          valueDecimal: valCell.numericStr,
          unit: 'INR',
          confidence: '0.96',
          meta: {
            sheet_role: 'recap',
            row_number: rNum,
            row_seq: rowSeq,
            label,
            merge_count: sheetMerges.length,
          },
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

      const emptyVal = { rawText: '', numericStr: null, isFormula: false, formulaText: null, numberFormat: null };
      const codeVal = codeCell ? readCellValue(codeCell) : emptyVal;
      const descVal = descCell ? readCellValue(descCell) : emptyVal;
      const unitVal = unitCell ? readCellValue(unitCell) : emptyVal;
      const qtyVal = qtyCell ? readCellValue(qtyCell) : emptyVal;
      const rateVal = rateCell ? readCellValue(rateCell) : emptyVal;
      const amtVal = amtCell ? readCellValue(amtCell) : emptyVal;
      const refVal = refCell ? readCellValue(refCell) : emptyVal;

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
            rowIndex: r,
            colIndex: colMap.amount,
            formulaText: amtVal.formulaText,
            numberFormat: amtVal.numberFormat,
            mergedRange: mergeLookup.get(amtCell.address) || null,
            locatorText: `${ws.name}!${amtCell.address} (${descVal.rawText})`,
            parameter: 'sheet_total_amount',
            rawText: amtVal.rawText,
            valueText: descVal.rawText,
            valueDecimal: amtVal.numericStr,
            unit: 'INR',
            confidence: '0.96',
            meta: { sheet_role: sheetRole, row_number: r, row_group: rowGroupKey, col_header: headerLabels.amount || 'Amount' },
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
        header_row: headerRowNum,
        merge_count: sheetMerges.length,
      };

      if (codeCell && itemCode) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: codeCell.address,
          rowIndex: r,
          colIndex: colMap.code,
          formulaText: codeVal.formulaText,
          numberFormat: codeVal.numberFormat,
          mergedRange: mergeLookup.get(codeCell.address) || null,
          locatorText: `${ws.name}!${codeCell.address}`,
          parameter: 'boq_item_code',
          rawText: codeVal.rawText,
          valueText: itemCode,
          valueDecimal: null,
          unit: null,
          confidence: '0.98',
          meta: { ...commonMeta, col_header: headerLabels.code || 'Item Code' },
        });
      }

      if (descCell && descVal.rawText) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: descCell.address,
          rowIndex: r,
          colIndex: colMap.description,
          formulaText: descVal.formulaText,
          numberFormat: descVal.numberFormat,
          mergedRange: mergeLookup.get(descCell.address) || null,
          locatorText: `${ws.name}!${descCell.address}`,
          parameter: 'boq_description',
          rawText: descVal.rawText,
          valueText: descVal.rawText,
          valueDecimal: null,
          unit: null,
          confidence: '0.98',
          meta: { ...commonMeta, col_header: headerLabels.description || 'Description' },
        });
      }

      if (qtyCell && qtyVal.numericStr) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: qtyCell.address,
          rowIndex: r,
          colIndex: colMap.qty,
          formulaText: qtyVal.formulaText,
          numberFormat: qtyVal.numberFormat,
          mergedRange: mergeLookup.get(qtyCell.address) || null,
          locatorText: `${ws.name}!${qtyCell.address}`,
          parameter: sheetRole === 'abstract' ? 'abstract_qty' : sheetRole === 'measurement' ? 'measurement_qty' : 'boq_quantity',
          rawText: qtyVal.rawText,
          valueText: qtyVal.numericStr,
          valueDecimal: qtyVal.numericStr,
          unit: unitNorm || null,
          confidence: qtyVal.isFormula ? '0.94' : '0.98',
          meta: { ...commonMeta, col_header: headerLabels.qty || 'Quantity', formula: qtyVal.formulaText },
        });
      }

      if (rateCell && rateVal.numericStr) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: rateCell.address,
          rowIndex: r,
          colIndex: colMap.rate,
          formulaText: rateVal.formulaText,
          numberFormat: rateVal.numberFormat,
          mergedRange: mergeLookup.get(rateCell.address) || null,
          locatorText: `${ws.name}!${rateCell.address}`,
          parameter: 'boq_rate',
          rawText: rateVal.rawText,
          valueText: rateVal.numericStr,
          valueDecimal: rateVal.numericStr,
          unit: 'INR',
          confidence: '0.98',
          meta: { ...commonMeta, col_header: headerLabels.rate || 'Rate', formula: rateVal.formulaText },
        });
      }

      if (amtCell && amtVal.numericStr) {
        drafts.push({
          sheetName: ws.name,
          cellAddress: amtCell.address,
          rowIndex: r,
          colIndex: colMap.amount,
          formulaText: amtVal.formulaText,
          numberFormat: amtVal.numberFormat,
          mergedRange: mergeLookup.get(amtCell.address) || null,
          locatorText: `${ws.name}!${amtCell.address}`,
          parameter: sheetRole === 'abstract' ? 'abstract_amount' : sheetRole === 'measurement' ? 'measurement_sum' : 'boq_amount',
          rawText: amtVal.rawText,
          valueText: amtVal.numericStr,
          valueDecimal: amtVal.numericStr,
          unit: 'INR',
          confidence: amtVal.isFormula ? '0.94' : '0.98',
          meta: { ...commonMeta, col_header: headerLabels.amount || 'Amount', formula: amtVal.formulaText },
        });
      }
    }
  }

  withTransaction(db, () => {
    const insertLoc = db.prepare(`
      INSERT INTO source_locations (
        id, document_id, page_number, sheet_name, cell_address,
        bbox_x0, bbox_y0, bbox_x1, bbox_y1, row_index, col_index,
        formula_text, number_format, merged_range, locator_text, created_at
      ) VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)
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
      insertLoc.run(
        locId,
        params.documentId,
        d.sheetName,
        d.cellAddress,
        d.rowIndex,
        d.colIndex,
        d.formulaText,
        d.numberFormat,
        d.mergedRange,
        d.locatorText,
        ts
      );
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

    const durationMs = Date.now() - t0;
    const parseStatus = factCount > 0 ? 'parsed' : 'partial';
    const note =
      params.note ||
      (factCount === 0
        ? 'Workbook loaded but no BOQ/Abstract/Measurement/Recap headers matched extraction patterns.'
        : null);
    db.prepare(`UPDATE documents SET parse_status = ?, processing_duration_ms = ?, error_details = ? WHERE id = ?`).run(
      parseStatus,
      durationMs,
      note,
      params.documentId
    );
  });

  return {
    factCount,
    parseStatus: factCount > 0 ? 'parsed' : 'partial',
    durationMs: Date.now() - t0,
  };
}
