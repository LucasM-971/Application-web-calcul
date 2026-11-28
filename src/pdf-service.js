
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN_X = 40;
const TOP_Y = 805;
const BOTTOM_Y = 52;
const BBS_LOGO_PATH = path.join(__dirname, '..', 'public', 'assets', 'img', 'bbs-logo.jpg');
const LIST_PAGE_WIDTH = PAGE_HEIGHT;
const LIST_PAGE_HEIGHT = PAGE_WIDTH;
const LIST_MARGIN_X = 26;
const LIST_FIRST_SECTION_TOP_Y = 456;
const LIST_CONTINUATION_TOP_Y = LIST_PAGE_HEIGHT - 26;
const LIST_BOTTOM_Y = 42;
const LIST_LOGO_WIDTH = 178;
const LIST_LOGO_HEIGHT = 110;
const LIST_SECTION_HEADER_HEIGHT = 34;
const LIST_TABLE_HEADER_HEIGHT = 28;
const LIST_ROW_HEIGHT = 23;
const LIST_SECTION_TABLE_GAP = 8;
const LIST_SECTION_GAP = 28;
const LIST_TABLE_FONT_SIZE = 8.2;
const LIST_SECTION_BLUE = '0.17 0.52 0.73';
const LIST_TABLE_DARK = '0.19 0.29 0.37';
const LIST_BORDER = '0.85 0.85 0.85';
const LIST_EVEN_ROW = '0.96 0.96 0.96';
const LIST_ODD_ROW = '1 1 1';
const LIST_SUMMARY_GAP = 18;
const LIST_SUMMARY_HEADER_HEIGHT = 52;
const LIST_SUMMARY_ROW_HEIGHT = 42;
const LIST_SUMMARY_TOTAL_HEIGHT = 54;
const LIST_SUMMARY_COLUMNS = Object.freeze([
  { key: 'port', label: 'Port', width: 360, align: 'left' },
  { key: 'prix', label: 'Prix', width: 240, align: 'center' },
  { key: 'mesures', label: 'Mesures', width: 0, align: 'center' },
]);
const LIST_SUMMARY_COLUMNS_WITHOUT_PRICES = Object.freeze([
  { key: 'port', label: 'Port', width: 560, align: 'left' },
  { key: 'mesures', label: 'Mesures', width: 0, align: 'center' },
]);
const LIST_COLUMNS = Object.freeze([
  { key: 'date', label: 'Date', width: 66 },
  { key: 'bon', label: 'N° BON', width: 84 },
  { key: 'tracage', label: 'N° Traçage', width: 75 },
  { key: 'client', label: 'Client', width: 114 },
  { key: 'bateau', label: 'Bateau', width: 96 },
  { key: 'port', label: 'Port', width: 105 },
  { key: 'tonnage', label: 'Tonnage', width: 66 },
  { key: 'marchandises', label: 'Marchandises', width: 120 },
  { key: 'prix', label: 'Prix', width: 64 },
]);
const LIST_COLUMNS_WITHOUT_PRICES = Object.freeze([
  { key: 'date', label: 'Date', width: 66 },
  { key: 'bon', label: 'N° BON', width: 84 },
  { key: 'tracage', label: 'N° Traçage', width: 75 },
  { key: 'client', label: 'Client', width: 124 },
  { key: 'bateau', label: 'Bateau', width: 106 },
  { key: 'port', label: 'Port', width: 119 },
  { key: 'tonnage', label: 'Tonnage', width: 66 },
  { key: 'marchandises', label: 'Marchandises', width: 150 },
]);
const TABLE_WIDTH = PAGE_WIDTH - (MARGIN_X * 2);
const TABLE_CELL_FONT_SIZE = 7;
const TABLE_CELL_LINE_HEIGHT = 9.5;
const TABLE_CELL_RIGHT_GAP = 4;
const TABLE_HEADER_FONT_SIZE = 7.5;
const TABLE_HEADER_HEIGHT = 23;
const TABLE_COLUMNS = Object.freeze([
  { key: 'date', label: 'Date', x: 44, width: 46, maxCharacters: 10, maxLines: 1 },
  { key: 'auteur', label: 'Auteur', x: 94, width: 58, maxCharacters: 14, maxLines: 2 },
  { key: 'client', label: 'Client', x: 156, width: 88, maxCharacters: 17, maxLines: 2 },
  { key: 'bateau', label: 'Bateau', x: 248, width: 62, maxCharacters: 12, maxLines: 2 },
  { key: 'trajet', label: 'Trajet', x: 314, width: 108, maxCharacters: 20, maxLines: 2 },
  { key: 'marchandises', label: 'Marchandise', x: 426, width: 74, maxCharacters: 17, maxLines: 2 },
  { key: 'tonnage', label: 'Tonnage', x: 504, width: 50, maxCharacters: 12, maxLines: 1, align: 'right' },
]);
const STANDARD_DRAFT_POSITIONS = Object.freeze([
  ['avant', 'Avant'],
  ['milieu', 'Milieu'],
  ['arriere', 'Arrière'],
]);
const EIGHT_SCALE_DRAFT_POSITIONS = Object.freeze([
  ['avant', 'Avant'],
  ['milieu_1', 'Milieu 1'],
  ['milieu_2', 'Milieu 2'],
  ['arriere', 'Arrière'],
]);
const SLIP_LOGO_WIDTH = 112;
const SLIP_LOGO_HEIGHT = 70;
const SLIP_CELL_STROKE = '0.70 0.70 0.70';
const SLIP_CELL_LINE_WIDTH = 0.55;

function normalizePdfText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\u00A0-\u00FF\u20AC]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function winAnsiCode(character) {
  if (character === '€') return 0x80;

  const code = character.codePointAt(0);
  if (code >= 0x20 && code <= 0x7e) return code;
  if (code >= 0xa0 && code <= 0xff) return code;
  return null;
}

function escapePdfText(value) {
  let result = '';

  for (const character of normalizePdfText(value)) {
    const code = winAnsiCode(character);
    if (code === null) {
      result += ' ';
    } else if (character === '\\') {
      result += '\\\\';
    } else if (character === '(') {
      result += '\\(';
    } else if (character === ')') {
      result += '\\)';
    } else if (code >= 0x20 && code <= 0x7e) {
      result += character;
    } else {
      result += `\\${code.toString(8).padStart(3, '0')}`;
    }
  }

  return result;
}

