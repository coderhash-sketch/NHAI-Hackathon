import fs from 'node:fs';
import zlib from 'node:zlib';

export interface PptxMetadataSummary {
  slideCount: number;
  slideTitles: Array<{ slideNumber: number; title: string; snippet: string }>;
  slideLines: Array<{ slideNumber: number; lines: string[] }>;
  note: string;
}

interface ZipCentralEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

function parseZipCentralDirectory(buf: Buffer): ZipCentralEntry[] {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Missing ZIP end-of-central-directory signature');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries > 2000 || centralDirOffset + centralDirSize > buf.length) {
    throw new Error('Corrupt or oversized PPTX archive directory');
  }

  const entries: ZipCentralEntry[] = [];
  let ptr = centralDirOffset;
  for (let i = 0; i < totalEntries && ptr + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(ptr) !== 0x02014b50) break;
    const compressionMethod = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const uncompressedSize = buf.readUInt32LE(ptr + 24);
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);

    const name = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

function readZipEntryText(buf: Buffer, entry: ZipCentralEntry): string {
  if (entry.uncompressedSize > 5 * 1024 * 1024) {
    throw new Error(`PPTX XML entry ${entry.name} exceeds safety limit`);
  }
  const off = entry.localHeaderOffset;
  if (off + 30 > buf.length || buf.readUInt32LE(off) !== 0x04034b50) {
    throw new Error(`Invalid local header for ${entry.name}`);
  }
  const nameLen = buf.readUInt16LE(off + 26);
  const extraLen = buf.readUInt16LE(off + 28);
  const dataStart = off + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > buf.length) {
    throw new Error(`Truncated entry ${entry.name}`);
  }
  const slice = buf.subarray(dataStart, dataEnd);
  if (entry.compressionMethod === 0) {
    return slice.toString('utf8');
  }
  if (entry.compressionMethod === 8) {
    return zlib.inflateRawSync(slice, { maxOutputLength: 5 * 1024 * 1024 }).toString('utf8');
  }
  return '';
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

export function extractPptxMetadata(buffer: Buffer): PptxMetadataSummary {
  if (buffer.length < 4 || buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
    throw new Error('Invalid PPTX archive header');
  }

  const entries = parseZipCentralDirectory(buffer);
  const hasPresentationXml = entries.some((e) => e.name === 'ppt/presentation.xml');
  const slideEntries = entries
    .map((e) => {
      const m = e.name.match(/^ppt\/slides\/slide(\d+)\.xml$/);
      return m ? { entry: e, slideNumber: Number(m[1]) } : null;
    })
    .filter((x): x is { entry: ZipCentralEntry; slideNumber: number } => x !== null)
    .sort((a, b) => a.slideNumber - b.slideNumber);

  if (!hasPresentationXml && slideEntries.length === 0) {
    throw new Error('Archive does not contain ppt/presentation.xml or slide XML parts');
  }

  const slideTitles: Array<{ slideNumber: number; title: string; snippet: string }> = [];
  const slideLines: Array<{ slideNumber: number; lines: string[] }> = [];
  for (const { entry, slideNumber } of slideEntries.slice(0, 150)) {
    let xml = '';
    try {
      xml = readZipEntryText(buffer, entry);
    } catch {
      continue;
    }
    const paragraphs: string[] = [];
    const pMatches = xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g);
    for (const p of pMatches) {
      const runs = Array.from(p[1].matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)).map((m) =>
        decodeXmlEntities(m[1])
      );
      const joined = runs.join('').replace(/\s+/g, ' ').trim();
      if (joined) paragraphs.push(joined);
    }
    if (paragraphs.length === 0) {
      const textMatches = Array.from(xml.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g))
        .map((m) => decodeXmlEntities(m[1]).trim())
        .filter(Boolean);
      paragraphs.push(...textMatches);
    }
    const title = paragraphs[0] || `Slide ${slideNumber}`;
    const snippet = paragraphs.slice(0, 8).join(' · ').slice(0, 260);
    slideTitles.push({ slideNumber, title: title.slice(0, 120), snippet });
    slideLines.push({ slideNumber, lines: paragraphs });
  }

  return {
    slideCount: slideEntries.length,
    slideTitles,
    slideLines,
    note: 'Extracted PPTX slide summaries and text lines; full slide visual diagrams and CAD validation are outside scope.',
  };
}

export function readPptxFileMetadata(filePath: string): PptxMetadataSummary {
  const buf = fs.readFileSync(filePath);
  return extractPptxMetadata(buf);
}
