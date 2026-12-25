import * as THREE from 'three';
import { getRoadSurfaceAt, GRID_RES, WORLD_PLAY_HALF } from './config';
import type { GoldenDrift } from './types';

export interface ClearResult {
  clearedAmount: number;
  cellsCleared: number;
  bermThrowAmount: number;
}

/**
 * Real-time deformable 3D snow heightfield over the town's playable area.
 * Road cells are covered with fluffy thick snow; when the plow blade sweeps across them,
 * snow drops BELOW the road plane (revealing crisp asphalt/cobblestone beneath!) while
 * side berms physically pile up along the blade edges!
 */
export class SnowGrid {
  public readonly mesh: THREE.Mesh;
  public readonly res = GRID_RES;
  private readonly span = WORLD_PLAY_HALF * 2;
  private readonly cellSize: number;

  // 0 = cleared, 1 = full snow depth, up to 1.85 = piled berm
  private readonly depth: Float32Array;
  private readonly isRoad: Uint8Array;
  private readonly isLawn: Uint8Array;
  private totalRoadCells = 0;
  private clearedRoadCells = 0;
  private targetSnowDepth = 0.95;

  private readonly geo: THREE.PlaneGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colorAttr: THREE.BufferAttribute;

  private dirtyMinX = 9999;
  private dirtyMaxX = -1;
  private dirtyMinZ = 9999;
  private dirtyMaxZ = -1;

  // Offscreen mini-map canvas cache (drawn cleanly on demand)
  private minimapBase: HTMLCanvasElement;

