export const SNOW_GRID_RES = 84;
export const SNOW_WORLD_HALF = 28;
export const SNOW_WORLD_SPAN = SNOW_WORLD_HALF * 2;
export const SNOW_DEPTH_MAX = 2.0;

/**
 * Pure shared road classification (mirrors config.ts getRoadSurfaceAt so server.ts
 * can run authoritative snow physics without importing browser/Three.js modules).
 */
export function sharedRoadSurfaceAt(x: number, z: number): 0 | 1 | 2 {
  const ax = Math.abs(x);
  const az = Math.abs(z);

  if (ax > 25.2 || az > 25.2) return 0;

  const r = Math.hypot(x, z);
  if (r >= 2.85 && r <= 7.8) return 2;

  if (ax <= 2.95 && az <= 20.5) {
    if (r < 2.85) return 0;
    return 1;
  }
  if (az <= 2.95 && ax <= 20.5) {
    if (r < 2.85) return 0;
    return 1;
  }

  const rx = 17.4;
  const rz = 17.4;
  const corner = 4.6;
  const bx = ax - (rx - corner);
  const bz = az - (rz - corner);
  const sdBox =
    Math.hypot(Math.max(bx, 0), Math.max(bz, 0)) +
    Math.min(Math.max(bx, bz), 0) -
    corner;
  if (Math.abs(sdBox) <= 2.75) {
    return 1;
  }

  if (Math.abs(x - -10.5) < 2.1 && z > 10.2 && z < 15.6) return 1;
  if (Math.abs(x - 10.5) < 2.1 && z > 10.2 && z < 15.6) return 1;
  if (Math.abs(x - -10.5) < 2.1 && z < -10.2 && z > -15.6) return 1;
  if (Math.abs(x - 10.5) < 2.1 && z < -10.2 && z > -15.6) return 1;

  if (ax < 5.6 && z > 19.6 && z < 23.6) return 2;
  if (ax < 5.6 && z < -19.6 && z > -23.6) return 2;

  return 0;
}

export function gridToWorld(g: number): number {
  return (g / (SNOW_GRID_RES - 1) - 0.5) * SNOW_WORLD_SPAN;
}

export function worldToGrid(w: number): number {
  return Math.round((w / SNOW_WORLD_SPAN + 0.5) * (SNOW_GRID_RES - 1));
}

export function quantizeDepth(depth: number): number {
  return Math.max(0, Math.min(255, Math.round((depth / SNOW_DEPTH_MAX) * 255)));
}

export function dequantizeDepth(q: number): number {
  return (Math.max(0, Math.min(255, q)) / 255) * SNOW_DEPTH_MAX;
}

export function quantizeCompaction(compaction: number): number {
  return Math.max(0, Math.min(255, Math.round(compaction * 255)));
}

export function dequantizeCompaction(q: number): number {
  return Math.max(0, Math.min(255, q)) / 255;
}

/**
 * Simple fast Run-Length Encoder for quantized Uint8Arrays.
 * Pairs of [runLength (1..255), value (0..255)] compress snowy road grids ~6-12x!
 */
export function rleEncode(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < input.length) {
    const val = input[i];
    let run = 1;
    while (i + run < input.length && input[i + run] === val && run < 255) {
      run++;
    }
    out.push(run, val);
    i += run;
  }
  return Uint8Array.from(out);
}

export function rleDecode(encoded: Uint8Array, expectedLength: number): Uint8Array {
  const out = new Uint8Array(expectedLength);
  let writeIdx = 0;
  for (let i = 0; i + 1 < encoded.length && writeIdx < expectedLength; i += 2) {
    const run = encoded[i];
    const val = encoded[i + 1];
    const end = Math.min(expectedLength, writeIdx + run);
    out.fill(val, writeIdx, end);
    writeIdx = end;
  }
  return out;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
