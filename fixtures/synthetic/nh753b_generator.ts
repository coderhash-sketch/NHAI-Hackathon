import PDFDocument from 'pdfkit';
import ExcelJS from 'exceljs';

function buildPdf(lines: string[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const doc = new PDFDocument({ size: 'A4', margin: 38 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    for (const line of lines) {
      doc.fontSize(9.5).text(line, { lineGap: 3 });
    }
    doc.end();
  });
}

export interface SyntheticPackageFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

export async function generateSyntheticNh753bPackage(options?: {
  cleanBaseline?: boolean;
}): Promise<SyntheticPackageFile[]> {
  const clean = Boolean(options?.cleanBaseline);

  // 1. Synthetic TCS Schedule covering 116+670 to 172+900 (56,230 m)
  const tcsLines = [
    'NH-753B SYNTHETIC TYPICAL CROSS SECTION SCHEDULE (TEST FIXTURE)',
    'Project Span: Ch. 116+670 to Ch. 172+900 (56230 m)',
    '116+670 124+000 7330 m TCS-1 Mainline Width 7.0 m',
    '124+000 132+500 8500 m TCS-2 Mainline Width 10.0 m',
    '132+500 141+000 8500 m TCS-3 Mainline Width 10.0 m',
    '141+000 148+500 7500 m TCS-4 Mainline Width 7.0 m',
    '148+500 156+000 7500 m TCS-5 Mainline Width 10.0 m',
    '156+000 164+500 8500 m TCS-6 Mainline Width 10.0 m',
    '164+500 172+900 8400 m TCS-7 Mainline Width 7.0 m',
    '126+100 127+350 1250 m TCS-8A Service Road Width 5.5 m',
    '148+500 149+560 1060 m TCS-13A Slip Road Width 7.5 m',
  ];

  // 2. Synthetic Schedule B (clean or with candidate discrepancies for demo triage)
  const sbLines = [
    'SCHEDULE - B (SYNTHETIC TEST FIXTURE) : NH-753B',
    'Service Road Schedule:',
    '126+100 127+350 Service Road LHS 625 m RHS 625 m Total 1250 m TCS-8A',
    clean
      ? 'Total Service Road Length = 1250 m'
      : 'Total Service Road Length = 1320 m',
    'Slip Road Schedule:',
    clean
      ? '148+500 149+560 Slip Road 1060 m TCS-13A'
      : '148+250 149+560 Slip Road 1060 m TCS-13',
    'Total Slip Road Length = 1060 m',
  ];

  // 3. Synthetic TCS Drawing PDF (embedded text only)
  const drgLines = [
    'SYNTHETIC DRAWING TITLE: TYPICAL CROSS SECTION DETAILS NH-753B',
    'Drawing No: NH753B-TCS-01 (NOT TO SCALE)',
    'TCS-1 Mainline Carriageway Width 7.00 m Shoulder 1.50 m',
    'TCS-8A Service Road Carriageway Width 5.50 m',
    'TCS-13A Slip Road Carriageway Width 7.50 m',
  ];

  // 4. Synthetic Cost Estimate Workbook (.xlsx)
  const wb = new ExcelJS.Workbook();
  const abs = wb.addWorksheet('Abstract');
  abs.addRow(['Item Code', 'Description', 'Unit', 'Quantity', 'Rate', 'Amount', 'Schedule Ref']);
  abs.addRow(['1.01', 'Mainline Granular Sub-Base (116+670 to 172+900)', 'cum', 45000, 1450, 65250000, 'TCS-1']);
  abs.addRow([
    '2.01',
    'Service Road Flexible Pavement',
    'sqm',
    6875,
    1850,
    clean ? 12718750 : 12950000, // Discrepancy in qty*rate when not clean
    'TCS-8A',
  ]);
  abs.addRow(['3.01', 'Slip Road Bituminous Concrete', 'sqm', 7950, 2100, 16695000, 'TCS-13A']);

  const meas = wb.addWorksheet('Measurement');
  meas.addRow(['Item Code', 'Description', 'Unit', 'Quantity', 'Rate', 'Amount']);
  meas.addRow(['1.01', 'Mainline Granular Sub-Base Measurement', 'cum', 45000, 1450, 65250000]);
  meas.addRow(['2.01', 'Service Road Flexible Pavement Measurement', 'sqm', 6875, 1850, 12718750]);
  meas.addRow(['3.01', 'Slip Road Bituminous Concrete Measurement', 'sqm', 7950, 2100, 16695000]);

  const recap = wb.addWorksheet('Recap');
  recap.addRow(['Component', 'Description', 'Amount']);
  recap.addRow(['Civil Works', 'Mainline + Service & Slip Roads', 94663750]);
  recap.addRow(['Contingencies', '2.5% Provisional Sum', 2366594]);
  recap.addRow(['Grand Total', 'Estimated Project Civil Cost', 97030344]);

  const [tcsBuf, sbBuf, drgBuf, wbArr] = await Promise.all([
    buildPdf(tcsLines),
    buildPdf(sbLines),
    buildPdf(drgLines),
    wb.xlsx.writeBuffer(),
  ]);

  return [
    {
      originalname: 'NH753B_TCS_Schedule_Synthetic.pdf',
      mimetype: 'application/pdf',
      buffer: tcsBuf,
    },
    {
      originalname: 'NH753B_Schedule_B_Synthetic.pdf',
      mimetype: 'application/pdf',
      buffer: sbBuf,
    },
    {
      originalname: 'NH753B_TCS_Drawing_Synthetic.pdf',
      mimetype: 'application/pdf',
      buffer: drgBuf,
    },
    {
      originalname: 'NH753B_Cost_Estimate_Synthetic.xlsx',
      mimetype: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: Buffer.from(wbArr),
    },
  ];
}