function number(value) {
  if (typeof value === 'number') return value;
  const parsed = Number(String(value || '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatDecimalWithoutRounding(value, decimals = 3) {
  if (value === undefined || value === null || String(value).trim() === '') return '-';
  const raw = String(value).trim().replace(/\s/g, '').replace(',', '.');
  const match = raw.match(/(-?)(\d+)(?:\.(\d+))?/);
  if (!match) return '-';
  if (decimals <= 0) return `${match[1]}${match[2]}`;
  const decimalText = (match[3] || '').padEnd(decimals, '0').slice(0, decimals);
  return `${match[1]}${match[2]},${decimalText}`;
}

function pick(row, keys, fallback = '') {
  for (const key of keys) {
    const value = row?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return fallback;
}

function formatDate(value) {
  if (!value) return '-';
  if (value instanceof Date) return value.toLocaleDateString('fr-FR');
  const raw = String(value);
  const isoDate = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) {
    return `${isoDate[3]}/${isoDate[2]}/${isoDate[1]}`;
  }
  return raw;
}

function formatWeight(value) {
  if (value === undefined || value === null || String(value).trim() === '') return '-';
  return `${formatDecimalWithoutRounding(value, 3)} t`;
}

function shortenWord(word, maxCharacters) {
  if (word.length <= maxCharacters) return [word];

  const chunks = [];
  let remaining = word;
  while (remaining.length > maxCharacters) {
    const hyphenIndex = remaining.lastIndexOf('-', maxCharacters - 1);
    const slashIndex = remaining.lastIndexOf('/', maxCharacters - 1);
    const breakIndex = Math.max(hyphenIndex, slashIndex);

    if (breakIndex > 0) {
      chunks.push(remaining.slice(0, breakIndex + 1));
      remaining = remaining.slice(breakIndex + 1);
    } else {
      chunks.push(remaining.slice(0, maxCharacters));
      remaining = remaining.slice(maxCharacters);
    }
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function wrapText(value, maxCharacters, maxLines = 3) {
  const text = normalizePdfText(value);
  if (!text) return ['-'];

  const lines = [];
  let line = '';

  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length <= maxCharacters) {
      line = candidate;
      continue;
    }

    if (line) lines.push(line);

    if (word.length > maxCharacters) {
      const chunks = shortenWord(word, maxCharacters);
      lines.push(...chunks.slice(0, -1));
      line = chunks.at(-1) || '';
    } else {
      line = word;
    }
  }

  if (line) lines.push(line);

  const visibleLines = lines.slice(0, maxLines);
  if (lines.length > maxLines && visibleLines.length) {
    const lastIndex = visibleLines.length - 1;
    const lastLine = visibleLines[lastIndex];
    visibleLines[lastIndex] = lastLine.length >= maxCharacters
      ? `${lastLine.slice(0, Math.max(0, maxCharacters - 1))}.`
      : `${lastLine}.`;
  }

  return visibleLines;
}

const PDF_CHARACTER_WIDTHS = Object.freeze({
  ' ': 0.28,
  '.': 0.28,
  ',': 0.28,
  ':': 0.28,
  ';': 0.28,
  '-': 0.33,
  '/': 0.28,
  "'": 0.19,
  '"': 0.36,
  '(': 0.33,
  ')': 0.33,
  '+': 0.58,
  '0': 0.56,
  '1': 0.56,
  '2': 0.56,
  '3': 0.56,
  '4': 0.56,
  '5': 0.56,
  '6': 0.56,
  '7': 0.56,
  '8': 0.56,
  '9': 0.56,
  A: 0.67,
  B: 0.67,
  C: 0.72,
  D: 0.72,
  E: 0.67,
  F: 0.61,
  G: 0.78,
  H: 0.72,
  I: 0.28,
  J: 0.50,
  K: 0.67,
  L: 0.56,
  M: 0.83,
  N: 0.72,
  O: 0.78,
  P: 0.67,
  Q: 0.78,
  R: 0.72,
  S: 0.67,
  T: 0.61,
  U: 0.72,
  V: 0.67,
  W: 0.94,
  X: 0.67,
  Y: 0.67,
  Z: 0.61,
  a: 0.56,
  b: 0.56,
  c: 0.50,
  d: 0.56,
  e: 0.56,
  f: 0.28,
  g: 0.56,
  h: 0.56,
  i: 0.22,
  j: 0.22,
  k: 0.50,
  l: 0.22,
  m: 0.83,
  n: 0.56,
  o: 0.56,
  p: 0.56,
  q: 0.56,
  r: 0.33,
  s: 0.50,
  t: 0.28,
  u: 0.56,
  v: 0.50,
  w: 0.72,
  x: 0.50,
  y: 0.50,
  z: 0.50,
});

function drawText(commands, x, y, text, options = {}) {
  const font = options.bold ? 'F2' : 'F1';
  const size = options.size || 9;
  const safeText = escapePdfText(text);
  const textCommand = `BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${safeText}) Tj ET`;
  if (options.color) {
    commands.push(`q ${options.color} rg ${textCommand} Q`);
  } else {
    commands.push(textCommand);
  }
}

function drawLine(commands, x1, y1, x2, y2, color = '0.82 0.85 0.89') {
  commands.push(`q ${color} RG 0.7 w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`);
}

function drawBox(commands, x, y, width, height, color = '0.95 0.96 0.98') {
  commands.push(`q ${color} rg ${x.toFixed(2)} ${(y - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re f Q`);
}

function drawStrokeBox(commands, x, y, width, height, color = '0.55 0.55 0.55', lineWidth = 0.8) {
  commands.push(`q ${color} RG ${lineWidth} w ${x.toFixed(2)} ${(y - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re S Q`);
}

function drawFilledStrokeBox(commands, x, y, width, height, fill = '0.98 0.98 0.98', stroke = '0.55 0.55 0.55') {
  commands.push(`q ${fill} rg ${stroke} RG 0.8 w ${x.toFixed(2)} ${(y - height).toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)} re B Q`);
}

function textWidthEstimate(value, size = 9) {
  return [...normalizePdfText(value)].reduce((sum, character) => {
    return sum + ((PDF_CHARACTER_WIDTHS[character] || 0.53) * size);
  }, 0);
}

function truncateTextToWidth(value, maxWidth, size) {
  const marker = '.';
  let text = normalizePdfText(value);
  if (textWidthEstimate(text, size) <= maxWidth) return text;

  while (text && textWidthEstimate(`${text}${marker}`, size) > maxWidth) {
    text = text.slice(0, -1).trimEnd();
  }

  return text ? `${text}${marker}` : marker;
}

function splitTextToWidth(value, maxWidth, size) {
  const chunks = [];
  let chunk = '';

  for (const character of normalizePdfText(value)) {
    const candidate = `${chunk}${character}`;
    if (!chunk || textWidthEstimate(candidate, size) <= maxWidth) {
      chunk = candidate;
      continue;
    }

    chunks.push(chunk);
    chunk = character;
  }

  if (chunk) chunks.push(chunk);
  return chunks;
}

function wrapTextToWidth(value, maxWidth, options = {}) {
  const size = options.size || 9;
  const maxLines = options.maxLines || 3;
  const text = normalizePdfText(value);
  if (!text) return ['-'];

  const lines = [];
  let line = '';

  for (const word of text.split(/\s+/)) {
    if (textWidthEstimate(word, size) > maxWidth) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(...splitTextToWidth(word, maxWidth, size));
      continue;
    }

    const candidate = line ? `${line} ${word}` : word;
    if (textWidthEstimate(candidate, size) <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line) lines.push(line);
    line = word;
  }

  if (line) lines.push(line);

  const visibleLines = lines.slice(0, maxLines);
  if (lines.length > maxLines && visibleLines.length) {
    const lastIndex = visibleLines.length - 1;
    visibleLines[lastIndex] = truncateTextToWidth(visibleLines[lastIndex], maxWidth, size);
  }

  return visibleLines;
}

function drawCenteredText(commands, x, y, width, text, options = {}) {
  const size = options.size || 9;
  const textWidth = textWidthEstimate(text, size);
  drawText(commands, x + Math.max(0, (width - textWidth) / 2), y, text, options);
}

function drawRightText(commands, x, y, width, text, options = {}) {
  const size = options.size || 9;
  const textWidth = textWidthEstimate(text, size);
  drawText(commands, x + Math.max(0, width - textWidth), y, text, options);
}

function centeredTextBaseline(topY, height, lineCount, fontSize, lineHeight) {
  const centerY = topY - (height / 2);
  return centerY - (fontSize * 0.25) + (((lineCount - 1) * lineHeight) / 2);
}

function drawCellText(commands, x, y, width, text, options = {}) {
  if (options.align === 'right') {
    drawRightText(commands, x, y, width, text, options);
    return;
  }

  if (options.align === 'center') {
    drawCenteredText(commands, x, y, width, text, options);
    return;
  }

  drawText(commands, x, y, text, options);
}

function createPdfPage() {
  return {
    commands: [],
    images: [],
  };
}

function mimeTypeFromPath(filePath) {
  const extension = path.extname(filePath || '').toLowerCase();
  if (extension === '.jpg' || extension === '.jpeg') return 'image/jpeg';
  if (extension === '.png') return 'image/png';
  return '';
}

function imageSourceBuffer(source) {
  if (!source) return null;

  if (Buffer.isBuffer(source)) {
    return { buffer: source, mimeType: '' };
  }

  if (source.filePath) {
    try {
      return {
        buffer: fs.readFileSync(source.filePath),
        mimeType: source.mimeType || mimeTypeFromPath(source.filePath),
      };
    } catch (error) {
      return null;
    }
  }

  if (source.buffer) {
    return {
      buffer: Buffer.from(source.buffer),
      mimeType: source.mimeType || '',
    };
  }

  const value = String(source || '');
  const dataUrlMatch = value.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!dataUrlMatch) return null;

  try {
    return {
      mimeType: dataUrlMatch[1] || '',
      buffer: dataUrlMatch[2]
        ? Buffer.from(dataUrlMatch[3], 'base64')
        : Buffer.from(decodeURIComponent(dataUrlMatch[3]), 'binary'),
    };
  } catch (error) {
    return null;
  }
}

function jpegInfo(buffer) {
  if (!buffer || buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }

  const sofMarkers = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  let offset = 2;

  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    while (buffer[offset] === 0xff) offset += 1;
    const marker = buffer[offset];
    offset += 1;

    if (marker === 0xd8 || marker === 0xd9) continue;
    if (marker === 0xda || offset + 2 > buffer.length) break;

    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) break;

    if (sofMarkers.has(marker)) {
      return {
        bitsPerComponent: buffer[offset + 2],
        height: buffer.readUInt16BE(offset + 3),
        width: buffer.readUInt16BE(offset + 5),
        components: buffer[offset + 7],
      };
    }

    offset += segmentLength;
  }

  return null;
}

function parsePng(buffer) {
  const signature = '89504e470d0a1a0a';
  if (!buffer || buffer.length < 33 || buffer.subarray(0, 8).toString('hex') !== signature) {
    return null;
  }

  let offset = 8;
  const idatChunks = [];
  let ihdr = null;

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii');
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > buffer.length) break;

    if (type === 'IHDR') {
      ihdr = {
        width: buffer.readUInt32BE(start),
        height: buffer.readUInt32BE(start + 4),
        bitDepth: buffer[start + 8],
        colorType: buffer[start + 9],
        compression: buffer[start + 10],
        filter: buffer[start + 11],
        interlace: buffer[start + 12],
      };
    } else if (type === 'IDAT') {
      idatChunks.push(buffer.subarray(start, end));
    } else if (type === 'IEND') {
      break;
    }

    offset = end + 4;
  }

  if (!ihdr || !idatChunks.length) return null;
  return {
    ...ihdr,
    idat: Buffer.concat(idatChunks),
  };
}

