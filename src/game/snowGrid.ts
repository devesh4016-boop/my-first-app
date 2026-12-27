import * as THREE from 'three';
import { getRoadSurfaceAt, GRID_RES, isRoadInContractZone, SERVICE_BAY_POS, WORLD_PLAY_HALF } from './config';
import type { MpSnowDelta, MpSnowSnapshot, MpTeamColor } from './mpTypes';
import {
  base64ToUint8,
  dequantizeCompaction,
  dequantizeDepth,
  rleDecode,
} from './snowMath';
import type { BladeAngleMode, ContractZoneId, GoldenDrift, KnockableProp } from './types';

export interface ClearResult {
  clearedAmount: number;
  cellsCleared: number;
  clearedIndices: number[];
  bermThrowAmount: number;
  snowResistance: number; // 0..1+ physical drag from snow depth pushed
  iceMelted: number;
  crustBlocked: boolean;
}

const ICE_PATCH_SPOTS: { x: number; z: number; r: number }[] = [
  { x: 17.4, z: 0, r: 3.1 },
  { x: -17.4, z: 0, r: 3.0 },
  { x: 0, z: -17.4, r: 3.2 },
  { x: 12.2, z: 17.4, r: 2.8 },
  { x: -12.2, z: -17.4, r: 2.8 },
  { x: 5.4, z: 0, r: 2.5 },
  { x: 0, z: -5.4, r: 2.5 },
];

/**
 * Real-time deformable 3D snow heightfield over the town's playable area.
 * Supports contract zone targeting, directional blade casting, physical snow weight drag,
 * and meltable black ice patches.
 */
export class SnowGrid {
  public readonly mesh: THREE.Mesh;
  public readonly res = GRID_RES;
  private readonly span = WORLD_PLAY_HALF * 2;
  private readonly cellSize: number;

  // 0 = cleared, 1 = full snow depth, up to 1.85 = piled berm
  private readonly depth: Float32Array;
  // 0 = soft fluffy powder, 1 = heavily wheel-packed ice/snow crust
  private readonly compaction: Float32Array;
  private readonly isRoad: Uint8Array;
  private readonly isTargetZone: Uint8Array;
  private readonly isIce: Uint8Array;
  // 0 = unclaimed, 1 = gold team, 2 = blue team
  private readonly tileOwner: Uint8Array;
  private goldOwnedCells = 0;
  private blueOwnedCells = 0;
  private activeZone: ContractZoneId = 'all';
  private totalZoneCells = 0;
  private clearedZoneCells = 0;
  private targetSnowDepth = 0.95;
  private serverRev = 0;

  private readonly geo: THREE.PlaneGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;

  private dirtyMinX = 9999;
  private dirtyMaxX = -1;
  private dirtyMinZ = 9999;
  private dirtyMaxZ = -1;

  constructor(snowBumpMap: THREE.CanvasTexture) {
    this.cellSize = this.span / (this.res - 1);
    const count = this.res * this.res;
    this.depth = new Float32Array(count);
    this.compaction = new Float32Array(count);
    this.isRoad = new Uint8Array(count);
    this.isTargetZone = new Uint8Array(count);
    this.isIce = new Uint8Array(count);
    this.tileOwner = new Uint8Array(count);

    this.geo = new THREE.PlaneGeometry(this.span, this.span, this.res - 1, this.res - 1);
    this.geo.rotateX(-Math.PI / 2);

    this.posAttr = this.geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(count * 3);
    this.colorAttr = new THREE.BufferAttribute(colors, 3);
    this.geo.setAttribute('color', this.colorAttr);

    this.mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.04,
      bumpMap: snowBumpMap,
      bumpScale: 0.06,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.position.y = 0;

    for (let gz = 0; gz < this.res; gz++) {
      const wz = this.gridToWorld(gz);
      for (let gx = 0; gx < this.res; gx++) {
        const wx = this.gridToWorld(gx);
        const idx = gz * this.res + gx;
        if (getRoadSurfaceAt(wx, wz) > 0) {
          this.isRoad[idx] = 1;
        }
      }
    }

    this.reset(0.95, 'all', 0);
  }

