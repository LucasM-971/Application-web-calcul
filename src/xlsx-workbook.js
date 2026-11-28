
const fs = require('fs/promises');
const path = require('path');
const zlib = require('zlib');

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_FILE_SIGNATURE = 0x02014b50;
const LOCAL_FILE_SIGNATURE = 0x04034b50;

function decodeXml(value = '') {
  return String(value)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number.parseInt(decimal, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function parseAttributes(fragment = '') {
  const attributes = {};
  const pattern = /([\w:.-]+)="([^"]*)"/g;
  let match;

  while ((match = pattern.exec(fragment)) !== null) {
    attributes[match[1]] = decodeXml(match[2]);
  }

  return attributes;
}

function columnIndex(cellRef = '') {
  const letters = String(cellRef).match(/^[A-Z]+/i)?.[0] || '';

  return letters
    .toUpperCase()
    .split('')
    .reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0);
}

function rowIndex(cellRef = '') {
  const match = String(cellRef).match(/\d+/);
  return match ? Number.parseInt(match[0], 10) : 0;
}

function xmlTagValue(xml, tagName) {
  const match = String(xml).match(new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`));
  return match ? decodeXml(match[1]) : '';
}

function findEndOfCentralDirectory(buffer) {
  const minOffset = Math.max(0, buffer.length - 0xffff - 22);

  for (let offset = buffer.length - 22; offset >= minOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === EOCD_SIGNATURE) {
      return offset;
    }
  }

  throw new Error('Archive XLSX invalide: repertoire ZIP introuvable.');
}

function normalizeZipPath(value = '') {
  return path.posix.normalize(String(value).replace(/\\/g, '/').replace(/^\/+/, ''));
}

function readZipEntries(buffer) {
  const entries = new Map();
  const eocdOffset = findEndOfCentralDirectory(buffer);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralOffset = buffer.readUInt32LE(eocdOffset + 16);
  let offset = centralOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_FILE_SIGNATURE) {
      throw new Error('Archive XLSX invalide: entree ZIP illisible.');
    }

    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const fileNameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = normalizeZipPath(buffer.toString('utf8', offset + 46, offset + 46 + fileNameLength));
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataOffset, dataOffset + compressedSize);

    if (buffer.readUInt32LE(localOffset) !== LOCAL_FILE_SIGNATURE) {
      throw new Error(`Archive XLSX invalide: fichier ${name} illisible.`);
    }

    entries.set(name, method === 0 ? compressed : zlib.inflateRawSync(compressed));
    offset += 46 + fileNameLength + extraLength + commentLength;
  }

  return entries;
}

function entryText(entries, name) {
  const value = entries.get(normalizeZipPath(name));
  return value ? value.toString('utf8') : '';
}

function loadSharedStrings(entries) {
  const xml = entryText(entries, 'xl/sharedStrings.xml');
  if (!xml) return [];

  return [...xml.matchAll(/<si\b[\s\S]*?<\/si>/g)].map(([item]) => (
    [...item.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
      .map((match) => decodeXml(match[1]))
      .join('')
  ));
}

function loadWorkbookSheets(entries) {
  const workbookXml = entryText(entries, 'xl/workbook.xml');
  const relationshipsXml = entryText(entries, 'xl/_rels/workbook.xml.rels');
  const relationships = new Map();

  for (const match of relationshipsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attributes = parseAttributes(match[1]);
    if (attributes.Id && attributes.Target) {
      relationships.set(attributes.Id, normalizeZipPath(path.posix.join('xl', attributes.Target)));
    }
  }

  return [...workbookXml.matchAll(/<sheet\b([^>]*)\/?>/g)]
    .map((match) => {
      const attributes = parseAttributes(match[1]);
      return {
        name: attributes.name || '',
        path: relationships.get(attributes['r:id']) || '',
      };
    })
    .filter((sheet) => sheet.name && sheet.path);
}

function parseCellValue(cellAttributes, cellXml, sharedStrings) {
  const type = cellAttributes.t || '';

  if (type === 'inlineStr') {
    return [...cellXml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)]
      .map((match) => decodeXml(match[1]))
      .join('');
  }

  const raw = xmlTagValue(cellXml, 'v');
  if (raw === '') return '';

  if (type === 's') {
    return sharedStrings[Number.parseInt(raw, 10)] || '';
  }

  if (type === 'b') {
    return raw === '1' ? 'TRUE' : 'FALSE';
  }

  const number = Number(raw);
  return Number.isFinite(number) ? number : raw;
}

function readWorksheet(entries, sheetPath, sharedStrings) {
  const xml = entryText(entries, sheetPath);
  const rowsByIndex = new Map();
  let maxRow = 0;
  let maxColumn = 0;

  for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowAttributes = parseAttributes(rowMatch[1]);
    const rowNumber = Number.parseInt(rowAttributes.r || '', 10) || 0;
    const cells = {};

    const rowXml = rowMatch[2].replace(/<c\b([^>]*)\/>/g, '<c$1></c>');

    for (const cellMatch of rowXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attributes = parseAttributes(cellMatch[1] || '');
      const ref = attributes.r || '';
      const row = rowIndex(ref) || rowNumber;
      const column = columnIndex(ref);

      if (!row || !column) continue;

      const value = parseCellValue(attributes, cellMatch[2] || '', sharedStrings);
      if (value === '') continue;

      cells[column] = value;
      maxRow = Math.max(maxRow, row);
      maxColumn = Math.max(maxColumn, column);
    }

    if (Object.keys(cells).length) {
      rowsByIndex.set(rowNumber || maxRow, cells);
    }
  }

  const rows = Array.from({ length: maxRow }, (_, index) => {
    const row = rowsByIndex.get(index + 1) || {};
    return Array.from({ length: maxColumn }, (_, columnIndexValue) => row[columnIndexValue + 1] ?? '');
  });

  return {
    rows,
    columnCount: maxColumn,
  };
}

async function readXlsxWorkbook(filePath) {
  const buffer = await fs.readFile(filePath);
  const entries = readZipEntries(buffer);
  const sharedStrings = loadSharedStrings(entries);
  const sheets = loadWorkbookSheets(entries).map((sheet) => ({
    name: sheet.name,
    ...readWorksheet(entries, sheet.path, sharedStrings),
  }));

  return { sheets };
}

module.exports = {
  readXlsxWorkbook,
};
