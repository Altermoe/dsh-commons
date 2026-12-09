import { crc32, inflateSync } from 'node:zlib';
import { DshError } from '@dsh-commons/protocol';

const dimensions = 128;
const signature = Buffer.from('89504e470d0a1a0a', 'hex');

export function governanceAvatar(value: string): Buffer {
  const png = Buffer.from(value, 'base64');
  if (png.toString('base64') === value && validAvatar(png)) return png;
  throw new DshError(
    'IM_MEDIA_TYPE_UNSUPPORTED',
    'The channel image must be a static 128 × 128 RGB or RGBA PNG. Resize the image and export it as PNG, then retry.',
  );
}

function validAvatar(png: Buffer) {
  if (png.length < 57 || png.length > 72 * 1024 || !png.subarray(0, 8).equals(signature)) {
    return false;
  }
  if (
    png.readUInt32BE(8) !== 13 ||
    png.toString('ascii', 12, 16) !== 'IHDR' ||
    png.readUInt32BE(16) !== dimensions ||
    png.readUInt32BE(20) !== dimensions ||
    png[24] !== 8 ||
    (png[25] !== 2 && png[25] !== 6) ||
    png[26] !== 0 ||
    png[27] !== 0 ||
    png[28] !== 0
  ) {
    return false;
  }
  const rowBytes = dimensions * (png[25] === 2 ? 3 : 4) + 1;
  const parts: Buffer[] = [];
  let endedData = false;
  for (let offset = 8; offset + 12 <= png.length;) {
    const length = png.readUInt32BE(offset);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > png.length) return false;
    const type = png.toString('latin1', offset + 4, start);
    if (!/^[A-Za-z]{4}$/.test(type)) return false;
    if (crc32(png.subarray(offset + 4, end)) !== png.readUInt32BE(end)) return false;
    if (type === 'IEND') {
      return length === 0 && end + 4 === png.length && pixelsValid(parts, rowBytes);
    }
    if (type === 'IDAT') {
      if (endedData) return false;
      parts.push(png.subarray(start, end));
    } else {
      if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return false;
      if (type === 'IHDR' && offset !== 8) return false;
      if (/^[A-Z]/.test(type) && type !== 'IHDR' && type !== 'PLTE') return false;
      if (parts.length) endedData = true;
    }
    offset = end + 4;
  }
  return false;
}

function pixelsValid(parts: Buffer[], rowBytes: number) {
  if (parts.length === 0) return false;
  const size = dimensions * rowBytes;
  try {
    const pixels = inflateSync(Buffer.concat(parts), { maxOutputLength: size });
    if (pixels.length !== size) return false;
    for (let offset = 0; offset < pixels.length; offset += rowBytes) {
      if (pixels[offset]! > 4) return false;
    }
    return true;
  } catch {
    return false;
  }
}