function paethPredictor(left, up, upLeft) {
  const p = left + up - upLeft;
  const pa = Math.abs(p - left);
  const pb = Math.abs(p - up);
  const pc = Math.abs(p - upLeft);
  if (pa <= pb && pa <= pc) return left;
  if (pb <= pc) return up;
  return upLeft;
}

function unfilterPng(idat, width, height, channels) {
  const inflated = zlib.inflateSync(idat);
  const rowLength = width * channels;
  const bytesPerPixel = Math.max(1, channels);
  const output = Buffer.alloc(rowLength * height);
  let inputOffset = 0;

  for (let row = 0; row < height; row += 1) {
    const filter = inflated[inputOffset];
    inputOffset += 1;
    const outputOffset = row * rowLength;
    const previousOffset = outputOffset - rowLength;

    for (let index = 0; index < rowLength; index += 1) {
      const raw = inflated[inputOffset + index];
      const left = index >= bytesPerPixel ? output[outputOffset + index - bytesPerPixel] : 0;
      const up = row > 0 ? output[previousOffset + index] : 0;
      const upLeft = row > 0 && index >= bytesPerPixel ? output[previousOffset + index - bytesPerPixel] : 0;
      let value = raw;

      if (filter === 1) value = raw + left;
      else if (filter === 2) value = raw + up;
      else if (filter === 3) value = raw + Math.floor((left + up) / 2);
      else if (filter === 4) value = raw + paethPredictor(left, up, upLeft);
      else if (filter !== 0) throw new Error(`Filtre PNG non pris en charge: ${filter}`);

      output[outputOffset + index] = value & 0xff;
    }

    inputOffset += rowLength;
  }

  return output;
}

function rowsWithNoPngFilter(raw, width, height, channels) {
  const rowLength = width * channels;
  const output = Buffer.alloc((rowLength + 1) * height);

  for (let row = 0; row < height; row += 1) {
    const inputOffset = row * rowLength;
    const outputOffset = row * (rowLength + 1);
    output[outputOffset] = 0;
    raw.copy(output, outputOffset + 1, inputOffset, inputOffset + rowLength);
  }

  return output;
}

function splitAlpha(raw, width, height, inputChannels, colorChannels) {
  const pixelCount = width * height;
  const color = Buffer.alloc(pixelCount * colorChannels);
  const alpha = Buffer.alloc(pixelCount);

  for (let pixel = 0; pixel < pixelCount; pixel += 1) {
    const inputOffset = pixel * inputChannels;
    const colorOffset = pixel * colorChannels;
    for (let index = 0; index < colorChannels; index += 1) {
      color[colorOffset + index] = raw[inputOffset + index];
    }
    alpha[pixel] = raw[inputOffset + inputChannels - 1];
  }

  return { color, alpha };
}

function pngDecodeParms(width, colors) {
  return `<< /Predictor 15 /Colors ${colors} /BitsPerComponent 8 /Columns ${width} >>`;
}

function pngAsset(buffer) {
  const png = parsePng(buffer);
  if (!png || png.bitDepth !== 8 || png.compression !== 0 || png.filter !== 0 || png.interlace !== 0) {
    return null;
  }

  const colorTypeMap = {
    0: { inputChannels: 1, colorChannels: 1, colorSpace: '/DeviceGray', hasAlpha: false },
    2: { inputChannels: 3, colorChannels: 3, colorSpace: '/DeviceRGB', hasAlpha: false },
    4: { inputChannels: 2, colorChannels: 1, colorSpace: '/DeviceGray', hasAlpha: true },
    6: { inputChannels: 4, colorChannels: 3, colorSpace: '/DeviceRGB', hasAlpha: true },
  };
  const info = colorTypeMap[png.colorType];
  if (!info) return null;

  const raw = unfilterPng(png.idat, png.width, png.height, info.inputChannels);
  const colorData = info.hasAlpha
    ? splitAlpha(raw, png.width, png.height, info.inputChannels, info.colorChannels)
    : { color: raw, alpha: null };
  const imageRows = rowsWithNoPngFilter(colorData.color, png.width, png.height, info.colorChannels);
  const asset = {
    width: png.width,
    height: png.height,
    bitsPerComponent: 8,
    colorSpace: info.colorSpace,
    filter: '/FlateDecode',
    decodeParms: pngDecodeParms(png.width, info.colorChannels),
    data: zlib.deflateSync(imageRows),
  };

  if (colorData.alpha) {
    const alphaRows = rowsWithNoPngFilter(colorData.alpha, png.width, png.height, 1);
    asset.smask = {
      width: png.width,
      height: png.height,
      bitsPerComponent: 8,
      colorSpace: '/DeviceGray',
      filter: '/FlateDecode',
      decodeParms: pngDecodeParms(png.width, 1),
      data: zlib.deflateSync(alphaRows),
    };
  }

  return asset;
}

function imageAsset(source) {
  const decoded = imageSourceBuffer(source);
  if (!decoded || !decoded.buffer?.length) return null;

  try {
    if (decoded.mimeType.includes('jpeg') || decoded.mimeType.includes('jpg') || decoded.buffer.subarray(0, 2).toString('hex') === 'ffd8') {
      const info = jpegInfo(decoded.buffer);
      if (!info) return null;
      return {
        width: info.width,
        height: info.height,
        bitsPerComponent: info.bitsPerComponent || 8,
        colorSpace: info.components === 1 ? '/DeviceGray' : '/DeviceRGB',
        filter: '/DCTDecode',
        data: decoded.buffer,
      };
    }

    if (decoded.mimeType.includes('png') || decoded.buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
      return pngAsset(decoded.buffer);
    }
  } catch (error) {
    return null;
  }

  return null;
}

function addPdfImage(page, source) {
  if (!page || Array.isArray(page) || !Array.isArray(page.images)) return null;
  const asset = imageAsset(source);
  if (!asset) return null;

  const image = {
    name: `Im${page.images.length + 1}`,
    asset,
  };
  page.images.push(image);
  return image;
}

function drawImage(commands, imageName, x, y, width, height) {
  commands.push(`q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${x.toFixed(2)} ${(y - height).toFixed(2)} cm /${imageName} Do Q`);
}

function drawImageInBox(page, source, x, y, width, height) {
  const image = addPdfImage(page, source);
  if (!image) return false;

  const imageRatio = image.asset.width / image.asset.height;
  const boxRatio = width / height;
  const drawnWidth = imageRatio > boxRatio ? width : height * imageRatio;
  const drawnHeight = imageRatio > boxRatio ? width / imageRatio : height;
  const drawX = x + ((width - drawnWidth) / 2);
  const drawY = y - ((height - drawnHeight) / 2);
  drawImage(page.commands, image.name, drawX, drawY, drawnWidth, drawnHeight);
  return true;
}

function drawPageBackground(commands, width = PAGE_WIDTH, height = PAGE_HEIGHT) {
  commands.push(`q 1 1 1 rg 0 0 ${width.toFixed(2)} ${height.toFixed(2)} re f Q`);
}

function mapMeasure(row) {
  const rawDate = pick(row, ['date', 'date_mesure', 'created_at'], '');
  const marchandises = pick(row, ['marchandises', 'marchandise', 'produit', 'materiau'], '-');
  const marchandiseLabel = Array.isArray(marchandises)
    ? marchandises.filter(Boolean).join(', ')
    : String(marchandises || '-');

  return {
    id: pick(row, ['id', '_id'], ''),
    date: formatDate(rawDate),
    dateIso: rawDate instanceof Date ? rawDate.toISOString().slice(0, 10) : String(rawDate || '').slice(0, 10),
    auteur: pick(row, ['auteur', 'author', 'utilisateur', 'user_name'], '-'),
    client: pick(row, ['client', 'client_name', 'nom_client'], '-'),
    affreteur: pick(row, ['affreteur', 'affreteur_name', 'nom_affreteur'], '-'),
    bateau: pick(row, ['bateau', 'boat', 'boat_name', 'nom_bateau'], '-'),
    portDepart: pick(row, ['portDepart', 'port_depart', 'depart'], '-'),
    portArrivee: pick(row, ['portArrivee', 'port_arrivee', 'arrivee'], '-'),
    portFacture: pick(row, ['portFacture', 'port_facture'], '-'),
    marchandises: marchandiseLabel,
    tonnage: pick(row, ['tonnage', 'tonnage_resultant', 'poidsMarchandises', 'poids_annonce', 'poids_total', 'quantite'], ''),
    preserveWeightDecimals: pick(row, ['preserveWeightDecimals', 'poidsDecimales', 'poids_decimales'], ''),
    tracage: pick(row, ['tracage', 'numeroTracage', 'numero_tracage', 'remarque'], '-'),
    prix: pick(row, ['prix', 'tarif', 'montant'], ''),
  };
}

