#!/usr/bin/env node
// Clean-room MIT-licensed procedural glTF 2.0 (.glb) 3D aircraft silhouette generator for GOD'S EYE.
// Generates 14 distinct, lightweight, valid glTF 2.0 binary meshes (no Draco/WASM dependency).
// Coordinate system: glTF 2.0 right-handed Y-up (+Z = nose/forward, +Y = up, ±X = wingspan).
import fs from 'node:fs';
import path from 'node:path';

class MeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.indices = [];
  }

  addTri(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const base = this.positions.length / 3;
    this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.indices.push(base, base + 1, base + 2);
  }

  addQuad(a, b, c, d) {
    this.addTri(a, b, c);
    this.addTri(a, c, d);
  }

  // Lofted fuselage along Z from station array: [{ z, rx, ry, yOff }]
  addFuselage(stations, segs = 12) {
    const rings = stations.map((s) => {
      const ring = [];
      for (let i = 0; i < segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        ring.push([
          Math.cos(ang) * s.rx,
          (s.yOff || 0) + Math.sin(ang) * s.ry,
          s.z,
        ]);
      }
      return ring;
    });
    for (let r = 0; r < rings.length - 1; r++) {
      const r0 = rings[r], r1 = rings[r + 1];
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.addQuad(r0[i], r0[j], r1[j], r1[i]);
      }
    }
    // End caps
    const first = stations[0], last = stations[stations.length - 1];
    const c0 = [0, first.yOff || 0, first.z];
    const c1 = [0, last.yOff || 0, last.z];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      this.addTri(c0, rings[0][j], rings[0][i]);
      this.addTri(c1, rings[rings.length - 1][i], rings[rings.length - 1][j]);
    }
  }

  // Symmetric wing pair (or single side if mirror=false): root & tip airfoil prism
  addWingPair({ rootZ, rootChord, rootY = 0, rootThick = 0.6, span, sweepZ = 0, tipChord, tipY = 0, tipThick = 0.2, mirror = true }) {
    const sides = mirror ? [1, -1] : [1];
    for (const s of sides) {
      const x0 = 0, x1 = s * span;
      const z0F = rootZ + rootChord * 0.5, z0B = rootZ - rootChord * 0.5;
      const z1F = rootZ + sweepZ + tipChord * 0.5, z1B = rootZ + sweepZ - tipChord * 0.5;
      const y0T = rootY + rootThick * 0.5, y0B = rootY - rootThick * 0.5;
      const y1T = tipY + tipThick * 0.5, y1B = tipY - tipThick * 0.5;

      const rFT = [x0, y0T, z0F], rBT = [x0, y0T, z0B];
      const rFB = [x0, y0B, z0F], rBB = [x0, y0B, z0B];
      const tFT = [x1, y1T, z1F], tBT = [x1, y1T, z1B];
      const tFB = [x1, y1B, z1F], tBB = [x1, y1B, z1B];

      if (s > 0) {
        this.addQuad(rFT, tFT, tBT, rBT); // top
        this.addQuad(rBB, tBB, tFB, rFB); // bottom
        this.addQuad(rFB, tFB, tFT, rFT); // leading
        this.addQuad(rBT, tBT, tBB, rBB); // trailing
        this.addQuad(tFT, tFB, tBB, tBT); // tip
      } else {
        this.addQuad(rBT, tBT, tFT, rFT);
        this.addQuad(rFB, tFB, tBB, rBB);
        this.addQuad(rFT, tFT, tFB, rFB);
        this.addQuad(rBB, tBB, tBT, rBT);
        this.addQuad(tBT, tBB, tFB, tFT);
      }
    }
  }

  // Vertical stabilizer fin (centered at xOff, canted by cantX at top)
  addVerticalFin({ z, rootChord, tipChord, baseY, height, sweepZ = -2, thick = 0.35, xOff = 0, cantX = 0 }) {
    const z0F = z + rootChord * 0.5, z0B = z - rootChord * 0.5;
    const z1F = z + sweepZ + tipChord * 0.5, z1B = z + sweepZ - tipChord * 0.5;
    const y0 = baseY, y1 = baseY + height;
    const x0L = xOff + thick * 0.5, x0R = xOff - thick * 0.5;
    const x1L = xOff + cantX + thick * 0.25, x1R = xOff + cantX - thick * 0.25;

    const bFL = [x0L, y0, z0F], bBL = [x0L, y0, z0B], bFR = [x0R, y0, z0F], bBR = [x0R, y0, z0B];
    const tFL = [x1L, y1, z1F], tBL = [x1L, y1, z1B], tFR = [x1R, y1, z1F], tBR = [x1R, y1, z1B];

    this.addQuad(bFL, tFL, tBL, bBL); // left
    this.addQuad(bBR, tBR, tFR, bFR); // right
    this.addQuad(bFR, tFR, tFL, bFL); // leading
    this.addQuad(bBL, tBL, tBR, bBR); // trailing
    this.addQuad(tFL, tFR, tBR, tBL); // top cap
  }

  // Engine nacelle cylinder along Z
  addNacelle(x, y, z, r, len, segs = 10) {
    const half = len * 0.5;
    const st = [
      { z: z - half, rx: r * 0.72, ry: r * 0.72, yOff: y },
      { z: z - half * 0.2, rx: r, ry: r, yOff: y },
      { z: z + half * 0.7, rx: r, ry: r, yOff: y },
      { z: z + half, rx: r * 0.85, ry: r * 0.85, yOff: y },
    ];
    const rings = st.map((s) => {
      const ring = [];
      for (let i = 0; i < segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        ring.push([x + Math.cos(a) * s.rx, s.yOff + Math.sin(a) * s.ry, s.z]);
      }
      return ring;
    });
    for (let k = 0; k < rings.length - 1; k++) {
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % segs;
        this.addQuad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]);
      }
    }
    const c0 = [x, y, z - half], c1 = [x, y, z + half];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      this.addTri(c0, rings[0][j], rings[0][i]);
      this.addTri(c1, rings[rings.length - 1][i], rings[rings.length - 1][j]);
    }
  }

  // Flat rotor / propeller disc
  addBox(cx, cy, cz, sx, sy, sz) {
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const v = [
      [cx - hx, cy - hy, cz - hz], [cx + hx, cy - hy, cz - hz],
      [cx + hx, cy + hy, cz - hz], [cx - hx, cy + hy, cz - hz],
      [cx - hx, cy - hy, cz + hz], [cx + hx, cy - hy, cz + hz],
      [cx + hx, cy + hy, cz + hz], [cx - hx, cy + hy, cz + hz],
    ];
    this.addQuad(v[0], v[3], v[2], v[1]);
    this.addQuad(v[4], v[5], v[6], v[7]);
    this.addQuad(v[0], v[1], v[5], v[4]);
    this.addQuad(v[2], v[3], v[7], v[6]);
    this.addQuad(v[1], v[2], v[6], v[5]);
    this.addQuad(v[3], v[0], v[4], v[7]);
  }

  toGLB(name) {
    const posArr = new Float32Array(this.positions);
    const normArr = new Float32Array(this.normals);
    const idxArr = new Uint16Array(this.indices);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < posArr.length; i += 3) {
      if (posArr[i] < minX) minX = posArr[i];
      if (posArr[i] > maxX) maxX = posArr[i];
      if (posArr[i + 1] < minY) minY = posArr[i + 1];
      if (posArr[i + 1] > maxY) maxY = posArr[i + 1];
      if (posArr[i + 2] < minZ) minZ = posArr[i + 2];
      if (posArr[i + 2] > maxZ) maxZ = posArr[i + 2];
    }

    const posBuf = Buffer.from(posArr.buffer);
    const normBuf = Buffer.from(normArr.buffer);
    const idxRaw = Buffer.from(idxArr.buffer);
    const idxPad = (4 - (idxRaw.length % 4)) % 4;
    const idxBuf = idxPad ? Buffer.concat([idxRaw, Buffer.alloc(idxPad)]) : idxRaw;
    const binBuf = Buffer.concat([posBuf, normBuf, idxBuf]);

    const gltf = {
      asset: { version: '2.0', generator: 'GODS-EYE Procedural Aircraft GLB Generator (MIT)' },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ name, mesh: 0 }],
      materials: [{
        name: 'AircraftNeutral',
        pbrMetallicRoughness: {
          baseColorFactor: [0.95, 0.97, 1.0, 1.0],
          metallicFactor: 0.18,
          roughnessFactor: 0.52,
        },
        doubleSided: true,
      }],
      meshes: [{
        name,
        primitives: [{
          attributes: { POSITION: 0, NORMAL: 1 },
          indices: 2,
          material: 0,
        }],
      }],
      buffers: [{ byteLength: binBuf.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: posBuf.length, target: 34962 },
        { buffer: 0, byteOffset: posBuf.length, byteLength: normBuf.length, target: 34962 },
        { buffer: 0, byteOffset: posBuf.length + normBuf.length, byteLength: idxRaw.length, target: 34963 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: posArr.length / 3, type: 'VEC3', min: [minX, minY, minZ], max: [maxX, maxY, maxZ] },
        { bufferView: 1, componentType: 5126, count: normArr.length / 3, type: 'VEC3' },
        { bufferView: 2, componentType: 5123, count: idxArr.length, type: 'SCALAR' },
      ],
    };

    let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
    const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
    if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

    const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0); // 'glTF'
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(totalLen, 8);

    const jsonHdr = Buffer.alloc(8);
    jsonHdr.writeUInt32LE(jsonBuf.length, 0);
    jsonHdr.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

    const binHdr = Buffer.alloc(8);
    binHdr.writeUInt32LE(binBuf.length, 0);
    binHdr.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

    return {
      glb: Buffer.concat([header, jsonHdr, jsonBuf, binHdr, binBuf]),
      triangles: idxArr.length / 3,
    };
  }
}

