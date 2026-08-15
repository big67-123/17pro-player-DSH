/*
 * 17 Pro Player — 图标生成器（无需任何第三方依赖）
 * 运行：node tools/make-icons.js
 * 输出：icons/ 下全套 PWA PNG 图标
 *
 * 设计：iOS 系统风
 *  - 深空黑对角渐变全出血背景
 *  - 中央细边框玻璃面板 + 顶部高光
 *  - 白色圆角播放三角形（SDF 抗锯齿）
 *  - maskable 版本图形缩入安全区
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'icons');

/* ------------------------------ PNG 编码 ------------------------------ */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePNG(size, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  // 10,11,12 = compression/filter/interlace = 0
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* ------------------------------ 几何工具 ------------------------------ */

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a, b, t) => a + (b - a) * t;

/** 圆角矩形 SDF（负值 = 内部） */
function roundRectSDF(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - (hw - r);
  const qy = Math.abs(py - cy) - (hh - r);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
}

/** 三角形带符号距离（负值 = 内部），A→B→C 为顺时针 */
function triangleSDF(px, py, A, B, C) {
  const edge = (P, Q) => {
    const qx = Q[0] - P[0];
    const qy = Q[1] - P[1];
    return ((qx * (py - P[1]) - qy * (px - P[0])) / Math.hypot(qx, qy));
  };
  const e1 = edge(A, B);
  const e2 = edge(B, C);
  const e3 = edge(C, A);
  const inside = e1 <= 0 && e2 <= 0 && e3 <= 0;
  const d = Math.min(Math.abs(e1), Math.abs(e2), Math.abs(e3));
  return inside ? -d : d;
}

/** SDF → 覆盖率 */
function coverage(sd, aa) {
  return clamp01(0.5 - sd / aa);
}

/* ------------------------------ 绘制 ------------------------------ */

function renderIcon(size, kind) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = size >= 512 ? 2 : 3;          // 超采样抗锯齿
  const aa = 1.35 / size;                   // 单位像素平滑宽度（归一化坐标）
  const maskable = kind === 'maskable';

  // 版面参数（归一化 0..1）
  const plateInset = maskable ? 0.045 : 0.075;
  const plateRadius = maskable ? 0.16 : 0.235;
  const triScale = maskable ? 0.58 : 0.78;
  const triR = 0.052 * triScale;            // 三角形圆角

  const cx = 0.5;
  const cy = maskable ? 0.5 : 0.505;
  const hw = 0.5 - plateInset;
  const hh = 0.5 - plateInset;

  // 背景渐变：深灰蓝黑（左上 → 右下）
  const bgTop = [44, 46, 58];
  const bgBottom = [7, 7, 11];

  const triA = [cx - 0.155 * triScale, cy - 0.192 * triScale];
  const triB = [cx - 0.155 * triScale, cy + 0.192 * triScale];
  const triC = [cx + 0.242 * triScale, cy];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const diag = (u + v) / 2;

          // 1. 背景
          let cr = mix(bgTop[0], bgBottom[0], diag);
          let cg = mix(bgTop[1], bgBottom[1], diag);
          let cb = mix(bgTop[2], bgBottom[2], diag);

          // 顶部微弱环境光
          const topLight = (1 - v) * 5;
          cr += topLight; cg += topLight; cb += topLight;

          // 2. 玻璃面板
          const sdPlate = roundRectSDF(u, v, cx, cy, hw, hh, plateRadius);
          const plateCov = coverage(sdPlate, aa);
          if (plateCov > 0) {
            // 玻璃填充
            const fill = 0.058 * plateCov;
            cr = mix(cr, 255, fill); cg = mix(cg, 255, fill); cb = mix(cb, 255, fill);

            // 顶部高光（面板上 1/3 渐变淡出）
            if (v < cy - 0.06) {
              const gloss = clamp01((cy - 0.06 - v) / (cy - 0.06 - plateInset)) * 0.085 * plateCov;
              cr = mix(cr, 255, gloss); cg = mix(cg, 255, gloss); cb = mix(cb, 255, gloss);
            }

            // 细描边
            const edgeCov = coverage(Math.abs(sdPlate) - 0.0022, aa * 0.7);
            if (edgeCov > 0) {
              const line = 0.22 * edgeCov;
              cr = mix(cr, 255, line); cg = mix(cg, 255, line); cb = mix(cb, 255, line);
            }
          }

          // 3. 最外圈 1px 发丝内描边（非 maskable）
          if (!maskable) {
            const sdEdge = roundRectSDF(u, v, 0.5, 0.5, 0.5 - 0.0035, 0.5 - 0.0035, 0.225);
            const edgeCov = coverage(Math.abs(sdEdge) - 0.0012, aa * 0.8);
            if (edgeCov > 0) {
              const line = 0.16 * edgeCov;
              cr = mix(cr, 255, line); cg = mix(cg, 255, line); cb = mix(cb, 255, line);
            }
          }

          // 4. 播放三角形（白色，轻微纵向渐变）
          const sdTri = triangleSDF(u, v, triA, triB, triC) + triR;
          const triCov = coverage(sdTri, aa);
          if (triCov > 0) {
            const tt = clamp01((v - (cy - 0.192 * triScale)) / (0.384 * triScale));
            const tr = mix(255, 226, tt * 0.1);
            const tg = mix(255, 230, tt * 0.12);
            const tb = mix(255, 238, tt * 0.14);
            cr = mix(cr, tr, triCov); cg = mix(cg, tg, triCov); cb = mix(cb, tb, triCov);
          }

          r += cr; g += cg; b += cb;
        }
      }

      const n = ss * ss;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round(r / n);
      rgba[i + 1] = Math.round(g / n);
      rgba[i + 2] = Math.round(b / n);
      rgba[i + 3] = 255;
    }
  }
  return encodePNG(size, rgba);
}

/* ------------------------------ 输出 ------------------------------ */

const targets = [
  { file: 'icon-192.png', size: 192, kind: 'any' },
  { file: 'icon-512.png', size: 512, kind: 'any' },
  { file: 'icon-1024.png', size: 1024, kind: 'any' },
  { file: 'maskable-512.png', size: 512, kind: 'maskable' },
  { file: 'apple-touch-icon.png', size: 180, kind: 'any' },
  { file: 'favicon-32.png', size: 32, kind: 'any' },
  { file: 'favicon-16.png', size: 16, kind: 'any' },
];

fs.mkdirSync(OUT, { recursive: true });
for (const t of targets) {
  const start = Date.now();
  const png = renderIcon(t.size, t.kind);
  fs.writeFileSync(path.join(OUT, t.file), png);
  console.log(`${t.file.padEnd(24)} ${t.size}x${t.size}  ${(png.length / 1024).toFixed(1)} KB  ${Date.now() - start}ms`);
}
console.log('done →', OUT);