function formatRoute(portDepart, portArrivee) {
  const depart = normalizePdfText(portDepart);
  const arrivee = normalizePdfText(portArrivee);
  const hasDepart = depart && depart !== '-';
  const hasArrivee = arrivee && arrivee !== '-';

  if (hasDepart && hasArrivee) return `${depart} -> ${arrivee}`;
  if (hasDepart) return depart;
  if (hasArrivee) return arrivee;
  return '-';
}

function formatListWeight(value) {
  if (value === undefined || value === null || String(value).trim() === '') return '-';
  return `${formatSlipWeight(value, 3)} T`;
}

function formatMoney(value) {
  if (value === undefined || value === null || String(value).trim() === '') return '-';
  if (String(value).includes('€')) return String(value);
  return `${number(value).toFixed(2)} €`;
}

function formatListBonNumber(row) {
  const datePart = String(row.dateIso || row.date || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
  return `${datePart}${String(row.id || '').padStart(4, '0')}`;
}

function billedPortForPdf(row) {
  const facture = normalizePdfText(row.portFacture).toLowerCase();
  const port = facture === 'depart' || facture === 'départ'
    ? row.portDepart
    : row.portArrivee;
  const normalized = normalizePdfText(port);
  return normalized && normalized !== '-' ? normalized : '-';
}

function groupMeasuresByPort(rows) {
  const groups = [];
  const byPort = new Map();

  rows.forEach((row) => {
    const port = billedPortForPdf(row);
    if (!byPort.has(port)) {
      const group = { port, rows: [] };
      byPort.set(port, group);
      groups.push(group);
    }

    byPort.get(port).rows.push(row);
  });

  return groups;
}

function includeListPrices(options = {}) {
  return options.includePrices !== false;
}

function listColumns(options = {}) {
  return includeListPrices(options) ? LIST_COLUMNS : LIST_COLUMNS_WITHOUT_PRICES;
}

function listColumnLayout(options = {}) {
  let x = LIST_MARGIN_X;
  return listColumns(options).map((column) => {
    const layout = { ...column, x };
    x += column.width;
    return layout;
  });
}

function measureCountLabel(count) {
  return `${count} mesure${count > 1 ? 's' : ''}`;
}

function portCountLabel(count) {
  return `${count} port${count > 1 ? 's' : ''}`;
}

function listSectionHeight(rowCount) {
  return LIST_SECTION_HEADER_HEIGHT + LIST_SECTION_TABLE_GAP + LIST_TABLE_HEADER_HEIGHT + (rowCount * LIST_ROW_HEIGHT);
}

function drawListVerticalBorders(commands, topY, height, options = {}) {
  let x = LIST_MARGIN_X;
  drawLine(commands, x, topY, x, topY - height, LIST_BORDER);

  listColumns(options).forEach((column) => {
    x += column.width;
    drawLine(commands, x, topY, x, topY - height, LIST_BORDER);
  });
}

function createListPage(includeLogo = false) {
  const page = createPdfPage();
  drawPageBackground(page.commands, LIST_PAGE_WIDTH, LIST_PAGE_HEIGHT);
  if (includeLogo) {
    drawImageInBox(
      page,
      { filePath: BBS_LOGO_PATH },
      (LIST_PAGE_WIDTH - LIST_LOGO_WIDTH) / 2,
      LIST_PAGE_HEIGHT - 28,
      LIST_LOGO_WIDTH,
      LIST_LOGO_HEIGHT,
    );
  }
  return page;
}

function drawListFooter(commands, pageNumber, pageCount) {
  drawCenteredText(commands, 0, 16, LIST_PAGE_WIDTH, `Page ${pageNumber} / ${pageCount}`, {
    size: 8,
    color: '0.62 0.62 0.62',
  });
}

function drawListSectionHeader(commands, port, count, topY) {
  drawBox(commands, LIST_MARGIN_X, topY, LIST_PAGE_WIDTH - (LIST_MARGIN_X * 2), LIST_SECTION_HEADER_HEIGHT, LIST_SECTION_BLUE);
  const baselineY = centeredTextBaseline(topY, LIST_SECTION_HEADER_HEIGHT, 1, 15, 15);

  drawText(commands, LIST_MARGIN_X + 14, baselineY, `Port : ${port}`, {
    size: 15,
    bold: true,
    color: '1 1 1',
  });
  drawText(commands, LIST_PAGE_WIDTH - LIST_MARGIN_X - 114, baselineY, measureCountLabel(count), {
    size: 11,
    color: '1 1 1',
  });
}

function drawListTableHeader(commands, topY, options = {}) {
  const tableWidth = LIST_PAGE_WIDTH - (LIST_MARGIN_X * 2);
  const baselineY = centeredTextBaseline(topY, LIST_TABLE_HEADER_HEIGHT, 1, 9, LIST_ROW_HEIGHT);
  drawBox(commands, LIST_MARGIN_X, topY, tableWidth, LIST_TABLE_HEADER_HEIGHT, LIST_TABLE_DARK);
  drawLine(commands, LIST_MARGIN_X, topY, LIST_MARGIN_X + tableWidth, topY, LIST_TABLE_DARK);
  drawLine(commands, LIST_MARGIN_X, topY - LIST_TABLE_HEADER_HEIGHT, LIST_MARGIN_X + tableWidth, topY - LIST_TABLE_HEADER_HEIGHT, LIST_BORDER);

  listColumnLayout(options).forEach((column) => {
    drawText(commands, column.x + 6, baselineY, column.label, {
      size: 9,
      bold: true,
      color: '1 1 1',
    });
  });
}

function listRowValues(row) {
  return {
    date: formatDate(row.date),
    bon: formatListBonNumber(row),
    tracage: normalizePdfText(row.tracage) || '-',
    client: row.client || '-',
    bateau: row.bateau || '-',
    port: billedPortForPdf(row),
    tonnage: formatListWeight(row.tonnage, row.preserveWeightDecimals),
    marchandises: row.marchandises || '-',
    prix: formatMoney(row.prix),
  };
}

function drawListRow(commands, row, topY, index, options = {}) {
  const tableWidth = LIST_PAGE_WIDTH - (LIST_MARGIN_X * 2);
  const values = listRowValues(row);
  const fill = index % 2 === 0 ? LIST_EVEN_ROW : LIST_ODD_ROW;
  const baselineY = centeredTextBaseline(topY, LIST_ROW_HEIGHT, 1, LIST_TABLE_FONT_SIZE, LIST_ROW_HEIGHT);

  drawBox(commands, LIST_MARGIN_X, topY, tableWidth, LIST_ROW_HEIGHT, fill);
  drawLine(commands, LIST_MARGIN_X, topY, LIST_MARGIN_X + tableWidth, topY, LIST_BORDER);
  drawLine(commands, LIST_MARGIN_X, topY - LIST_ROW_HEIGHT, LIST_MARGIN_X + tableWidth, topY - LIST_ROW_HEIGHT, LIST_BORDER);
  drawListVerticalBorders(commands, topY, LIST_ROW_HEIGHT, options);

  listColumnLayout(options).forEach((column) => {
    const text = wrapTextToWidth(values[column.key], Math.max(1, column.width - 12), {
      maxLines: 1,
      size: LIST_TABLE_FONT_SIZE,
    })[0] || '-';
    drawText(commands, column.x + 6, baselineY, text, {
      size: LIST_TABLE_FONT_SIZE,
      color: '0.10 0.16 0.23',
    });
  });
}

function drawListSection(commands, group, rows, topY, rowOffset = 0, options = {}) {
  drawListSectionHeader(commands, group.port, group.rows.length, topY);
  let y = topY - LIST_SECTION_HEADER_HEIGHT - LIST_SECTION_TABLE_GAP;
  drawListTableHeader(commands, y, options);
  y -= LIST_TABLE_HEADER_HEIGHT;

  rows.forEach((row, index) => {
    drawListRow(commands, row, y, rowOffset + index, options);
    y -= LIST_ROW_HEIGHT;
  });

  return y;
}

function listSummaryColumnLayout(options = {}) {
  const columns = includeListPrices(options) ? LIST_SUMMARY_COLUMNS : LIST_SUMMARY_COLUMNS_WITHOUT_PRICES;
  const totalWidth = LIST_PAGE_WIDTH - (LIST_MARGIN_X * 2);
  const fixedWidth = columns.reduce((sum, column) => sum + column.width, 0);
  let x = LIST_MARGIN_X;

  return columns.map((column) => {
    const width = column.width || Math.max(0, totalWidth - fixedWidth);
    const layout = { ...column, x, width };
    x += width;
    return layout;
  });
}

function listSummaryHeight(groups) {
  return LIST_SUMMARY_HEADER_HEIGHT
    + (groups.length * LIST_SUMMARY_ROW_HEIGHT)
    + LIST_SUMMARY_TOTAL_HEIGHT;
}

function sumListPrices(rows) {
  return rows.reduce((sum, row) => sum + number(row.prix), 0);
}

function drawSummaryVerticalBorders(commands, topY, height, options = {}) {
  let x = LIST_MARGIN_X;
  drawLine(commands, x, topY, x, topY - height, LIST_BORDER);

  listSummaryColumnLayout(options).forEach((column) => {
    x += column.width;
    drawLine(commands, x, topY, x, topY - height, LIST_BORDER);
  });
}

function drawSummaryCells(commands, values, topY, height, options = {}, pdfOptions = {}) {
  const tableWidth = LIST_PAGE_WIDTH - (LIST_MARGIN_X * 2);
  const fill = options.fill || LIST_ODD_ROW;
  const fontSize = options.size || 14;
  const baselineY = centeredTextBaseline(topY, height, 1, fontSize, height);

  drawBox(commands, LIST_MARGIN_X, topY, tableWidth, height, fill);
  drawLine(commands, LIST_MARGIN_X, topY, LIST_MARGIN_X + tableWidth, topY, options.border || LIST_BORDER);
  drawLine(commands, LIST_MARGIN_X, topY - height, LIST_MARGIN_X + tableWidth, topY - height, options.border || LIST_BORDER);
  if (options.borders !== false) drawSummaryVerticalBorders(commands, topY, height, pdfOptions);

  listSummaryColumnLayout(pdfOptions).forEach((column) => {
    const text = values[column.key] || '-';
    const align = options.align || column.align;
    const x = column.x + (align === 'left' ? 14 : 0);
    const width = column.width - (align === 'left' ? 28 : 0);

    drawCellText(commands, x, baselineY, width, text, {
      size: fontSize,
      bold: options.bold,
      align,
      color: options.color || '0.10 0.10 0.10',
    });
  });
}

function drawListSummary(commands, groups, topY, options = {}) {
  const showPrices = includeListPrices(options);
  drawSummaryCells(commands, showPrices
    ? { port: 'Port', prix: 'Prix', mesures: 'Mesures' }
    : { port: 'Port', mesures: 'Mesures' }, topY, LIST_SUMMARY_HEADER_HEIGHT, {
    fill: '0.98 0.98 0.99',
    size: 18,
    bold: true,
    align: 'center',
  }, options);

  let y = topY - LIST_SUMMARY_HEADER_HEIGHT;
  groups.forEach((group, index) => {
    const values = showPrices
      ? {
        port: group.port,
        prix: formatMoney(sumListPrices(group.rows)),
        mesures: measureCountLabel(group.rows.length),
      }
      : {
        port: group.port,
        mesures: measureCountLabel(group.rows.length),
      };
    drawSummaryCells(commands, values, y, LIST_SUMMARY_ROW_HEIGHT, {
      fill: index % 2 === 0 ? LIST_ODD_ROW : '0.97 0.98 0.98',
      size: 14,
    }, options);
    y -= LIST_SUMMARY_ROW_HEIGHT;
  });

  const totalPrice = groups.reduce((sum, group) => sum + sumListPrices(group.rows), 0);
  const totalMeasures = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const totalValues = showPrices
    ? {
      port: `TOTAL (${portCountLabel(groups.length)})`,
      prix: formatMoney(totalPrice),
      mesures: measureCountLabel(totalMeasures),
    }
    : {
      port: `TOTAL (${portCountLabel(groups.length)})`,
      mesures: measureCountLabel(totalMeasures),
    };
  drawSummaryCells(commands, totalValues, y, LIST_SUMMARY_TOTAL_HEIGHT, {
    fill: LIST_TABLE_DARK,
    border: LIST_TABLE_DARK,
    borders: false,
    size: 16,
    bold: true,
    align: 'center',
    color: '1 1 1',
  }, options);

  return y - LIST_SUMMARY_TOTAL_HEIGHT;
}

function makeListPages(rows, options = {}) {
  const groups = groupMeasuresByPort(rows);
  const pages = [];
  let page = createListPage(true);
  let y = LIST_FIRST_SECTION_TOP_Y;
  let currentPageTopY = LIST_FIRST_SECTION_TOP_Y;

  function startPage() {
    page = createListPage(false);
    y = LIST_CONTINUATION_TOP_Y;
    currentPageTopY = LIST_CONTINUATION_TOP_Y;
  }

  function finishPage() {
    pages.push(page);
  }

  if (!groups.length) {
    drawCenteredText(page.commands, 0, 300, LIST_PAGE_WIDTH, 'Aucune mesure a exporter.', { size: 12 });
    finishPage();
  } else {
    groups.forEach((group) => {
      let rowIndex = 0;

      while (rowIndex < group.rows.length) {
        const staticHeight = listSectionHeight(0);
        const availableRows = Math.floor((y - LIST_BOTTOM_Y - staticHeight) / LIST_ROW_HEIGHT);

        if (availableRows <= 0) {
          finishPage();
          startPage();
          continue;
        }

        const remainingRows = group.rows.length - rowIndex;
        const rowsOnPage = Math.min(remainingRows, availableRows);
        const sectionHeight = listSectionHeight(rowsOnPage);

        if (y !== currentPageTopY && y - sectionHeight < LIST_BOTTOM_Y) {
          finishPage();
          startPage();
          continue;
        }

        y = drawListSection(page.commands, group, group.rows.slice(rowIndex, rowIndex + rowsOnPage), y, rowIndex, options);
        y -= LIST_SECTION_GAP;
        rowIndex += rowsOnPage;
      }
    });

    const summaryHeight = listSummaryHeight(groups);
    if (y - summaryHeight < LIST_BOTTOM_Y) {
      finishPage();
      startPage();
    }
    drawListSummary(page.commands, groups, y, options);

    finishPage();
  }

  pages.forEach((listPage, index) => {
    drawListFooter(listPage.commands, index + 1, pages.length);
  });

  return pages;
}

function drawPageHeader(commands, pageNumber, pageCount, options) {
  drawText(commands, MARGIN_X, TOP_Y, options.title || 'Liste des mesures', { size: 18, bold: true });
  drawText(commands, MARGIN_X, TOP_Y - 20, options.subtitle || '', { size: 9 });
  drawText(commands, PAGE_WIDTH - 112, TOP_Y - 20, `Page ${pageNumber}/${pageCount}`, { size: 8 });
  drawLine(commands, MARGIN_X, TOP_Y - 34, PAGE_WIDTH - MARGIN_X, TOP_Y - 34, '0.12 0.16 0.23');
}

function drawTableHeader(commands, y) {
  const headerTop = y + 9;
  const baselineY = centeredTextBaseline(headerTop, TABLE_HEADER_HEIGHT, 1, TABLE_HEADER_FONT_SIZE, TABLE_CELL_LINE_HEIGHT);

  drawBox(commands, MARGIN_X, headerTop, TABLE_WIDTH, TABLE_HEADER_HEIGHT, '0.91 0.93 0.96');

  TABLE_COLUMNS.forEach((column) => {
    drawCellText(commands, column.x, baselineY, column.width, column.label, {
      size: TABLE_HEADER_FONT_SIZE,
      bold: true,
      align: column.align,
    });
  });
}

function drawMeasureRow(commands, row, y) {
  const rowTop = y + 5;
  const values = {
    ...row,
    trajet: formatRoute(row.portDepart, row.portArrivee),
    tonnage: formatWeight(row.tonnage),
  };
  const cells = TABLE_COLUMNS.map((column) => ({
    ...column,
    lines: wrapTextToWidth(values[column.key], Math.max(1, column.width - TABLE_CELL_RIGHT_GAP), {
      maxLines: column.maxLines,
      size: TABLE_CELL_FONT_SIZE,
    }),
  }));
  const rowHeight = Math.max(
    24,
    11 + Math.max(...cells.map((cell) => cell.lines.length)) * TABLE_CELL_LINE_HEIGHT,
  );
  const rowBottom = rowTop - rowHeight;

  drawLine(commands, MARGIN_X, rowTop, PAGE_WIDTH - MARGIN_X, rowTop, '0.90 0.91 0.93');
  drawLine(commands, MARGIN_X, rowBottom, PAGE_WIDTH - MARGIN_X, rowBottom, '0.90 0.91 0.93');

  cells.forEach((cell) => {
    const firstBaselineY = centeredTextBaseline(
      rowTop,
      rowHeight,
      cell.lines.length,
      TABLE_CELL_FONT_SIZE,
      TABLE_CELL_LINE_HEIGHT,
    );

    cell.lines.forEach((line, index) => {
      drawCellText(commands, cell.x, firstBaselineY - (index * TABLE_CELL_LINE_HEIGHT), cell.width, line, {
        size: TABLE_CELL_FONT_SIZE,
        align: cell.align,
      });
    });
  });

  return rowHeight;
}

function makePages(rows, options) {
  const pageCountPlaceholder = 1;
  const pages = [];
  let commands = [];
  let pageNumber = 1;
  let y = TOP_Y - 62;

  function startPage() {
    commands = [];
    drawPageBackground(commands);
    drawPageHeader(commands, pageNumber, pageCountPlaceholder, options);
    drawTableHeader(commands, y);
    y -= 28;
  }

  function finishPage() {
    pages.push(commands.join('\n'));
    pageNumber += 1;
    y = TOP_Y - 62;
  }

  startPage();

  if (!rows.length) {
    drawText(commands, MARGIN_X, y, 'Aucune mesure a exporter.', { size: 10 });
    finishPage();
  } else {
    for (const row of rows) {
      const estimatedHeight = 42;
      if (y - estimatedHeight < BOTTOM_Y) {
        finishPage();
        startPage();
      }

      const consumedHeight = drawMeasureRow(commands, row, y);
      y -= consumedHeight;
    }
    finishPage();
  }

  return pages.map((content, index) => content.replace(/Page \d+\/1/g, `Page ${index + 1}/${pages.length}`));
}

function normalizePdfPage(page) {
  if (typeof page === 'string') {
    return { content: page, images: [] };
  }

  if (Array.isArray(page)) {
    return { content: page.join('\n'), images: [] };
  }

  return {
    content: page?.content ?? (Array.isArray(page?.commands) ? page.commands.join('\n') : ''),
    images: Array.isArray(page?.images) ? page.images.filter((image) => image?.asset) : [],
  };
}

function streamObject(entries, data) {
  const streamData = Buffer.from(data);
  return Buffer.concat([
    Buffer.from(`<< ${entries.join(' ')} /Length ${streamData.length} >>\nstream\n`),
    streamData,
    Buffer.from('\nendstream'),
  ]);
}

function imageObject(asset, smaskRef = null) {
  const entries = [
    '/Type /XObject',
    '/Subtype /Image',
    `/Width ${asset.width}`,
    `/Height ${asset.height}`,
    `/ColorSpace ${asset.colorSpace}`,
    `/BitsPerComponent ${asset.bitsPerComponent || 8}`,
    `/Filter ${asset.filter}`,
  ];

  if (asset.decodeParms) entries.push(`/DecodeParms ${asset.decodeParms}`);
  if (smaskRef) entries.push(`/SMask ${smaskRef}`);

  return streamObject(entries, asset.data);
}

function serializePdf(objects, maxObjectId) {
  const offsets = [0];
  const chunks = [Buffer.from('%PDF-1.4\n')];
  let byteLength = chunks[0].length;

  for (let id = 1; id <= maxObjectId; id += 1) {
    offsets[id] = byteLength;
    const objectContent = objects.get(id) || '';
    const header = Buffer.from(`${id} 0 obj\n`);
    const body = Buffer.isBuffer(objectContent) ? objectContent : Buffer.from(String(objectContent));
    const footer = Buffer.from('\nendobj\n');
    chunks.push(header, body, footer);
    byteLength += header.length + body.length + footer.length;
  }

  const xrefOffset = byteLength;
  let trailer = `xref\n0 ${maxObjectId + 1}\n`;
  trailer += '0000000000 65535 f \n';

  for (let id = 1; id <= maxObjectId; id += 1) {
    trailer += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }

  trailer += `trailer\n<< /Size ${maxObjectId + 1} /Root 1 0 R >>\n`;
  trailer += `startxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer));

  return Buffer.concat(chunks);
}

function buildPdf(contents, options = {}) {
  const pages = contents.map(normalizePdfPage);
  const pageWidth = options.pageWidth || PAGE_WIDTH;
  const pageHeight = options.pageHeight || PAGE_HEIGHT;
  const objects = new Map();
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R >>');
  objects.set(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.set(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

  let nextId = 5;
  const pageRefs = [];

  pages.forEach((page) => {
    const pageId = nextId;
    const streamId = nextId + 1;
    nextId += 2;
    pageRefs.push(`${pageId} 0 R`);

    const xObjects = [];
    page.images.forEach((image) => {
      let smaskRef = null;
      if (image.asset.smask) {
        const smaskId = nextId;
        nextId += 1;
        objects.set(smaskId, imageObject(image.asset.smask));
        smaskRef = `${smaskId} 0 R`;
      }

      const imageId = nextId;
      nextId += 1;
      objects.set(imageId, imageObject(image.asset, smaskRef));
      xObjects.push(`/${image.name} ${imageId} 0 R`);
    });

    const xObjectResources = xObjects.length ? ` /XObject << ${xObjects.join(' ')} >>` : '';
    objects.set(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjectResources} >> /Contents ${streamId} 0 R >>`,
    );
    objects.set(streamId, streamObject([], Buffer.from(page.content)));
  });

  objects.set(2, `<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>`);

  const maxObjectId = nextId - 1;
  return serializePdf(objects, maxObjectId);
}