function buildAirliner({ len, r, hump = 0, span, sweep, chord, tipChord, engines = 2, tTail = false, rearEngines = false }) {
  const m = new MeshBuilder();
  const h = len * 0.5;
  m.addFuselage([
    { z: -h, rx: r * 0.14, ry: r * 0.18, yOff: r * 0.4 },
    { z: -h * 0.68, rx: r * 0.72, ry: r * 0.75, yOff: r * 0.12 },
    { z: -h * 0.35, rx: r, ry: r * (1 + hump * 0.28), yOff: hump * r * 0.14 },
    { z: h * 0.42, rx: r, ry: r * (1 + hump * 0.32), yOff: hump * r * 0.16 },
    { z: h * 0.74, rx: r * 0.84, ry: r * 0.84, yOff: -r * 0.04 },
    { z: h * 0.92, rx: r * 0.42, ry: r * 0.4, yOff: -r * 0.14 },
    { z: h, rx: r * 0.08, ry: r * 0.08, yOff: -r * 0.18 },
  ], 12);

  // Main swept wings
  m.addWingPair({
    rootZ: h * 0.06, rootChord: chord, rootY: -r * 0.25, rootThick: r * 0.34,
    span, sweepZ: -sweep, tipChord, tipY: r * 0.45, tipThick: r * 0.12,
  });

  // Tailplane
  const tailY = tTail ? r * 3.1 : r * 0.25;
  m.addWingPair({
    rootZ: -h * 0.84, rootChord: chord * 0.45, rootY: tailY, rootThick: r * 0.14,
    span: span * (tTail ? 0.28 : 0.34), sweepZ: -sweep * 0.35, tipChord: tipChord * 0.7, tipY: tailY + r * 0.15, tipThick: r * 0.07,
  });

  // Vertical stabilizer
  m.addVerticalFin({
    z: -h * 0.8, rootChord: chord * 0.62, tipChord: tipChord * 0.95,
    baseY: r * 0.35, height: r * (tTail ? 3.0 : 3.2), sweepZ: -chord * 0.42, thick: r * 0.24,
  });

  // Engines
  if (rearEngines) {
    m.addNacelle(r * 1.35, r * 0.28, -h * 0.56, r * 0.42, chord * 0.72);
    m.addNacelle(-r * 1.35, r * 0.28, -h * 0.56, r * 0.42, chord * 0.72);
  } else if (engines === 2) {
    m.addNacelle(span * 0.34, -r * 0.58, h * 0.08 - sweep * 0.22, r * 0.52, chord * 0.78);
    m.addNacelle(-span * 0.34, -r * 0.58, h * 0.08 - sweep * 0.22, r * 0.52, chord * 0.78);
  } else if (engines === 4) {
    for (const frac of [0.32, 0.62]) {
      const zPos = h * 0.08 - sweep * (frac * 0.82);
      const yPos = -r * 0.56 + frac * r * 0.3;
      m.addNacelle(span * frac, yPos, zPos, r * 0.44, chord * 0.68);
      m.addNacelle(-span * frac, yPos, zPos, r * 0.44, chord * 0.68);
    }
  }
  return m;
}

