import fs from 'node:fs/promises';
import zlib from 'node:zlib';
import { once } from 'node:events';

// Standard IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function shouldCompress(name) {
  const lower = name.toLowerCase();
  return lower.endsWith('.json') || lower.endsWith('.svg') || lower.endsWith('.txt');
}

async function writeChunk(stream, chunk) {
  if (!stream.write(chunk)) {
    await once(stream, 'drain');
  }
}

/**
 * Streams a standard ZIP directly to an HTTP response one file at a time.
 * Keeps peak RAM tiny (~1 file at a time) even for 200+ MB projects on a 1 GB RPi 2B.
 */
export async function streamZipToResponse(res, fileEntries) {
  const centralParts = [];
  let offset = 0;

  for (const entry of fileEntries) {
    const cleanName = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf-8');
    const rawData = await fs.readFile(entry.filePath);
    const crc = crc32(rawData);

    const compress = shouldCompress(cleanName) && rawData.length > 128;
    const method = compress ? 8 : 0;
    const payload = compress ? zlib.deflateRawSync(rawData) : rawData;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawData.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    await writeChunk(res, localHeader);
    await writeChunk(res, nameBuf);
    await writeChunk(res, payload);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawData.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(fileEntries.length, 8);
  eocd.writeUInt16LE(fileEntries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  await writeChunk(res, centralDirBuf);
  await writeChunk(res, eocd);
  res.end();
}

async function readExact(fh, position, length) {
  const buf = Buffer.allocUnsafe(length);
  let readTotal = 0;
  while (readTotal < length) {
    const { bytesRead } = await fh.read(buf, readTotal, length - readTotal, position + readTotal);
    if (bytesRead === 0) throw new Error('CORRUPT_ZIP');
    readTotal += bytesRead;
  }
  return buf;
}

/**
 * Reads a ZIP file directly from disk one entry at a time (never loads the entire ZIP into RAM).
 */
export async function extractZipFromFile(zipFilePath, onEntry) {
  const fh = await fs.open(zipFilePath, 'r');
  try {
    const stat = await fh.stat();
    const fileSize = stat.size;
    if (fileSize < 22) throw new Error('INVALID_ZIP');

    // Read only the tail to locate EOCD
    const tailLen = Math.min(fileSize, 65557);
    const tailStart = fileSize - tailLen;
    const tailBuf = await readExact(fh, tailStart, tailLen);

    let eocdRel = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (tailBuf.readUInt32LE(i) === 0x06054b50) {
        eocdRel = i;
        break;
      }
    }
    if (eocdRel === -1) throw new Error('INVALID_ZIP');

    const totalEntries = tailBuf.readUInt16LE(eocdRel + 10);
    const centralSize = tailBuf.readUInt32LE(eocdRel + 12);
    const centralOffset = tailBuf.readUInt32LE(eocdRel + 16);

    const centralBuf = await readExact(fh, centralOffset, centralSize);
    let cursor = 0;

    for (let i = 0; i < totalEntries; i++) {
      if (cursor + 46 > centralBuf.length || centralBuf.readUInt32LE(cursor) !== 0x02014b50) {
        throw new Error('CORRUPT_ZIP');
      }
      const method = centralBuf.readUInt16LE(cursor + 10);
      const compSize = centralBuf.readUInt32LE(cursor + 20);
      const nameLen = centralBuf.readUInt16LE(cursor + 28);
      const extraLen = centralBuf.readUInt16LE(cursor + 30);
      const commentLen = centralBuf.readUInt16LE(cursor + 32);
      const localOffset = centralBuf.readUInt32LE(cursor + 42);

      const name = centralBuf
        .subarray(cursor + 46, cursor + 46 + nameLen)
        .toString('utf-8')
        .replace(/\\/g, '/');
      cursor += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith('/') || name.includes('..') || name.startsWith('/')) continue;

      const localHeader = await readExact(fh, localOffset, 30);
      if (localHeader.readUInt32LE(0) !== 0x04034b50) throw new Error('CORRUPT_ZIP');
      const localNameLen = localHeader.readUInt16LE(26);
      const localExtraLen = localHeader.readUInt16LE(28);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;

      const compData = compSize > 0 ? await readExact(fh, dataStart, compSize) : Buffer.alloc(0);
      let data;
      if (method === 0) {
        data = compData;
      } else if (method === 8) {
        data = zlib.inflateRawSync(compData);
      } else {
        throw new Error(`UNSUPPORTED_ZIP_METHOD_${method}`);
      }

      await onEntry(name, data);
    }
  } finally {
    await fh.close();
  }
}
