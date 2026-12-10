export type DocumentType =
  | 'report'
  | 'schedule_a'
  | 'schedule_b'
  | 'schedule_c'
  | 'schedule_d'
  | 'tcs_schedule'
  | 'tcs_drawing'
  | 'workbook'
  | 'presentation'
  | 'unknown';

export function classifyDocument(params: {
  filename: string;
  mimeType: string;
  sampleText?: string;
  sheetNames?: string[];
}): DocumentType {
  const name = params.filename.toLowerCase();
  const text = (params.sampleText || '').toLowerCase();
  const sheets = (params.sheetNames || []).map((s) => s.toLowerCase()).join(' ');

  if (
    params.mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    name.endsWith('.xlsx')
  ) {
    return 'workbook';
  }

  if (
    params.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    name.endsWith('.pptx')
  ) {
    return 'presentation';
  }

  if (
    name.includes('tcs') &&
    (name.includes('drawing') || name.includes('drg') || text.includes('not to scale') || text.includes('drawing no'))
  ) {
    return 'tcs_drawing';
  }

  if (
    name.includes('tcs') ||
    text.includes('typical cross section schedule') ||
    (text.includes('tcs') && text.includes('from') && text.includes('to') && text.includes('length'))
  ) {
    return 'tcs_schedule';
  }

  if (name.includes('schedule_b') || name.includes('schedule-b') || name.includes('schedule b') || text.includes('schedule - b') || text.includes('schedule b')) {
    return 'schedule_b';
  }
  if (name.includes('schedule_a') || name.includes('schedule-a') || name.includes('schedule a') || text.includes('schedule - a')) {
    return 'schedule_a';
  }
  if (name.includes('schedule_c') || name.includes('schedule-c') || name.includes('schedule c') || text.includes('schedule - c')) {
    return 'schedule_c';
  }
  if (name.includes('schedule_d') || name.includes('schedule-d') || name.includes('schedule d') || text.includes('schedule - d')) {
    return 'schedule_d';
  }

  if (name.includes('drawing') || name.includes('drg') || text.includes('drawing title')) {
    return 'tcs_drawing';
  }

  if (name.includes('presentation') || name.includes('deck') || name.includes('slides')) {
    return 'presentation';
  }

  if (name.includes('report') || name.includes('dpr') || text.includes('detailed project report') || sheets.includes('summary')) {
    return 'report';
  }

  return 'unknown';
}