  private gridToWorld(g: number): number {
    return (g / (this.res - 1) - 0.5) * this.span;
  }

  private worldToGrid(w: number): number {
    return Math.round((w / this.span + 0.5) * (this.res - 1));
  }

  public reset(snowDepthScale = 0.95, zone: ContractZoneId = 'all', icePatchCount = 0): void {
    this.targetSnowDepth = snowDepthScale;
    this.activeZone = zone;
    this.totalZoneCells = 0;
    this.clearedZoneCells = 0;
    this.goldOwnedCells = 0;
    this.blueOwnedCells = 0;
    this.tileOwner.fill(0);
    this.isIce.fill(0);
    this.compaction.fill(0);
    this.serverRev = 0;
    const count = this.res * this.res;

    // Place deterministic slick black ice patches on road lanes
    const activeIce = ICE_PATCH_SPOTS.slice(0, Math.max(0, Math.min(ICE_PATCH_SPOTS.length, icePatchCount)));

    for (let i = 0; i < count; i++) {
      const gx = i % this.res;
      const gz = Math.floor(i / this.res);
      const wx = this.gridToWorld(gx);
      const wz = this.gridToWorld(gz);

      const drift =
        0.92 +
        Math.sin(wx * 0.28 + 0.4) * Math.cos(wz * 0.25 - 0.2) * 0.14 +
        Math.sin((wx + wz) * 0.14) * 0.08;

      if (this.isRoad[i]) {
        const inZone = isRoadInContractZone(wx, wz, zone) ? 1 : 0;
        this.isTargetZone[i] = inZone;
        if (inZone) this.totalZoneCells++;

        this.depth[i] = snowDepthScale * drift;

        for (const ip of activeIce) {
          const dx = wx - ip.x;
          const dz = wz - ip.z;
          if (dx * dx + dz * dz <= ip.r * ip.r) {
            this.isIce[i] = 1;
            break;
          }
        }
      } else {
        this.isTargetZone[i] = 0;
        const edgeDist = Math.max(Math.abs(wx), Math.abs(wz));
        const mound = edgeDist > 25.3 ? 0.55 : 0.36;
        this.depth[i] = mound + Math.sin(wx * 0.42) * Math.cos(wz * 0.42) * 0.08;
      }
      this.syncVertex(i);
    }

    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  private syncVertex(idx: number): void {
    const d = this.depth[idx];
    if (this.isRoad[idx]) {
      // Exposed black ice sits slightly proud of asphalt with a cool icy blue sheen!
      if (this.isIce[idx] && d <= 0.22) {
        this.posAttr.setY(idx, 0.015);
        this.colorAttr.setXYZ(idx, 0.42, 0.72, 0.96);
        return;
      }

      const h = d <= 0.16 ? -0.14 : (d - 0.14) * 0.42;
      this.posAttr.setY(idx, h);

      if (this.isIce[idx]) {
        // Subtle blue frost tint hints at hidden black ice beneath thin powder
        this.colorAttr.setXYZ(idx, 0.78, 0.9, 1.0);
      } else if (this.compaction[idx] >= 0.45 && d > 0.16) {
        // Frosty slate-blue packed crust where tires drove over unplowed snow!
        const c = Math.min(1, this.compaction[idx]);
        this.colorAttr.setXYZ(idx, 0.88 - c * 0.22, 0.93 - c * 0.12, 0.99);
      } else if (this.isTargetZone[idx] && this.activeZone !== 'all' && d > 0.16) {
        // Soft warm-gold highlight on priority contract roads so players spot target lanes fast
        const shade = 0.92 + Math.min(0.08, d * 0.08);
        this.colorAttr.setXYZ(idx, Math.min(1, shade * 1.04), shade * 1.0, shade * 0.89);
      } else if (d > 1.05) {
        this.colorAttr.setXYZ(idx, 1.0, 1.0, 1.0);
      } else {
        const shade = 0.89 + Math.min(0.11, d * 0.11);
        this.colorAttr.setXYZ(idx, shade * 0.96, shade * 0.985, Math.min(1, shade * 1.03));
      }
    } else {
      const h = 0.14 + d * 0.28;
      this.posAttr.setY(idx, h);
      this.colorAttr.setXYZ(idx, 0.92, 0.95, 0.99);
    }
  }

  private markDirty(gx: number, gz: number): void {
    if (gx < this.dirtyMinX) this.dirtyMinX = gx;
    if (gx > this.dirtyMaxX) this.dirtyMaxX = gx;
    if (gz < this.dirtyMinZ) this.dirtyMinZ = gz;
    if (gz > this.dirtyMaxZ) this.dirtyMaxZ = gz;
  }

  public isBlackIceAt(x: number, z: number): boolean {
    const gx = this.worldToGrid(x);
    const gz = this.worldToGrid(z);
    if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) return false;
    return this.isIce[gz * this.res + gx] === 1;
  }