function createMeasuresPdf(measures, options = {}) {
  const rows = measures.map(mapMeasure);
  const pages = makeListPages(rows, options);
  return buildPdf(pages, {
    pageWidth: LIST_PAGE_WIDTH,
    pageHeight: LIST_PAGE_HEIGHT,
  });
}

function formatDateLong(value) {
  return formatDate(value);
}

function formatNumberValue(value, decimals = 1, fallback = '-') {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return parsed.toFixed(decimals);
}

function firstFilledValue(...values) {
  return values.find((value) => value !== undefined && value !== null && value !== '') ?? null;
}

function firstNonZeroValue(...values) {
  return values.find((value) => {
    if (value === undefined || value === null || value === '') return false;
    return Math.abs(number(value)) > 0.000001;
  }) ?? null;
}

function formatSlipWeight(value, decimals = 3) {
  if (value === undefined || value === null || value === '') return '-';
  return formatDecimalWithoutRounding(value, decimals);
}

function slipWeightDecimals(measure, decimalsWhenPreserved = 3) {
  return decimalsWhenPreserved;
}

function boolLabel(value) {
  return value === true || value === 1 || value === '1' || value === 'on' ? 'Oui' : 'Non';
}

function truthyValue(value) {
  if (value === true || value === 1) return true;
  return ['true', 'on', '1', 'yes', 'oui'].includes(String(value ?? '').trim().toLowerCase());
}

