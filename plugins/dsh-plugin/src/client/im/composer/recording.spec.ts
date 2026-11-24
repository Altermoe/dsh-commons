import { expect, it } from 'vitest';
import { encodeVoiceWav } from './recording.js';

it('encodes clipped mono samples with a PCM WAV header', () => {
  const wav = Buffer.from(encodeVoiceWav(new Float32Array([-1.5, -0.5, 0, 0.5, 1.5]), 16_000));
  expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
  expect(wav.readUInt32LE(4)).toBe(wav.length - 8);
  expect(wav.toString('ascii', 8, 16)).toBe('WAVEfmt ');
  expect(wav.readUInt16LE(20)).toBe(1);
  expect(wav.readUInt16LE(22)).toBe(1);
  expect(wav.readUInt32LE(24)).toBe(16_000);
  expect(wav.readUInt32LE(28)).toBe(32_000);
  expect(wav.readUInt16LE(34)).toBe(16);
  expect(wav.toString('ascii', 36, 40)).toBe('data');
  expect(wav.readUInt32LE(40)).toBe(10);
  expect([44, 46, 48, 50, 52].map((offset) => wav.readInt16LE(offset))).toEqual([
    -32768, -16384, 0, 16384, 32767,
  ]);
});
