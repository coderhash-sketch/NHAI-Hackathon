export type DocumentType =
  | 'report'
  | 'traffic_survey'
  | 'pavement_design'
  | 'schedule_a'
  | 'schedule_b'
  | 'schedule_c'
  | 'schedule_d'
  | 'tcs_schedule'
  | 'tcs_drawing'
  | 'workbook'
  | 'presentation'
  | 'supporting_technical'
  | 'unknown';

export interface ClassificationResult {
  documentType: DocumentType;
  confidence: number;
  manualClassificationRequired: boolean;
  matchedSignals: string[];
}

export function classifyDocumentWithConfidence(params: {
  filename: string;
  mimeType: string;
  sampleText?: string;
  sheetNames?: string[];
  slideTitles?: string[];
}): ClassificationResult {
  const name = params.filename.toLowerCase();
  const text = (params.sampleText || '').toLowerCase();
  const sheets = (params.sheetNames || []).map((s) => s.toLowerCase()).join(' ');
  const slides = (params.slideTitles || []).map((s) => s.toLowerCase()).join(' ');

  const mime = (params.mimeType || '').toLowerCase();

  if (
    mime.includes('spreadsheetml') ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.ms-excel.sheet.macroenabled.12' ||
    mime === 'text/csv' ||
    mime === 'text/tab-separated-values' ||
    name.endsWith('.xlsx') ||
    name.endsWith('.xlsm') ||
    name.endsWith('.xls') ||
    name.endsWith('.csv') ||
    name.endsWith('.tsv')
  ) {
    const hasBoqSheets =
      sheets.includes('abstract') ||
      sheets.includes('measurement') ||
      sheets.includes('recap') ||
      sheets.includes('boq') ||
      name.includes('boq') ||
      name.includes('cost') ||
      name.includes('abstract') ||
      name.includes('estimate');
    const isLegacyOrCsv = name.endsWith('.csv') || name.endsWith('.tsv') || name.endsWith('.xls');
    return {
      documentType: 'workbook',
      confidence: hasBoqSheets ? 0.98 : isLegacyOrCsv ? 0.89 : 0.91,
      manualClassificationRequired: false,
      matchedSignals: hasBoqSheets ? ['spreadsheet_mime', 'boq_sheet_names'] : ['spreadsheet_mime'],
    };
  }

  if (
    mime.includes('presentationml') ||
    mime === 'application/vnd.ms-powerpoint' ||
    mime === 'application/vnd.ms-powerpoint.presentation.macroenabled.12' ||
    name.endsWith('.pptx') ||
    name.endsWith('.pptm') ||
    name.endsWith('.ppt')
  ) {
    const isPatsc =
      name.includes('patsc') || slides.includes('patsc') || text.includes('patsc') || name.includes('presentation');
    return {
      documentType: 'presentation',
      confidence: isPatsc ? 0.96 : 0.9,
      manualClassificationRequired: false,
      matchedSignals: isPatsc ? ['presentation_mime', 'patsc_keyword'] : ['presentation_mime'],
    };
  }

  const scores = new Map<DocumentType, { score: number; signals: string[] }>();
  const add = (t: DocumentType, pts: number, signal: string) => {
    const cur = scores.get(t) || { score: 0, signals: [] };
    cur.score += pts;
    cur.signals.push(signal);
    scores.set(t, cur);
  };

  // TCS Drawings vs TCS Schedule
  if (name.includes('tcs')) add('tcs_schedule', 0.45, 'filename:tcs');
  if (text.includes('typical cross section schedule')) add('tcs_schedule', 0.45, 'text:tcs_schedule');
  if (text.includes('tcs') && text.includes('from') && text.includes('to')) {
    add('tcs_schedule', 0.25, 'text:tcs_chainage_table');
  }

  if (
    (name.includes('tcs') || text.includes('typical cross section')) &&
    (name.includes('drawing') || name.includes('drg') || text.includes('not to scale') || text.includes('drawing no'))
  ) {
    add('tcs_drawing', 0.85, 'tcs_drawing_markers');
  } else if (name.includes('drawing') || name.includes('drg') || text.includes('drawing title') || text.includes('drawing no')) {
    add('tcs_drawing', 0.72, 'drawing_markers');
  }

  // Schedules A-D
  if (/schedule[-_\s]?b\b/.test(name)) add('schedule_b', 0.55, 'filename:schedule_b');
  if (/schedule\s*[-:]?\s*b\b/.test(text)) add('schedule_b', 0.45, 'text:schedule_b');

  if (/schedule[-_\s]?a\b/.test(name)) add('schedule_a', 0.55, 'filename:schedule_a');
  if (/schedule\s*[-:]?\s*a\b/.test(text)) add('schedule_a', 0.45, 'text:schedule_a');

  if (/schedule[-_\s]?c\b/.test(name)) add('schedule_c', 0.55, 'filename:schedule_c');
  if (/schedule\s*[-:]?\s*c\b/.test(text)) add('schedule_c', 0.45, 'text:schedule_c');

  if (/schedule[-_\s]?d\b/.test(name)) add('schedule_d', 0.55, 'filename:schedule_d');
  if (/schedule\s*[-:]?\s*d\b/.test(text)) add('schedule_d', 0.45, 'text:schedule_d');

  // Traffic Survey
  if (name.includes('traffic') || name.includes('axle') || name.includes('od_survey')) {
    add('traffic_survey', 0.55, 'filename:traffic');
  }
  if (
    text.includes('traffic survey') ||
    text.includes('aadt') ||
    text.includes('pcu') ||
    text.includes('classified volume count') ||
    text.includes('axle load')
  ) {
    add('traffic_survey', 0.45, 'text:traffic_indicators');
  }

  // Pavement Design
  if (name.includes('pavement') || name.includes('crust') || name.includes('irc37') || name.includes('irc_37')) {
    add('pavement_design', 0.55, 'filename:pavement');
  }
  if (
    text.includes('pavement design') ||
    text.includes('irc:37') ||
    text.includes('irc:58') ||
    text.includes('design msa') ||
    text.includes('subgrade cbr') ||
    text.includes('crust thickness')
  ) {
    add('pavement_design', 0.45, 'text:pavement_indicators');
  }

  // Supporting Technical Documents
  if (
    name.includes('geotech') ||
    name.includes('hydrolog') ||
    name.includes('road_safety') ||
    name.includes('safety_audit') ||
    name.includes('strip_plan') ||
    name.includes('annexure') ||
    name.includes('soil') ||
    name.includes('inventory')
  ) {
    add('supporting_technical', 0.5, 'filename:supporting_technical');
  }
  if (
    text.includes('geotechnical investigation') ||
    text.includes('hydrological') ||
    text.includes('road safety audit') ||
    text.includes('strip plan') ||
    text.includes('drainage design')
  ) {
    add('supporting_technical', 0.4, 'text:supporting_technical');
  }

  // Presentations in PDF format
  if (name.includes('patsc') || name.includes('presentation') || name.includes('deck')) {
    add('presentation', 0.65, 'filename:presentation');
  }

  // Main DPR Report (including Feasibility / Detailed Project Reports downloaded from NHAI/MoRTH/state PWDs)
  if (
    name.includes('dpr') ||
    name.includes('main_report') ||
    name.includes('main report') ||
    name.includes('volume') ||
    name.includes('vol-') ||
    name.includes('vol_') ||
    name.includes('feasibility') ||
    /\b(?:nh|sh|mdr)[-_]?\d+/i.test(name)
  ) {
    add('report', 0.45, 'filename:dpr_report');
  }
  if (
    text.includes('detailed project report') ||
    text.includes('feasibility study') ||
    text.includes('executive summary') ||
    text.includes('salient features') ||
    text.includes('typical cross') ||
    text.includes('summary of cost') ||
    sheets.includes('summary')
  ) {
    add('report', 0.45, 'text:dpr_report');
  }
  if (/\b(?:km\.?|ch\.?)\s*\d+\+\d+/.test(text) && (text.includes('carriageway') || text.includes('culvert') || text.includes('bridge') || text.includes('alignment'))) {
    add('report', 0.25, 'text:highway_corridor_markers');
  }

  let bestType: DocumentType = 'unknown';
  let bestScore = 0;
  let bestSignals: string[] = [];
  for (const [docType, info] of scores.entries()) {
    if (info.score > bestScore) {
      bestScore = info.score;
      bestType = docType;
      bestSignals = info.signals;
    }
  }

  const confidence = Number(Math.min(0.99, Math.max(0.25, bestScore)).toFixed(2));
  if (bestType === 'unknown' || bestScore < 0.4) {
    return {
      documentType: 'unknown',
      confidence: bestScore > 0 ? confidence : 0.25,
      manualClassificationRequired: true,
      matchedSignals: bestSignals.length > 0 ? bestSignals : ['no_confident_match'],
    };
  }

  return {
    documentType: bestType,
    confidence,
    manualClassificationRequired: confidence < 0.65,
    matchedSignals: bestSignals,
  };
}

export function classifyDocument(params: {
  filename: string;
  mimeType: string;
  sampleText?: string;
  sheetNames?: string[];
}): DocumentType {
  return classifyDocumentWithConfidence(params).documentType;
}