function slipBonNumber(measure) {
  const rawDate = String(measure.date || '').slice(0, 10);
  const datePart = rawDate || new Date().toISOString().slice(0, 10);
  return `${datePart}${String(measure.id || '').padStart(5, '0')}`;
}

function getEnfoncement(measure, type, cote, position) {
  return measure.enfoncements?.[`${type}_${cote}_${position}`] ?? null;
}

function draftPositionsForMeasure(measure) {
  const hasEightScaleValues = ['charge', 'vide'].some((type) => (
    ['babord', 'tribord'].some((cote) => (
      getEnfoncement(measure, type, cote, 'milieu_1') !== null
      || getEnfoncement(measure, type, cote, 'milieu_2') !== null
    ))
  ));

  return truthyValue(measure.isBateauAEchelle) || hasEightScaleValues
    ? EIGHT_SCALE_DRAFT_POSITIONS
    : STANDARD_DRAFT_POSITIONS;
}

function averageDraft(measure, type, cote) {
  const values = draftPositionsForMeasure(measure)
    .map(([position]) => getEnfoncement(measure, type, cote, position))
    .filter((value) => value !== null && value !== undefined && value !== '');

  if (!values.length) return null;
  return values.reduce((sum, value) => sum + number(value), 0) / values.length;
}

function averageAllDrafts(measure, type) {
  const values = draftPositionsForMeasure(measure)
    .flatMap(([position]) => (
      ['babord', 'tribord'].map((cote) => getEnfoncement(measure, type, cote, position))
    ))
    .filter((value) => value !== null && value !== undefined && value !== '');

  if (!values.length) return null;
  return values.reduce((sum, value) => sum + number(value), 0) / values.length;
}

function slipAverageDraft(measure, type) {
  if (type === 'charge') {
    return measure.moyenneChargeCalculee ?? measure.moyenneChargeManuelle ?? averageAllDrafts(measure, type);
  }

  return measure.moyenneVideCalculee ?? measure.moyenneVideManuelle ?? averageAllDrafts(measure, type);
}

function visibleDraftPositionsForComparison(measure) {
  const positions = draftPositionsForMeasure(measure);
  const positionsWithValues = positions.filter(([position]) => (
    ['charge', 'vide'].some((type) => (
      ['babord', 'tribord'].some((cote) => {
        const value = getEnfoncement(measure, type, cote, position);
        return value !== null && value !== undefined && value !== '';
      })
    ))
  ));

  return positionsWithValues.length ? positionsWithValues : positions;
}

function nullableNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const raw = String(value).replace(/\s/g, '').replace(',', '.');
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeDraftInCentimeters(value) {
  const draft = nullableNumber(value);
  if (draft === null) return null;
  return draft <= 20 ? draft * 100 : draft;
}

function filledDraftInCentimeters(value) {
  const draft = normalizeDraftInCentimeters(value);
  return draft !== null && Math.abs(draft) > 0.000001 ? draft : null;
}

function slipDraftReference(measure) {
  const maxDraft = normalizeDraftInCentimeters(measure.bateauEnfoncementMaxi);
  return filledDraftInCentimeters(measure.bateauHauteurPlatBord) ?? maxDraft;
}

