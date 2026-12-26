import { inflateSync, crc32 } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { encodePng } from './png';

describe('writing a PNG', () => {
  it('gives a valid file with the same pixels back', async () => {
    const [w, h] = [5, 3];
    const px = new Uint8ClampedArray(w * h * 4).map((_, i) => (i * 37) % 256);
    const png = Buffer.from(await encodePng(px, w, h));
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const types: string[] = [];
    let data = Buffer.alloc(0);
    for (let at = 8; at < png.length; ) {
      const n = png.readUInt32BE(at);
      const type = png.toString('latin1', at + 4, at + 8);
      const body = png.subarray(at + 8, at + 8 + n);
      expect(png.readUInt32BE(at + 8 + n), type).toBe(crc32(png.subarray(at + 4, at + 8 + n)));
      types.push(type);
      if (type === 'IHDR') expect([body.readUInt32BE(0), body.readUInt32BE(4), ...body.subarray(8)]).toEqual([w, h, 8, 6, 0, 0, 0]);
      if (type === 'IDAT') data = Buffer.concat([data, body]);
      at += n + 12;
    }
    expect(types).toEqual(['IHDR', 'IDAT', 'IEND']);
    const raw = inflateSync(data);
    const back = Array.from({ length: h }, (_, y) => [...raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1))]).flat();
    expect(back).toEqual([...px]);
  });
});