  public isRoadAt(x: number, z: number): boolean {
    const gx = this.worldToGrid(x);
    const gz = this.worldToGrid(z);
    if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) return false;
    return this.isRoad[gz * this.res + gx] === 1;
  }

  public getSnowDepthAt(x: number, z: number): number {
    const gx = this.worldToGrid(x);
    const gz = this.worldToGrid(z);
    if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) return 0;
    const idx = gz * this.res + gx;
    if (!this.isRoad[idx]) return 0.4;
    return this.depth[idx];
  }

  public getCompactionAt(x: number, z: number): number {
    const gx = this.worldToGrid(x);
    const gz = this.worldToGrid(z);
    if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) return 0;
    const idx = gz * this.res + gx;
    return this.isRoad[idx] ? this.compaction[idx] : 0;
  }

  /**
   * Rolling truck wheels pack down unplowed snow into hardened crust/ice tracks.
   */
  public compactUnderWheels(
    truckX: number,
    truckZ: number,
    rightX: number,
    rightZ: number,
    fwdX: number,
    fwdZ: number,
    dt: number
  ): void {
    const wheelOffsets: [number, number][] = [
      [0.95, 1.0],
      [-0.95, 1.0],
      [0.98, -1.2],
      [-0.98, -1.2],
    ];
    for (const [rx, fx] of wheelOffsets) {
      const wx = truckX + rightX * rx + fwdX * fx;
      const wz = truckZ + rightZ * rx + fwdZ * fx;
      const gx = this.worldToGrid(wx);
      const gz = this.worldToGrid(wz);
      if (gx < 0 || gx >= this.res || gz < 0 || gz >= this.res) continue;
      const idx = gz * this.res + gx;
      if (!this.isRoad[idx]) continue;
      if (this.depth[idx] > 0.22) {
        const nextC = Math.min(1, this.compaction[idx] + dt * 0.55);
        if (nextC > this.compaction[idx]) {
          this.compaction[idx] = nextC;
          this.depth[idx] = Math.max(0.24, this.depth[idx] - dt * 0.08);
          this.syncVertex(idx);
          this.markDirty(gx, gz);
        }
      }
    }
  }

  /**
   * Applies an authoritative RLE-compressed full snow + compaction snapshot from the server.
   */
  public applyServerSnapshot(snapshot: MpSnowSnapshot): void {
    if (snapshot.res !== this.res) return;
    const depthBytes = rleDecode(base64ToUint8(snapshot.depthRleBase64), this.depth.length);
    const compactBytes = rleDecode(base64ToUint8(snapshot.compactionRleBase64), this.compaction.length);

    this.clearedZoneCells = 0;
    for (let i = 0; i < this.depth.length; i++) {
      this.depth[i] = dequantizeDepth(depthBytes[i]);
      this.compaction[i] = dequantizeCompaction(compactBytes[i]);
      if (this.isRoad[i] && this.isTargetZone[i] && this.depth[i] <= 0.16) {
        this.clearedZoneCells++;
      }
      this.syncVertex(i);
    }
    this.serverRev = snapshot.rev;
    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.dirtyMinX = 9999;
    this.dirtyMaxX = -1;
  }

  /**
   * Applies compressed [idx, depthQ, compactionQ, ...] delta triplets from the server.
   */
  public applyServerDelta(delta: MpSnowDelta): void {
    if (delta.rev <= this.serverRev) return;
    this.serverRev = delta.rev;
    const cells = delta.cells;
    for (let i = 0; i + 2 < cells.length; i += 3) {
      const idx = cells[i];
      if (idx < 0 || idx >= this.depth.length) continue;
      const prevCleared = this.depth[idx] <= 0.16;
      const nextDepth = dequantizeDepth(cells[i + 1]);
      const nextCompact = dequantizeCompaction(cells[i + 2]);
      this.depth[idx] = nextDepth;
      this.compaction[idx] = nextCompact;
      const nowCleared = nextDepth <= 0.16;
      if (this.isRoad[idx] && this.isTargetZone[idx] && prevCleared !== nowCleared) {
        this.clearedZoneCells = Math.max(0, this.clearedZoneCells + (nowCleared ? 1 : -1));
      }
      this.syncVertex(idx);
      this.markDirty(idx % this.res, Math.floor(idx / this.res));
    }
  }

  /**
   * Clears snow under the plow blade reacting to blade angle, lift, speed, compaction crust, and salt spreader!
   */
  public clearBladeLine(
    centerX: number,
    centerZ: number,
    rightX: number,
    rightZ: number,
    fwdX: number,
    fwdZ: number,
    halfWidth: number,
    throwScale: number,
    saltRadius: number,
    bladeAngle: BladeAngleMode = 0,
    bladeRaised = false,
    speedNorm = 0.5,
    hasHeavyBlade = false
  ): ClearResult {
    let clearedAmount = 0;
    let cellsCleared = 0;
    const clearedIndices: number[] = [];
    let bermThrowAmount = 0;
    let resistanceAccum = 0;
    let sampledRoad = 0;
    let iceMelted = 0;
    let crustBlocked = false;

    if (!bladeRaised) {
      const minX = Math.max(0, this.worldToGrid(centerX - halfWidth - 1.6));
      const maxX = Math.min(this.res - 1, this.worldToGrid(centerX + halfWidth + 1.6));
      const minZ = Math.max(0, this.worldToGrid(centerZ - halfWidth - 1.6));
      const maxZ = Math.min(this.res - 1, this.worldToGrid(centerZ + halfWidth + 1.6));

      const clearDepthForward = 0.94;
      const castSpeedBonus = 0.72 + Math.min(1.1, speedNorm * 0.95);

      for (let gz = minZ; gz <= maxZ; gz++) {
        const wz = this.gridToWorld(gz);
        for (let gx = minX; gx <= maxX; gx++) {
          const wx = this.gridToWorld(gx);
          const dx = wx - centerX;
          const dz = wz - centerZ;
          const lat = dx * rightX + dz * rightZ;
          const lon = dx * fwdX + dz * fwdZ;

          const absLat = Math.abs(lat);
          const absLon = Math.abs(lon);
          const idx = gz * this.res + gx;

          if (!this.isRoad[idx]) continue;

          if (absLat <= halfWidth && absLon <= clearDepthForward) {
            const prev = this.depth[idx];
            const prevC = this.compaction[idx];
            if (prev > 0.12) {
              sampledRoad++;
              resistanceAccum += prev + prevC * 0.4;
            }
            if (prev > 0.08) {
              // Heavily compacted snow/ice requires a salt spreader or heavy steel blade!
              const blockedByCrust = prevC >= 0.52 && !hasHeavyBlade && saltRadius <= 0;
              const targetFloor = blockedByCrust ? 0.34 : 0.04;
              if (blockedByCrust) crustBlocked = true;

              if (prev > targetFloor) {
                const wasCleared = prev <= 0.16;
                const removed = prev - targetFloor;
                this.depth[idx] = targetFloor;
                this.compaction[idx] = hasHeavyBlade ? Math.max(0, prevC - 0.5) : prevC * 0.85;
                this.syncVertex(idx);
                this.markDirty(gx, gz);
                clearedAmount += removed;
                if (!wasCleared && targetFloor <= 0.16 && this.isTargetZone[idx]) {
                  this.clearedZoneCells++;
                  cellsCleared++;
                  clearedIndices.push(idx);
                }

                // Directional casting: angled blade sends snow firmly toward its open side!
                if (throwScale > 0 && prev > 0.24) {
                  const sideSign = bladeAngle !== 0 ? -bladeAngle : lat >= 0 ? 1 : -1;
                  const bermOffset =
                    halfWidth + 0.55 + castSpeedBonus * 0.45 + Math.random() * 0.35;
                  const bx = centerX + rightX * sideSign * bermOffset + fwdX * (lon * 0.25);
                  const bz = centerZ + rightZ * sideSign * bermOffset + fwdZ * (lon * 0.25);
                  const bgx = this.worldToGrid(bx);
                  const bgz = this.worldToGrid(bz);
                  if (bgx >= 0 && bgx < this.res && bgz >= 0 && bgz < this.res) {
                    const bIdx = bgz * this.res + bgx;
                    if (this.isRoad[bIdx]) {
                      const add = Math.min(0.32, removed * 0.21 * throwScale * castSpeedBonus);
                      const nextB = Math.min(1.62, this.depth[bIdx] + add);
                      if (nextB > this.depth[bIdx]) {
                        const bWasCleared = this.depth[bIdx] <= 0.16;
                        this.depth[bIdx] = nextB;
                        if (bWasCleared && nextB > 0.16 && this.isTargetZone[bIdx]) {
                          this.clearedZoneCells = Math.max(0, this.clearedZoneCells - 1);
                        }
                        this.syncVertex(bIdx);
                        this.markDirty(bgx, bgz);
                        bermThrowAmount += add;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    // Rear heated salt spreader melts snow AND dissolves slick black ice!
    if (saltRadius > 0) {
      const saltX = centerX - fwdX * 3.8;
      const saltZ = centerZ - fwdZ * 3.8;
      const sMinX = Math.max(0, this.worldToGrid(saltX - saltRadius));
      const sMaxX = Math.min(this.res - 1, this.worldToGrid(saltX + saltRadius));
      const sMinZ = Math.max(0, this.worldToGrid(saltZ - saltRadius));
      const sMaxZ = Math.min(this.res - 1, this.worldToGrid(saltZ + saltRadius));
      const rSq = saltRadius * saltRadius;

      for (let gz = sMinZ; gz <= sMaxZ; gz++) {
        const wz = this.gridToWorld(gz);
        for (let gx = sMinX; gx <= sMaxX; gx++) {
          const wx = this.gridToWorld(gx);
          const dx = wx - saltX;
          const dz = wz - saltZ;
          if (dx * dx + dz * dz > rSq) continue;
          const idx = gz * this.res + gx;
          if (!this.isRoad[idx]) continue;

          let changed = false;
          if (this.isIce[idx]) {
            this.isIce[idx] = 0;
            iceMelted++;
            changed = true;
          }

          if (this.compaction[idx] > 0.02) {
            this.compaction[idx] = Math.max(0, this.compaction[idx] - 0.55);
            changed = true;
          }

          const prev = this.depth[idx];
          if (prev > 0.08) {
            const wasCleared = prev <= 0.16;
            const melt = Math.min(prev - 0.05, 0.35);
            this.depth[idx] = prev - melt;
            if (!wasCleared && this.depth[idx] <= 0.16 && this.isTargetZone[idx]) {
              this.clearedZoneCells++;
              cellsCleared++;
              clearedIndices.push(idx);
            }
            clearedAmount += melt * 0.85;
            changed = true;
          }

          if (changed) {
            this.syncVertex(idx);
            this.markDirty(gx, gz);
          }
        }
      }
    }

    const snowResistance = sampledRoad > 0 ? Math.min(1.45, (resistanceAccum / sampledRoad) * 0.85) : 0;
    return {
      clearedAmount,
      cellsCleared,
      clearedIndices,
      bermThrowAmount,
      snowResistance,
      iceMelted,
      crustBlocked,
    };
  }

  /**
   * Applies a compact array of cleared tile indices broadcast by other players
   * so all clients share cleared roads and level-completion progress.
   */
  public applyClearedIndices(indices: number[]): void {
    const maxIdx = this.depth.length;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (!Number.isInteger(idx) || idx < 0 || idx >= maxIdx) continue;
      if (!this.isRoad[idx]) continue;
      if (this.depth[idx] > 0.04) {
        const wasCleared = this.depth[idx] <= 0.16;
        this.depth[idx] = 0.04;
        if (!wasCleared && this.isTargetZone[idx]) {
          this.clearedZoneCells = Math.min(this.totalZoneCells, this.clearedZoneCells + 1);
        }
        this.syncVertex(idx);
        this.markDirty(idx % this.res, Math.floor(idx / this.res));
      }
    }
  }

  public applyFlurry(amount: number): void {
    if (amount <= 0) return;
    for (let i = 0; i < 16; i++) {
      const idx = Math.floor(Math.random() * this.depth.length);
      if (!this.isRoad[idx]) continue;
      const prev = this.depth[idx];
      if (prev < this.targetSnowDepth) {
        const wasCleared = prev <= 0.16;
        const next = Math.min(this.targetSnowDepth, prev + amount);
        this.depth[idx] = next;
        if (wasCleared && next > 0.16 && this.isTargetZone[idx]) {
          this.clearedZoneCells = Math.max(0, this.clearedZoneCells - 1);
        }
        this.syncVertex(idx);
        this.markDirty(idx % this.res, Math.floor(idx / this.res));
      }
    }
  }

  public commitUpdates(): void {
    if (this.dirtyMaxX < this.dirtyMinX) return;
    this.posAttr.needsUpdate = true;
    this.colorAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
    this.dirtyMinX = 9999;
    this.dirtyMaxX = -1;
    this.dirtyMinZ = 9999;
    this.dirtyMaxZ = -1;
  }

  /**
   * Tags cleared road tile indices with the claiming player's team color (Gold=1, Blue=2).
   * First claim wins for each tile so broadcasts remain idempotent and fair.
   */
  public tagClearedIndices(indices: number[], teamColor: MpTeamColor): void {
    const code = teamColor === 'blue' ? 2 : 1;
    const maxIdx = this.tileOwner.length;
    for (let i = 0; i < indices.length; i++) {
      const idx = indices[i];
      if (!Number.isInteger(idx) || idx < 0 || idx >= maxIdx) continue;
      if (!this.isRoad[idx]) continue;
      if (this.tileOwner[idx] !== 0) continue;
      this.tileOwner[idx] = code;
      if (this.isTargetZone[idx]) {
        if (code === 1) this.goldOwnedCells += 1;
        else this.blueOwnedCells += 1;
      }
    }
  }

  public getTurfStats(): {
    totalCells: number;
    goldCells: number;
    blueCells: number;
    goldPct: number;
    bluePct: number;
  } {
    const total = Math.max(1, this.totalZoneCells);
    return {
      totalCells: this.totalZoneCells,
      goldCells: this.goldOwnedCells,
      blueCells: this.blueOwnedCells,
      goldPct: Math.min(100, Math.round((this.goldOwnedCells / total) * 100)),
      bluePct: Math.min(100, Math.round((this.blueOwnedCells / total) * 100)),
    };
  }

  public getClearedPercentage(): number {
    if (this.totalZoneCells <= 0) return 0;
    return Math.min(100, (this.clearedZoneCells / this.totalZoneCells) * 100);
  }

  /**
   * Returns true when every road snow cell around (x, z) within radiusMeters
   * (excluding the tiny footprint directly beneath an intact prop's center) is cleared.
   */
  public isAreaCleared(x: number, z: number, radiusMeters = 3.0, excludeCenterRadius = 0.5): boolean {
    const minX = Math.max(0, this.worldToGrid(x - radiusMeters));
    const maxX = Math.min(this.res - 1, this.worldToGrid(x + radiusMeters));
    const minZ = Math.max(0, this.worldToGrid(z - radiusMeters));
    const maxZ = Math.min(this.res - 1, this.worldToGrid(z + radiusMeters));
    const rSq = radiusMeters * radiusMeters;
    const exSq = excludeCenterRadius * excludeCenterRadius;

    let roadCells = 0;
    for (let gz = minZ; gz <= maxZ; gz++) {
      const wz = this.gridToWorld(gz);
      for (let gx = minX; gx <= maxX; gx++) {
        const wx = this.gridToWorld(gx);
        const dx = wx - x;
        const dz = wz - z;
        const dSq = dx * dx + dz * dz;
        if (dSq > rSq || dSq < exSq) continue;
        const idx = gz * this.res + gx;
        if (!this.isRoad[idx]) continue;
        roadCells++;
        if (this.depth[idx] > 0.16) {
          return false;
        }
      }
    }
    return roadCells > 0;
  }

  public drawMinimap(
    canvas: HTMLCanvasElement,
    truckX: number,
    truckZ: number,
    truckYaw: number,
    goldenDrifts: GoldenDrift[],
    remotePlayers: { x: number; z: number }[] = [],
    knockableProps: KnockableProp[] = []
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const radarR = Math.min(cx, cy) - 1;
    const scaleX = w / this.res;
    const scaleY = h / this.res;

    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.clip();

    // Dark slate radar backdrop
    ctx.fillStyle = '#121d2a';
    ctx.fillRect(0, 0, w, h);

    // Subtle concentric radar range rings
    ctx.strokeStyle = 'rgba(159, 185, 211, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, radarR * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, radarR * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    // Pass 1: Render entire town road network in crisp dark gray
    const cellW = Math.ceil(scaleX) + 0.35;
    const cellH = Math.ceil(scaleY) + 0.35;
    ctx.fillStyle = '#364152';
    for (let gz = 0; gz < this.res; gz++) {
      const row = gz * this.res;
      for (let gx = 0; gx < this.res; gx++) {
        if (!this.isRoad[row + gx]) continue;
        ctx.fillRect(gx * scaleX, gz * scaleY, cellW, cellH);
      }
    }

    // Pass 2: Overlay remaining unplowed snow patches in bright white (and ice in cool blue)
    for (let gz = 0; gz < this.res; gz++) {
      const row = gz * this.res;
      for (let gx = 0; gx < this.res; gx++) {
        const idx = row + gx;
        if (!this.isRoad[idx]) continue;
        const d = this.depth[idx];
        if (this.isIce[idx] && d <= 0.22) {
          ctx.fillStyle = '#56b4f5';
          ctx.fillRect(gx * scaleX, gz * scaleY, cellW, cellH);
        } else if (d > 0.16) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(gx * scaleX, gz * scaleY, cellW, cellH);
        }
      }
    }

    // Service Bay marker: crisp green square
    const fx = (SERVICE_BAY_POS.x / this.span + 0.5) * w;
    const fy = (SERVICE_BAY_POS.z / this.span + 0.5) * h;
    ctx.fillStyle = '#22c55e';
    ctx.strokeStyle = '#0c1f14';
    ctx.lineWidth = 1.2;
    ctx.fillRect(fx - 4, fy - 4, 8, 8);
    ctx.strokeRect(fx - 4, fy - 4, 8, 8);

    // Active Golden Drift bonus piles (subtle gold rings)
    for (const gd of goldenDrifts) {
      if (!gd.active) continue;
      const mx = (gd.x / this.span + 0.5) * w;
      const my = (gd.z / this.span + 0.5) * h;
      ctx.strokeStyle = '#fbbf24';
      ctx.fillStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(mx, my, 4.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Active Gift Crates rendered as bright yellow dots
    for (const p of knockableProps) {
      if (!p.active || p.kind !== 'crate') continue;
      const mx = (p.x / this.span + 0.5) * w;
      const my = (p.z / this.span + 0.5) * h;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#182636';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(mx, my, 3.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Remote multiplayer drivers rendered as crisp blue radar dots
    for (const rp of remotePlayers) {
      const rx = (rp.x / this.span + 0.5) * w;
      const ry = (rp.z / this.span + 0.5) * h;
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(rx, ry, 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Local truck marker arrow
    const tx = (truckX / this.span + 0.5) * w;
    const ty = (truckZ / this.span + 0.5) * h;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(-truckYaw + Math.PI / 2);
    ctx.fillStyle = '#ff5947';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(5.8, 0);
    ctx.lineTo(-4.0, -3.5);
    ctx.lineTo(-2.5, 0);
    ctx.lineTo(-4.0, 3.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    // Crisp outer circular radar bezel ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radarR, 0, Math.PI * 2);
    ctx.stroke();
  }

  public getCellSize(): number {
    return this.cellSize;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