function slipDraftFromAverage(measure, average) {
  const referenceDraft = slipDraftReference(measure);
  const averageDraftValue = nullableNumber(average);
  if (referenceDraft === null || averageDraftValue === null) return null;
  return Math.round((referenceDraft - averageDraftValue) * 100) / 100;
}

function savedDraftCandidates(measure, type) {
  if (type === 'charge') {
    return [measure.enfoncementCharge];
  }

  return [
    measure.enfoncementVideManuel,
    measure.enfoncementVide,
    measure.enfoncementVideCalcule,
  ];
}

function slipDraftValue(measure, type, average) {
  const candidates = savedDraftCandidates(measure, type);
  return firstNonZeroValue(...candidates)
    ?? slipDraftFromAverage(measure, average)
    ?? firstFilledValue(...candidates);
}

function drawSlipCell(commands, x, y, width, height, text, options = {}) {
  if (options.fill) {
    drawBox(commands, x, y, width, height, options.fill);
  }
  drawStrokeBox(commands, x, y, width, height, options.stroke || SLIP_CELL_STROKE, options.lineWidth || SLIP_CELL_LINE_WIDTH);

  const size = options.size || 8;
  const shouldWrap = options.wrap || options.maxCharacters || options.maxLines;
  const maxCharacters = options.maxCharacters || Math.max(4, Math.floor((width - 12) / (size * 0.52)));
  const maxLines = options.maxLines || Math.max(1, Math.floor((height - 5) / (size + 1)));
  const lines = shouldWrap ? wrapText(text, maxCharacters, maxLines) : [text || '-'];
  const lineHeight = options.lineHeight || size + 2;
  const blockHeight = (lines.length - 1) * lineHeight;
  const firstLineY = y - (height / 2) + (blockHeight / 2) - (size / 3);

  lines.forEach((line, index) => {
    const textY = firstLineY - (index * lineHeight);
    if (options.align === 'center') {
      drawCenteredText(commands, x + 4, textY, width - 8, line, options);
    } else if (options.align === 'right') {
      drawRightText(commands, x + 5, textY, width - 10, line, options);
    } else {
      drawText(commands, x + 6, textY, line, options);
    }
  });
}

function drawSlipRow(commands, x, y, widths, height, cells, options = {}) {
  let currentX = x;
  const { cellOptions, ...rowOptions } = options;
  widths.forEach((width, index) => {
    const mergedOptions = Array.isArray(cellOptions)
      ? { ...rowOptions, ...(cellOptions[index] || {}) }
      : rowOptions;
    drawSlipCell(commands, currentX, y, width, height, cells[index] ?? '', mergedOptions);
    currentX += width;
  });
}

function drawDraftValuesRow(commands, x, y, widths, cells) {
  let currentX = x;
  const boldLabel = isBoldDraftLabel(cells[0]);
  widths.forEach((width, index) => {
    drawSlipCell(commands, currentX, y, width, 18, cells[index] ?? '', {
      align: 'center',
      size: 8,
      bold: index === 0 && boldLabel,
    });
    currentX += width;
  });
}

function isBoldDraftLabel(label) {
  const value = String(label || '');
  return ['Avant', 'Arrière'].includes(value) || value.startsWith('Milieu');
}

function drawDraftSummaryRow(commands, x, y, labelWidth, groupWidth, label, videValue, chargeValue, options = {}) {
  drawSlipCell(commands, x, y, labelWidth, 18, label, { align: 'center', size: 8, bold: true });
  drawSlipCell(commands, x + labelWidth, y, groupWidth, 18, videValue, { align: 'center', size: 8, bold: Boolean(options.boldValues) });
  drawSlipCell(commands, x + labelWidth + groupWidth, y, groupWidth, 18, chargeValue, { align: 'center', size: 8, bold: Boolean(options.boldValues) });
}

function drawDraftComparisonTable(commands, measure, x, y, width, headerFill, values) {
  const labelWidth = 215;
  const columnWidth = (width - labelWidth) / 4;
  const groupWidth = columnWidth * 2;
  const rowWidths = [labelWidth, columnWidth, columnWidth, columnWidth, columnWidth];

  drawSlipCell(commands, x, y, labelWidth, 36, 'Contrôle et mesures', { align: 'center', size: 8, bold: true, fill: headerFill });
  drawSlipCell(commands, x + labelWidth, y, groupWidth, 18, 'à vide', { align: 'center', size: 8, bold: true, fill: headerFill });
  drawSlipCell(commands, x + labelWidth + groupWidth, y, groupWidth, 18, 'à charge', { align: 'center', size: 8, bold: true, fill: headerFill });

  let rowY = y - 18;
  drawSlipRow(commands, x + labelWidth, rowY, [columnWidth, columnWidth, columnWidth, columnWidth], 18, [
    'Bâbord',
    'tribord',
    'Bâbord',
    'tribord',
  ], { align: 'center', size: 8, bold: true, fill: headerFill });

  rowY -= 18;
  visibleDraftPositionsForComparison(measure).forEach(([position, label]) => {
    drawDraftValuesRow(commands, x, rowY, rowWidths, [
      label,
      formatNumberValue(getEnfoncement(measure, 'vide', 'babord', position), 1),
      formatNumberValue(getEnfoncement(measure, 'vide', 'tribord', position), 1),
      formatNumberValue(getEnfoncement(measure, 'charge', 'babord', position), 1),
      formatNumberValue(getEnfoncement(measure, 'charge', 'tribord', position), 1),
    ]);
    rowY -= 18;
  });

  drawDraftSummaryRow(
    commands,
    x,
    rowY,
    labelWidth,
    groupWidth,
    'moyenne',
    formatNumberValue(values.averageVide, 1),
    formatNumberValue(values.averageCharge, 1),
  );
  rowY -= 18;
  drawDraftSummaryRow(
    commands,
    x,
    rowY,
    labelWidth,
    groupWidth,
    'enfoncement',
    formatNumberValue(values.videDraft, 1),
    formatNumberValue(values.chargeDraft, 1),
    { boldValues: true },
  );

  return rowY;
}

function drawLabelValue(commands, label, value, x, y) {
  drawRightText(commands, x, y, 64, `${label} :`, { size: 9, bold: true });
  drawText(commands, x + 76, y, value || '-', { size: 9 });
}

function drawSlipHeaderInfo(commands, label, value, x, y, width, height) {
  drawCenteredText(commands, x, y - 10, width, label, { size: 8 });

  const lines = wrapText(value || '-', Math.max(8, Math.floor((width - 12) / 4.2)), 2);
  lines.forEach((line, index) => {
    drawCenteredText(commands, x + 4, y - 24 - (index * 9.2), width - 8, line, { size: 9.2, bold: true });
  });
}