  constructor(snowBumpMap: THREE.CanvasTexture) {
    this.cellSize = this.span / (this.res - 1);
    const count = this.res * this.res;
    this.depth = new Float32Array(count);
    this.isRoad = new Uint8Array(count);
    this.isLawn = new Uint8Array(count);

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
      metalness: 0.03,
      bumpMap: snowBumpMap,
      bumpScale: 0.06,
    });

    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.position.y = 0;

    // Classify every grid cell once
    for (let gz = 0; gz < this.res; gz++) {
      const wz = this.gridToWorld(gz);
      for (let gx = 0; gx < this.res; gx++) {
        const wx = this.gridToWorld(gx);
        const idx = gz * this.res + gx;
        const surf = getRoadSurfaceAt(wx, wz);
        if (surf > 0) {
          this.isRoad[idx] = 1;
          this.totalRoadCells++;
        } else {
          this.isLawn[idx] = 1;
        }
      }
    }

    // Prepare mini-map static base image
    this.minimapBase = document.createElement('canvas');
    this.minimapBase.width = this.res;
    this.minimapBase.height = this.res;
    const mctx = this.minimapBase.getContext('2d')!;
    mctx.fillStyle = '#243447';
    mctx.fillRect(0, 0, this.res, this.res);

    this.reset(0.95);
  }

  private gridToWorld(g: number): number {
    return (g / (this.res - 1) - 0.5) * this.span;
  }

  private worldToGrid(w: number): number {
    return Math.round((w / this.span + 0.5) * (this.res - 1));
  }

  public reset(snowDepthScale = 0.95): void {
    this.targetSnowDepth = snowDepthScale;
    this.clearedRoadCells = 0;
    const count = this.res * this.res;

    for (let i = 0; i < count; i++) {
      const gx = i % this.res;
      const gz = Math.floor(i / this.res);
      const wx = this.gridToWorld(gx);
      const wz = this.gridToWorld(gz);
      // Soft organic rolling drift variation
      const drift =
        0.92 +
        Math.sin(wx * 0.28 + 0.4) * Math.cos(wz * 0.25 - 0.2) * 0.14 +
        Math.sin((wx + wz) * 0.14) * 0.08;

      if (this.isRoad[i]) {
        this.depth[i] = snowDepthScale * drift;
      } else {
        // Gentle permanent fluffy snowbanks outside the road edges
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
      // Drop smoothly below y=0 when cleared (d < 0.16) so the crisp asphalt/cobblestone peeks through!
      const h = d <= 0.16 ? -0.14 : (d - 0.14) * 0.42;
      this.posAttr.setY(idx, h);
      // Subtle cool-shadow tint in deep snow vs sunlit crisp crests on berms
      if (d > 1.05) {
        this.colorAttr.setXYZ(idx, 1.0, 1.0, 1.0);
      } else {
        const shade = 0.89 + Math.min(0.11, d * 0.11);
        this.colorAttr.setXYZ(idx, shade * 0.96, shade * 0.985, Math.min(1, shade * 1.03));
      }
    } else {
      // Outer snowy lawns stay bright fluffy white with sculpted curbs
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

  /**
   * Clears snow under the plow blade capsule/line and throws displaced snow sideways into 3D berms!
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
    saltRadius: number
  ): ClearResult {
    let clearedAmount = 0;
    let cellsCleared = 0;
    let bermThrowAmount = 0;

    const minX = Math.max(0, this.worldToGrid(centerX - halfWidth - 1.6));
    const maxX = Math.min(this.res - 1, this.worldToGrid(centerX + halfWidth + 1.6));
    const minZ = Math.max(0, this.worldToGrid(centerZ - halfWidth - 1.6));
    const maxZ = Math.min(this.res - 1, this.worldToGrid(centerZ + halfWidth + 1.6));

    const clearDepthForward = 0.92;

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

        // Inside the plow blade clearing zone
        if (absLat <= halfWidth && absLon <= clearDepthForward) {
          const prev = this.depth[idx];
          if (prev > 0.08) {
            const wasCleared = prev <= 0.16;
            const removed = prev - 0.04;
            this.depth[idx] = 0.04;
            this.syncVertex(idx);
            this.markDirty(gx, gz);
            clearedAmount += removed;
            if (!wasCleared) {
              this.clearedRoadCells++;
              cellsCleared++;
            }

            // Push displaced snow into the side berm outside the blade edge!
            if (throwScale > 0 && prev > 0.25) {
              const sideSign = lat >= 0 ? 1 : -1;
              const bermOffset = halfWidth + 0.55 + Math.random() * 0.35;
              const bx = centerX + rightX * sideSign * bermOffset + fwdX * (lon * 0.25);
              const bz = centerZ + rightZ * sideSign * bermOffset + fwdZ * (lon * 0.25);
              const bgx = this.worldToGrid(bx);
              const bgz = this.worldToGrid(bz);
              if (bgx >= 0 && bgx < this.res && bgz >= 0 && bgz < this.res) {
                const bIdx = bgz * this.res + bgx;
                if (this.isRoad[bIdx]) {
                  // Only pile moderately so it never gets unplayable or ugly
                  const add = Math.min(0.28, removed * 0.2 * throwScale);
                  const nextB = Math.min(1.55, this.depth[bIdx] + add);
                  if (nextB > this.depth[bIdx]) {
                    const bWasCleared = this.depth[bIdx] <= 0.16;
                    this.depth[bIdx] = nextB;
                    if (bWasCleared && nextB > 0.16) {
                      this.clearedRoadCells = Math.max(0, this.clearedRoadCells - 1);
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

    // Optional heated rear salt spreader melt radius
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
          const prev = this.depth[idx];
          if (prev > 0.08) {
            const wasCleared = prev <= 0.16;
            const melt = Math.min(prev - 0.05, 0.35);
            this.depth[idx] = prev - melt;
            if (!wasCleared && this.depth[idx] <= 0.16) {
              this.clearedRoadCells++;
              cellsCleared++;
            }
            clearedAmount += melt * 0.85;
            this.syncVertex(idx);
            this.markDirty(gx, gz);
          }
        }
      }
    }

    return { clearedAmount, cellsCleared, bermThrowAmount };
  }

  /**
   * Lightly re-dusts a tiny amount of snowfall on higher difficulty days.
   */
  public applyFlurry(amount: number): void {
    if (amount <= 0) return;
    // Randomly sprinkle across a small batch of cells per tick for silky performance
    for (let i = 0; i < 14; i++) {
      const idx = Math.floor(Math.random() * this.depth.length);
      if (!this.isRoad[idx]) continue;
      const prev = this.depth[idx];
      if (prev < this.targetSnowDepth) {
        const wasCleared = prev <= 0.16;
        const next = Math.min(this.targetSnowDepth, prev + amount);
        this.depth[idx] = next;
        if (wasCleared && next > 0.16) {
          this.clearedRoadCells = Math.max(0, this.clearedRoadCells - 1);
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
    // Fast full-normal recompute only when dirty is small? 84x84 = 7k verts takes <0.35ms
    this.geo.computeVertexNormals();
    this.dirtyMinX = 9999;
    this.dirtyMaxX = -1;
    this.dirtyMinZ = 9999;
    this.dirtyMaxZ = -1;
  }

  public getClearedPercentage(): number {
    if (this.totalRoadCells <= 0) return 0;
    return Math.min(100, (this.clearedRoadCells / this.totalRoadCells) * 100);
  }

  /**
   * Renders the compact crisp radar mini-map showing snowy vs cleared road cells,
   * player truck position/heading, and active golden drifts.
   */
  public drawMinimap(
    canvas: HTMLCanvasElement,
    truckX: number,
    truckZ: number,
    truckYaw: number,
    goldenDrifts: GoldenDrift[]
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const scaleX = w / this.res;
    const scaleY = h / this.res;

    // Draw background image
    ctx.fillStyle = '#1f2e3f';
    ctx.fillRect(0, 0, w, h);

    const step = 2; // crisp fast render
    for (let gz = 0; gz < this.res; gz += step) {
      for (let gx = 0; gx < this.res; gx += step) {
        const idx = gz * this.res + gx;
        if (!this.isRoad[idx]) continue;
        const d = this.depth[idx];
        ctx.fillStyle = d <= 0.16 ? '#3f5266' : '#e8f1fa';
        ctx.fillRect(gx * scaleX, gz * scaleY, Math.ceil(scaleX * step), Math.ceil(scaleY * step));
      }
    }

    // Active golden drifts
    for (const gd of goldenDrifts) {
      if (!gd.active) continue;
      const mx = (gd.x / this.span + 0.5) * w;
      const my = (gd.z / this.span + 0.5) * h;
      ctx.fillStyle = '#ffca3a';
      ctx.beginPath();
      ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Truck marker arrow
    const tx = (truckX / this.span + 0.5) * w;
    const ty = (truckZ / this.span + 0.5) * h;
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(-truckYaw + Math.PI / 2);
    ctx.fillStyle = '#ff5947';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(5.8, 0);
    ctx.lineTo(-4.2, -3.6);
    ctx.lineTo(-2.6, 0);
    ctx.lineTo(-4.2, 3.6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  public getCellSize(): number {
    return this.cellSize;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
