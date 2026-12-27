import {
  dequantizeCompaction,
  dequantizeDepth,
  gridToWorld,
  quantizeCompaction,
  quantizeDepth,
  rleEncode,
  sharedRoadSurfaceAt,
  SNOW_GRID_RES,
  uint8ToBase64,
  worldToGrid,
} from './src/game/snowMath.ts';
import type { MpSnowDelta, MpSnowSnapshot } from './src/game/mpTypes.ts';

/**
 * Server-authoritative 2D snow heightmap & compaction grid for multiplayer rooms.
 * Tracks quantized depth + wheel-packed compaction/ice, produces RLE snapshots
 * for late joiners, and emits compact delta triplets as plows displace snow.
 */
export class ServerSnowState {
  public readonly res = SNOW_GRID_RES;
  private readonly count = SNOW_GRID_RES * SNOW_GRID_RES;
  private readonly isRoad = new Uint8Array(this.count);
  private readonly depthQ = new Uint8Array(this.count);
  private readonly compactionQ = new Uint8Array(this.count);
  private readonly dirty = new Set<number>();
  private rev = 0;

  constructor(snowDepthScale = 1.2) {
    for (let gz = 0; gz < this.res; gz++) {
      const wz = gridToWorld(gz);
      for (let gx = 0; gx < this.res; gx++) {
        const wx = gridToWorld(gx);
        const idx = gz * this.res + gx;
        if (sharedRoadSurfaceAt(wx, wz) > 0) {
          this.isRoad[idx] = 1;
        }
      }
    }
    this.reset(snowDepthScale);
  }

  public reset(snowDepthScale = 1.2): void {
    this.rev = 1;
    this.dirty.clear();
    for (let i = 0; i < this.count; i++) {
      const gx = i % this.res;
      const gz = Math.floor(i / this.res);
      const wx = gridToWorld(gx);
      const wz = gridToWorld(gz);
      const drift =
        0.92 +
        Math.sin(wx * 0.28 + 0.4) * Math.cos(wz * 0.25 - 0.2) * 0.14 +
        Math.sin((wx + wz) * 0.14) * 0.08;

      if (this.isRoad[i]) {
        this.depthQ[i] = quantizeDepth(snowDepthScale * drift);
      } else {
        const edgeDist = Math.max(Math.abs(wx), Math.abs(wz));
        const mound = edgeDist > 25.3 ? 0.55 : 0.36;
        this.depthQ[i] = quantizeDepth(mound + Math.sin(wx * 0.42) * Math.cos(wz * 0.42) * 0.08);
      }
      this.compactionQ[i] = 0;
    }
  }

  private setCell(idx: number, nextDepth: number, nextCompaction: number): void {
    const dq = quantizeDepth(nextDepth);
    const cq = quantizeCompaction(nextCompaction);
    if (dq !== this.depthQ[idx] || cq !== this.compactionQ[idx]) {
      this.depthQ[idx] = dq;
      this.compactionQ[idx] = cq;
      this.dirty.add(idx);
    }
  }

  public applyVehicleAction(opts: {
    x: number;
    z: number;
    yaw: number;
    speed: number;
    plowing: boolean;
    bladeAngle: -1 | 0 | 1;
    bladeHalfWidth: number;
    saltRadius: number;
    hasHeavyBlade: boolean;
  }): void {
    const fwdX = Math.sin(opts.yaw);
    const fwdZ = Math.cos(opts.yaw);
    const rightX = Math.cos(opts.yaw);
    const rightZ = -Math.sin(opts.yaw);
    const bladeX = opts.x + fwdX * 2.3;
    const bladeZ = opts.z + fwdZ * 2.3;

    // 1. Wheel compaction: rolling tires pack down unplowed snow into hard crust
    if (Math.abs(opts.speed) > 0.4) {
      const wheelOffsets = [
        [0.95, 1.0],
        [-0.95, 1.0],
        [0.98, -1.2],
        [-0.98, -1.2],
      ];
      for (const [rx, fx] of wheelOffsets) {
        const wx = opts.x + rightX * rx + fwdX * fx;
        const wz = opts.z + rightZ * rx + fwdZ * fx;
        const gx = worldToGrid(wx);
        const gz = worldToGrid(wz);
        if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) continue;
        const idx = gz * this.res + gx;
        if (!this.isRoad[idx]) continue;
        const d = dequantizeDepth(this.depthQ[idx]);
        if (d > 0.22) {
          const c = dequantizeCompaction(this.compactionQ[idx]);
          this.setCell(idx, Math.max(0.24, d - 0.02), Math.min(1, c + 0.14));
        }
      }
    }