function drawMeasureSlip(page, measure, options = {}) {
  const commands = page.commands || page;
  const x = 30;
  const width = PAGE_WIDTH - (x * 2);
  const headerFill = '0.96 0.97 0.98';
  const weightDecimals = slipWeightDecimals(measure, 3);
  drawPageBackground(commands);

  drawImageInBox(page, { filePath: BBS_LOGO_PATH }, (PAGE_WIDTH - SLIP_LOGO_WIDTH) / 2, 836, SLIP_LOGO_WIDTH, SLIP_LOGO_HEIGHT);
  if (measure.clientLogoData) {
    drawImageInBox(page, measure.clientLogoData, PAGE_WIDTH - x - 96, 828, 96, 58);
  }

  drawCenteredText(commands, x, 724, width, "BON DE RELEVE D'ECHELLE", { size: 16, bold: true });
  const infoWidth = width / 3;
  const headerInfoY = 704;
  drawSlipHeaderInfo(commands, 'Client :', measure.client, x, headerInfoY, infoWidth, 36);
  drawSlipHeaderInfo(commands, 'Date :', formatDateLong(measure.date), x + infoWidth, headerInfoY, infoWidth, 36);
  drawSlipHeaderInfo(commands, 'Numéro bon :', slipBonNumber(measure), x + (infoWidth * 2), headerInfoY, width - (infoWidth * 2), 36);

  let y = 638;
  drawSlipCell(commands, x, y, width, 18, 'Identification du navire', { align: 'center', size: 9, bold: true, fill: headerFill });
  y -= 18;
  drawSlipCell(commands, x, y, 215, 24, 'Devise', { align: 'center', size: 8.5, bold: true });
  drawSlipCell(commands, x + 215, y, width - 215, 24, `${measure.bateau || '-'}${measure.bateauIdentification ? ` : ${measure.bateauIdentification}` : ''}`, { align: 'center', size: 8.5, bold: true });
  y -= 24;
  drawSlipRow(commands, x, y, [130, 85, 195, 125], 20, [
    'Longueur',
    formatNumberValue(measure.bateauLongueur, 2),
    'Enfoncement mini',
    formatNumberValue(measure.bateauEnfoncementMini, 0),
  ], {
    align: 'center',
    size: 8,
    cellOptions: [{ bold: true }, {}, { bold: true }, {}],
  });
  y -= 20;
  drawSlipRow(commands, x, y, [130, 85, 195, 125], 20, [
    'Largeur',
    formatNumberValue(measure.bateauLargeur, 2),
    'Enfoncement maxi',
    formatNumberValue(measure.bateauEnfoncementMaxi, 0),
  ], {
    align: 'center',
    size: 8,
    cellOptions: [{ bold: true }, {}, { bold: true }, {}],
  });
  y -= 20;
  drawSlipRow(commands, x, y, [130, 85, 195, 125], 20, [
    'Poids total',
    formatSlipWeight(measure.bateauPoidsTotal, 3),
    'Hauteur du plat-bord',
    formatNumberValue(measure.bateauHauteurPlatBord, 0),
  ], {
    align: 'center',
    size: 8,
    cellOptions: [{ bold: true }, {}, { bold: true }, {}],
  });

  y -= 36;
  drawSlipRow(commands, x, y, [107, 107, 107, 107, 107], 18, [
    'Date',
    'Port Départ',
    'Port Arrivée',
    'Tonnage Annoncé',
    'Allège',
  ], { align: 'center', size: 8, bold: true, fill: headerFill });
  y -= 18;
  const voyageValueHeight = 32;
  drawSlipRow(commands, x, y, [107, 107, 107, 107, 107], voyageValueHeight, [
    formatDateLong(measure.date),
    measure.portDepart || '-',
    measure.portArrivee || '-',
    formatSlipWeight(measure.poidsAnnonce, weightDecimals),
    boolLabel(measure.allege),
  ], { align: 'center', size: 7.2, wrap: true, maxCharacters: 15, maxLines: 3, lineHeight: 8.2 });
  y -= voyageValueHeight;

  y -= 36;
  const averageCharge = slipAverageDraft(measure, 'charge');
  const averageVide = slipAverageDraft(measure, 'vide');
  const chargeDraft = slipDraftValue(measure, 'charge', averageCharge);
  const videDraft = slipDraftValue(measure, 'vide', averageVide);
  const hideEmptyDraftEntry = truthyValue(measure.cacherSaisieVide ?? measure.cacher_saisie_vide);

  if (hideEmptyDraftEntry) {
    drawSlipRow(commands, x, y, [215, 160, 160], 18, [
      'Contrôle et mesures',
      'Bâbord',
      'Tribord',
    ], { align: 'center', size: 8, bold: true, fill: headerFill });
    y -= 18;
    draftPositionsForMeasure(measure).forEach(([position, label]) => {
      drawSlipRow(commands, x, y, [215, 160, 160], 18, [
        label,
        formatNumberValue(getEnfoncement(measure, 'charge', 'babord', position), 1),
        formatNumberValue(getEnfoncement(measure, 'charge', 'tribord', position), 1),
      ], {
        align: 'center',
        size: 8,
        cellOptions: [{ bold: isBoldDraftLabel(label) }, {}, {}],
      });
      y -= 18;
    });
    drawSlipCell(commands, x, y, 215, 18, 'moyenne', { align: 'center', size: 8, bold: true });
    drawSlipCell(commands, x + 215, y, 320, 18, formatNumberValue(averageCharge, 1), { align: 'center', size: 8 });
    y -= 18;
    drawSlipCell(commands, x, y, 215, 18, 'enfoncement a charge', { align: 'center', size: 8, bold: true });
    drawSlipCell(commands, x + 215, y, 320, 18, formatNumberValue(chargeDraft, 2), { align: 'center', size: 8 });
    y -= 18;
    drawSlipCell(commands, x, y, 215, 18, 'enfoncement a vide', { align: 'center', size: 8, bold: true });
    drawSlipCell(commands, x + 215, y, 320, 18, formatNumberValue(videDraft, 2), { align: 'center', size: 8 });
  } else {
    y = drawDraftComparisonTable(commands, measure, x, y, width, headerFill, {
      averageCharge,
      averageVide,
      chargeDraft,
      videDraft,
    });
  }

  y -= 36;
  drawSlipRow(commands, x, y, [178, 178, 179], 18, ['Poids brut', 'Poids a vide', 'Eau'], { align: 'center', size: 8, bold: true, fill: headerFill });
  y -= 18;
  drawSlipRow(commands, x, y, [178, 178, 179], 20, [
    formatSlipWeight(measure.poidsCharge, weightDecimals),
    formatSlipWeight(measure.poidsVide, weightDecimals),
    formatSlipWeight(measure.eauEstimee, 3),
  ], { align: 'center', size: 8 });

  y -= 36;
  drawSlipRow(commands, x, y, [215, 160, 160], 18, ['Marchandise', 'Poids (T)', 'Bon de livraison'], { align: 'center', size: 8, bold: true, fill: headerFill });
  y -= 18;
  const marchandises = Array.isArray(measure.marchandises) && measure.marchandises.length
    ? measure.marchandises
    : [{ nom: '-', poids: null, bon_livraison: '-' }];
  const marchandiseRowHeight = 24;
  marchandises.slice(0, 4).forEach((item) => {
    drawSlipRow(commands, x, y, [215, 160, 160], marchandiseRowHeight, [
      item.nom || '-',
      formatSlipWeight(item.poids, weightDecimals),
      item.bon_livraison || '-',
    ], { align: 'center', size: 7.8, wrap: true, maxLines: 2, lineHeight: 8.8 });
    y -= marchandiseRowHeight;
  });

  drawFilledStrokeBox(commands, x, y, width, 28, '0.94 0.95 0.97', '0.50 0.50 0.50');
  drawCenteredText(commands, x, y - 20, width, `Tonnage net: ${formatSlipWeight(measure.tonnage, weightDecimals)} Tonnes`, { size: 18, bold: true });

  y -= 72;
  const commentaire = normalizePdfText(measure.commentaire);
  const controleurHeight = commentaire ? 44 : 32;
  drawStrokeBox(commands, x, y, width, controleurHeight, '0.55 0.55 0.55', 0.8);
  const controleurBaseline = y - (controleurHeight / 2) - 3;
  drawText(commands, x + 8, controleurBaseline, 'controleur:', { size: 8, bold: true });
  drawText(commands, x + 72, controleurBaseline, measure.auteur || options.user?.name || '-', { size: 8 });
  const commentDividerX = x + width * 0.6;
  drawLine(commands, commentDividerX, y, commentDividerX, y - controleurHeight, '0.75 0.75 0.75');

  if (commentaire) {
    const commentCellWidth = x + width - commentDividerX;
    drawText(commands, commentDividerX + 8, y - 13, 'Commentaire :', { size: 7.5, bold: true });
    wrapTextToWidth(commentaire, commentCellWidth - 16, { size: 7.5, maxLines: 2 }).forEach((line, index) => {
      drawText(commands, commentDividerX + 8, y - 24 - (index * 9.5), line, { size: 7.5 });
    });
  }

  drawLine(commands, x, 72, x + width, 72, '0.82 0.82 0.82');
  drawCenteredText(commands, x, 57, width, 'Cabinet Bourgignon Bassin de la Seine', { size: 7, bold: true });
  drawCenteredText(commands, x, 46, width, '13 rue Casse Cou - 18300 St Satur - SAS au capital de 20000 EUR', { size: 6 });
  drawCenteredText(commands, x, 36, width, 'www.metreur-jaugeur.eu | Bourguignon@www.metreur-jaugeur.eu', { size: 6 });
}

function drawSlipPhotoPage(page, measure, photo, index, total) {
  const commands = page.commands;
  const x = 28;
  const width = PAGE_WIDTH - (x * 2);
  drawPageBackground(commands);
  drawCenteredText(commands, x, 806, width, `Photo de la mesure - Bon ${slipBonNumber(measure)}`, { size: 13, bold: true });
  drawCenteredText(commands, x, 790, width, `Photo ${index + 1}/${total}`, { size: 8 });
  drawLine(commands, x, 776, x + width, 776, '0.82 0.82 0.82');

  const photoTop = 764;
  const photoHeight = 668;
  const imageDrawn = drawImageInBox(page, photo, x, photoTop, width, photoHeight);
  if (!imageDrawn) {
    drawStrokeBox(commands, x, photoTop, width, photoHeight, '0.70 0.70 0.70', 0.8);
    drawCenteredText(commands, x, 448, width, 'Photo non affichable dans le PDF.', { size: 10, bold: true });
  }

  drawLine(commands, x, 72, x + width, 72, '0.82 0.82 0.82');
  drawCenteredText(commands, x, 54, width, 'Cabinet Bourgignon Bassin de la Seine', { size: 7, bold: true });
}

function createMeasureSlipPdf(measure, options = {}) {
  const pages = [createPdfPage()];
  drawMeasureSlip(pages[0], measure, options);

  const photos = Array.isArray(measure.photos) ? measure.photos.filter(Boolean) : [];
  photos.forEach((photo, index) => {
    const page = createPdfPage();
    drawSlipPhotoPage(page, measure, photo, index, photos.length);
    pages.push(page);
  });

  return buildPdf(pages);
}

module.exports = {
  createMeasuresPdf,
  createMeasureSlipPdf,
};