const MODELS = {
  'a380': () => buildAirliner({ len: 72, r: 4.1, hump: 1.0, span: 40, sweep: 17, chord: 16.5, tipChord: 3.6, engines: 4 }),
  'widebody-4eng': () => buildAirliner({ len: 70, r: 3.4, hump: 0.75, span: 34, sweep: 16, chord: 14.5, tipChord: 3.0, engines: 4 }),
  'widebody-2eng': () => buildAirliner({ len: 64, r: 3.1, hump: 0, span: 32, sweep: 14.5, chord: 13.0, tipChord: 2.6, engines: 2 }),
  'b737': () => buildAirliner({ len: 39, r: 1.95, hump: 0, span: 18, sweep: 7.8, chord: 7.2, tipChord: 1.6, engines: 2 }),
  'narrowbody': () => buildAirliner({ len: 38, r: 2.0, hump: 0, span: 17.5, sweep: 7.4, chord: 7.0, tipChord: 1.55, engines: 2 }),
  'regional-jet': () => buildAirliner({ len: 31, r: 1.45, hump: 0, span: 13.5, sweep: 5.2, chord: 5.2, tipChord: 1.3, engines: 2, tTail: true, rearEngines: true }),
  'bizjet': () => buildAirliner({ len: 24, r: 1.15, hump: 0, span: 12.2, sweep: 4.8, chord: 4.2, tipChord: 1.05, engines: 2, tTail: true, rearEngines: true }),
  'generic': () => buildAirliner({ len: 36, r: 1.85, hump: 0, span: 16.5, sweep: 6.8, chord: 6.5, tipChord: 1.5, engines: 2 }),

  'turboprop': () => {
    const m = new MeshBuilder();
    m.addFuselage([
      { z: -14, rx: 0.2, ry: 0.25, yOff: 0.5 },
      { z: -9, rx: 1.05, ry: 1.1, yOff: 0.1 },
      { z: 6, rx: 1.35, ry: 1.4, yOff: 0 },
      { z: 11, rx: 1.1, ry: 1.05, yOff: -0.1 },
      { z: 14, rx: 0.2, ry: 0.2, yOff: -0.25 },
    ], 10);
    m.addWingPair({ rootZ: 1.2, rootChord: 3.6, rootY: 1.15, rootThick: 0.5, span: 14.5, sweepZ: -0.6, tipChord: 1.7, tipY: 1.05, tipThick: 0.2 });
    m.addWingPair({ rootZ: -12.6, rootChord: 2.0, rootY: 4.2, rootThick: 0.22, span: 4.6, sweepZ: -0.5, tipChord: 1.1, tipY: 4.2, tipThick: 0.12 });
    m.addVerticalFin({ z: -11.8, rootChord: 3.4, tipChord: 1.8, baseY: 0.6, height: 4.0, sweepZ: -1.4, thick: 0.35 });
    for (const s of [1, -1]) {
      m.addNacelle(s * 4.4, 0.9, 2.2, 0.62, 4.2);
      m.addBox(s * 4.4, 0.9, 4.5, 3.2, 0.22, 0.16);
      m.addBox(s * 4.4, 0.9, 4.5, 0.22, 3.2, 0.16);
    }
    return m;
  },

  'light-prop': () => {
    const m = new MeshBuilder();
    m.addFuselage([
      { z: -5.5, rx: 0.14, ry: 0.2, yOff: 0.25 },
      { z: -2.0, rx: 0.65, ry: 0.72, yOff: 0.05 },
      { z: 1.8, rx: 0.85, ry: 0.95, yOff: 0.05 },
      { z: 4.2, rx: 0.62, ry: 0.58, yOff: -0.1 },
      { z: 5.5, rx: 0.18, ry: 0.18, yOff: -0.15 },
    ], 10);
    m.addWingPair({ rootZ: 0.8, rootChord: 1.85, rootY: 0.75, rootThick: 0.28, span: 6.2, sweepZ: -0.1, tipChord: 1.35, tipY: 0.85, tipThick: 0.14 });
    m.addWingPair({ rootZ: -4.8, rootChord: 1.1, rootY: 0.25, rootThick: 0.14, span: 2.1, sweepZ: -0.15, tipChord: 0.75, tipY: 0.25, tipThick: 0.08 });
    m.addVerticalFin({ z: -4.6, rootChord: 1.4, tipChord: 0.75, baseY: 0.2, height: 1.9, sweepZ: -0.5, thick: 0.18 });
    m.addBox(0, -0.12, 5.7, 2.2, 0.18, 0.1);
    return m;
  },

  'helicopter': () => {
    const m = new MeshBuilder();
    // Cabin pod + tail boom
    m.addFuselage([
      { z: -8.5, rx: 0.18, ry: 0.24, yOff: 0.55 },
      { z: -2.6, rx: 0.42, ry: 0.48, yOff: 0.45 },
      { z: -1.4, rx: 1.25, ry: 1.25, yOff: 0.05 },
      { z: 2.4, rx: 1.35, ry: 1.3, yOff: 0 },
      { z: 4.5, rx: 0.92, ry: 0.82, yOff: -0.25 },
      { z: 5.5, rx: 0.28, ry: 0.25, yOff: -0.45 },
    ], 10);
    // Rotor mast + 4-blade main rotor
    m.addBox(0, 1.85, 0.4, 0.35, 1.2, 0.35);
    m.addBox(0, 2.45, 0.4, 14.5, 0.14, 0.55);
    m.addBox(0, 2.45, 0.4, 0.55, 0.14, 14.5);
    // Tail fin + tail rotor
    m.addVerticalFin({ z: -8.2, rootChord: 1.3, tipChord: 0.7, baseY: 0.3, height: 2.1, sweepZ: -0.5, thick: 0.18 });
    m.addBox(0.32, 1.5, -8.5, 0.12, 2.4, 0.24);
    // Landing skids
    m.addBox(1.1, -1.45, 0.8, 0.16, 0.16, 5.2);
    m.addBox(-1.1, -1.45, 0.8, 0.16, 0.16, 5.2);
    return m;
  },

  'glider': () => {
    const m = new MeshBuilder();
    m.addFuselage([
      { z: -4.8, rx: 0.08, ry: 0.1, yOff: 0.1 },
      { z: -0.6, rx: 0.32, ry: 0.38, yOff: 0 },
      { z: 2.4, rx: 0.42, ry: 0.48, yOff: 0 },
      { z: 4.6, rx: 0.1, ry: 0.1, yOff: -0.05 },
    ], 10);
    m.addWingPair({ rootZ: 0.6, rootChord: 1.05, rootY: 0.12, rootThick: 0.16, span: 10.5, sweepZ: -0.25, tipChord: 0.42, tipY: 0.55, tipThick: 0.06 });
    m.addWingPair({ rootZ: -4.5, rootChord: 0.55, rootY: 1.35, rootThick: 0.08, span: 1.7, sweepZ: -0.1, tipChord: 0.32, tipY: 1.35, tipThick: 0.05 });
    m.addVerticalFin({ z: -4.4, rootChord: 0.85, tipChord: 0.48, baseY: 0.1, height: 1.35, sweepZ: -0.25, thick: 0.1 });
    return m;
  },

  'fighter': () => {
    const m = new MeshBuilder();
    m.addFuselage([
      { z: -8.5, rx: 0.72, ry: 0.65, yOff: 0 },
      { z: -4.0, rx: 1.25, ry: 0.85, yOff: 0.05 },
      { z: 2.5, rx: 1.1, ry: 0.92, yOff: 0.12 },
      { z: 6.2, rx: 0.68, ry: 0.56, yOff: -0.05 },
      { z: 9.2, rx: 0.08, ry: 0.08, yOff: -0.15 },
    ], 10);
    // Swept delta wings
    m.addWingPair({ rootZ: -1.6, rootChord: 6.8, rootY: -0.05, rootThick: 0.36, span: 6.6, sweepZ: -4.2, tipChord: 1.35, tipY: -0.1, tipThick: 0.12 });
    // Horizontal stabilators
    m.addWingPair({ rootZ: -7.1, rootChord: 2.6, rootY: -0.05, rootThick: 0.18, span: 3.4, sweepZ: -1.4, tipChord: 0.85, tipY: -0.05, tipThick: 0.08 });
    // Twin canted vertical stabilizers
    m.addVerticalFin({ z: -6.8, rootChord: 3.2, tipChord: 1.1, baseY: 0.45, height: 2.8, sweepZ: -1.5, thick: 0.2, xOff: 0.85, cantX: 0.65 });
    m.addVerticalFin({ z: -6.8, rootChord: 3.2, tipChord: 1.1, baseY: 0.45, height: 2.8, sweepZ: -1.5, thick: 0.2, xOff: -0.85, cantX: -0.65 });
    return m;
  },

  'drone': () => {
    const m = new MeshBuilder();
    m.addFuselage([
      { z: -5.8, rx: 0.16, ry: 0.18, yOff: 0.05 },
      { z: -1.0, rx: 0.48, ry: 0.52, yOff: 0.05 },
      { z: 3.2, rx: 0.55, ry: 0.62, yOff: 0.15 },
      { z: 5.5, rx: 0.14, ry: 0.14, yOff: -0.08 },
    ], 10);
    // High-aspect MALE UAV wings
    m.addWingPair({ rootZ: 0.2, rootChord: 1.35, rootY: -0.05, rootThick: 0.2, span: 10.2, sweepZ: -0.45, tipChord: 0.52, tipY: 0.2, tipThick: 0.08 });
    // V-tail
    m.addVerticalFin({ z: -5.2, rootChord: 1.1, tipChord: 0.5, baseY: 0.1, height: 1.6, sweepZ: -0.4, thick: 0.12, xOff: 0.15, cantX: 1.4 });
    m.addVerticalFin({ z: -5.2, rootChord: 1.1, tipChord: 0.5, baseY: 0.1, height: 1.6, sweepZ: -0.4, thick: 0.12, xOff: -0.15, cantX: -1.4 });
    return m;
  },
};

const outDir = path.resolve(process.cwd(), 'public/models/aircraft');
fs.mkdirSync(outDir, { recursive: true });

let totalBytes = 0;
for (const [key, buildFn] of Object.entries(MODELS)) {
  const { glb, triangles } = buildFn().toGLB(key);
  const outPath = path.join(outDir, `${key}.glb`);
  fs.writeFileSync(outPath, glb);
  totalBytes += glb.length;
  console.log(`[glb] ${key.padEnd(14)} ${String(triangles).padStart(4)} tris  ${(glb.length / 1024).toFixed(1).padStart(5)} KB`);
}
console.log(`Total: ${Object.keys(MODELS).length} models, ${(totalBytes / 1024).toFixed(1)} KB`);