    // 2. Plow blade displacement with compaction crust resistance
    if (opts.plowing) {
      const halfW = opts.bladeHalfWidth;
      const minX = Math.max(0, worldToGrid(bladeX - halfW - 1.5));
      const maxX = Math.min(this.res - 1, worldToGrid(bladeX + halfW + 1.5));
      const minZ = Math.max(0, worldToGrid(bladeZ - halfW - 1.5));
      const maxZ = Math.min(this.res - 1, worldToGrid(bladeZ + halfW + 1.5));

      for (let gz = minZ; gz <= maxZ; gz++) {
        const wz = gridToWorld(gz);
        for (let gx = minX; gx <= maxX; gx++) {
          const wx = gridToWorld(gx);
          const dx = wx - bladeX;
          const dz = wz - bladeZ;
          const lat = dx * rightX + dz * rightZ;
          const lon = dx * fwdX + dz * fwdZ;
          if (Math.abs(lat) > halfW || Math.abs(lon) > 0.94) continue;

          const idx = gz * this.res + gx;
          if (!this.isRoad[idx]) continue;
          const prevD = dequantizeDepth(this.depthQ[idx]);
          const prevC = dequantizeCompaction(this.compactionQ[idx]);
          if (prevD <= 0.08) continue;

          // Compacted ice/snow requires a heavy steel blade or salt spreader to clear fully!
          const crustBlocked = prevC >= 0.52 && !opts.hasHeavyBlade && opts.saltRadius <= 0;
          const targetFloor = crustBlocked ? 0.34 : 0.04;
          if (prevD <= targetFloor) continue;

          const removed = prevD - targetFloor;
          const nextC = opts.hasHeavyBlade ? Math.max(0, prevC - 0.45) : prevC * 0.85;
          this.setCell(idx, targetFloor, nextC);

          // Cast displaced snow sideways into physical berms
          if (removed > 0.18) {
            const sideSign = opts.bladeAngle !== 0 ? -opts.bladeAngle : lat >= 0 ? 1 : -1;
            const bx = bladeX + rightX * sideSign * (halfW + 0.72) + fwdX * (lon * 0.2);
            const bz = bladeZ + rightZ * sideSign * (halfW + 0.72) + fwdZ * (lon * 0.2);
            const bgx = worldToGrid(bx);
            const bgz = worldToGrid(bz);
            if (bgx >= 0 && bgx < this.res && bgz >= 0 && bgz < this.res) {
              const bIdx = bgz * this.res + bgx;
              if (this.isRoad[bIdx]) {
                const bPrevD = dequantizeDepth(this.depthQ[bIdx]);
                const bPrevC = dequantizeCompaction(this.compactionQ[bIdx]);
                const add = Math.min(0.28, removed * 0.2);
                this.setCell(bIdx, Math.min(1.68, bPrevD + add), bPrevC);
              }
            }
          }
        }
      }
    }

    // 3. Heated Salt Spreader / Brine Rig softens compaction crust & melts trailing snow
    if (opts.saltRadius > 0) {
      const saltX = bladeX - fwdX * 3.8;
      const saltZ = bladeZ - fwdZ * 3.8;
      const sMinX = Math.max(0, worldToGrid(saltX - opts.saltRadius));
      const sMaxX = Math.min(this.res - 1, worldToGrid(saltX + opts.saltRadius));
      const sMinZ = Math.max(0, worldToGrid(saltZ - opts.saltRadius));
      const sMaxZ = Math.min(this.res - 1, worldToGrid(saltZ + opts.saltRadius));
      const rSq = opts.saltRadius * opts.saltRadius;

      for (let gz = sMinZ; gz <= sMaxZ; gz++) {
        const wz = gridToWorld(gz);
        for (let gx = sMinX; gx <= sMaxX; gx++) {
          const wx = gridToWorld(gx);
          const dx = wx - saltX;
          const dz = wz - saltZ;
          if (dx * dx + dz * dz > rSq) continue;
          const idx = gz * this.res + gx;
          if (!this.isRoad[idx]) continue;
          const prevD = dequantizeDepth(this.depthQ[idx]);
          const prevC = dequantizeCompaction(this.compactionQ[idx]);
          if (prevD > 0.06 || prevC > 0.04) {
            this.setCell(idx, Math.max(0.05, prevD - 0.28), Math.max(0, prevC - 0.55));
          }
        }
      }
    }
  }

  public buildSnapshot(): MpSnowSnapshot {
    return {
      res: this.res,
      rev: this.rev,
      depthRleBase64: uint8ToBase64(rleEncode(this.depthQ)),
      compactionRleBase64: uint8ToBase64(rleEncode(this.compactionQ)),
    };
  }

  public flushDelta(): MpSnowDelta | null {
    if (this.dirty.size === 0) return null;
    this.rev++;
    const cells: number[] = [];
    for (const idx of this.dirty) {
      cells.push(idx, this.depthQ[idx], this.compactionQ[idx]);
    }
    this.dirty.clear();
    return { rev: this.rev, cells };
  }
}
