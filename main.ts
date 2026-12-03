import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;

// ---- CRC32 (own table, standard polynomial) ----
const CRC_TABLE: number[] = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE.push(c >>> 0);
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}
function encodePng(rgba: Uint8Array, w: number, h: number): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (1 + w * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- Canvas ----
const buf = new Uint8Array(W * H * 4);
type RGB = [number, number, number];
function px(x: number, y: number, c: RGB): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = 255;
}
function fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) px(xx, yy, c);
}
function rectOutline(x: number, y: number, w: number, h: number, t: number, c: RGB): void {
  fillRect(x, y, w, t, c);
  fillRect(x, y + h - t, w, t, c);
  fillRect(x, y, t, h, c);
  fillRect(x + w - t, y, t, h, c);
}
function line(x0: number, y0: number, x1: number, y1: number, t: number, c: RGB): void {
  const dx = x1 - x0, dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let s = 0; s <= steps; s++) {
    const x = Math.round(x0 + (dx * s) / steps);
    const y = Math.round(y0 + (dy * s) / steps);
    fillRect(x - Math.floor(t / 2), y - Math.floor(t / 2), t, t, c);
  }
}
function fillCircle(cx: number, cy: number, r: number, c: RGB): void {
  for (let y = cy - r; y <= cy + r; y++) {
    const dy = y - cy;
    const hw = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
    for (let x = cx - hw; x <= cx + hw; x++) px(x, y, c);
  }
}
function circleOutline(cx: number, cy: number, r: number, t: number, c: RGB): void {
  for (let a = 0; a < 360; a += 1) {
    const rad = (a * Math.PI) / 180;
    for (let k = 0; k < t; k++) px(Math.round(cx + (r - k) * Math.cos(rad)), Math.round(cy + (r - k) * Math.sin(rad)), c);
  }
}
function fillTri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: RGB): void {
  const minY = Math.min(y0, y1, y2), maxY = Math.max(y0, y1, y2);
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    const edges: [number, number, number, number][] = [[x0, y0, x1, y1], [x1, y1, x2, y2], [x2, y2, x0, y0]];
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    if (xs.length >= 2) {
      const lo = Math.round(Math.min(...xs)), hi = Math.round(Math.max(...xs));
      for (let x = lo; x <= hi; x++) px(x, y, c);
    }
  }
}

// ---- 5x7 bitmap font ----
const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "01100", "00100", "01000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ";": ["00000", "01100", "01100", "00000", "01100", "00100", "01000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
  "$": ["00100", "01111", "10100", "01110", "00101", "11110", "00100"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
};
function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}
function drawText(x: number, y: number, s: string, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of s.toUpperCase()) {
    const g = FONT[ch] ?? FONT[" "];
    for (let r = 0; r < 7; r++) {
      for (let col = 0; col < 5; col++) {
        if (g[r][col] === "1") fillRect(cx + col * scale, y + r * scale, scale, scale, c);
      }
    }
    cx += 6 * scale;
  }
}
function drawTextCentered(cx: number, y: number, s: string, scale: number, c: RGB): void {
  drawText(cx - Math.floor(textWidth(s, scale) / 2), y, s, scale, c);
}
function drawWrapped(x: number, y: number, maxW: number, s: string, scale: number, c: RGB, lineH: number): number {
  const words = s.split(" ");
  let line = "";
  let yy = y;
  for (const w of words) {
    const trial = line ? line + " " + w : w;
    if (textWidth(trial, scale) > maxW && line) {
      drawText(x, yy, line, scale, c);
      yy += lineH;
      line = w;
    } else {
      line = trial;
    }
  }
  if (line) drawText(x, yy, line, scale, c);
  return yy + lineH;
}

// ---- Palette ----
const PAPER: RGB = [245, 240, 228];
const INK: RGB = [22, 22, 30];
const NAVY: RGB = [26, 42, 74];
const WHITE: RGB = [255, 255, 255];
const RED: RGB = [178, 34, 34];
const GOLD: RGB = [176, 132, 32];
const BLUE: RGB = [36, 90, 160];
const SKY: RGB = [120, 180, 220];
const GREEN: RGB = [34, 120, 70];
const GREY: RGB = [90, 90, 96];
const LIGHT: RGB = [232, 226, 210];

// ---- Pictograms (drawn in a box centred at cx, top ty) ----
function picBuffett(cx: number, ty: number): void {
  fillRect(cx - 110, ty + 20, 70, 80, NAVY);
  fillRect(cx - 100, ty + 30, 12, 12, GOLD);
  fillRect(cx - 78, ty + 30, 12, 12, GOLD);
  fillRect(cx - 100, ty + 54, 12, 12, GOLD);
  fillRect(cx - 78, ty + 54, 12, 12, GOLD);
  fillRect(cx - 100, ty + 78, 12, 12, GOLD);
  fillRect(cx - 78, ty + 78, 12, 12, GOLD);
  fillCircle(cx + 55, ty + 28, 22, INK);
  fillTri(cx + 20, ty + 100, cx + 90, ty + 100, cx + 55, ty + 52, INK);
  drawText(cx + 88, ty + 18, "$", 3, GOLD);
  fillRect(cx - 110, ty + 100, 200, 6, RED);
}
function picCaine(cx: number, ty: number): void {
  fillRect(cx - 95, ty + 28, 130, 62, INK);
  fillCircle(cx - 30, ty + 59, 24, WHITE);
  fillCircle(cx - 30, ty + 59, 14, BLUE);
  fillCircle(cx - 30, ty + 59, 5, INK);
  fillRect(cx + 35, ty + 44, 34, 18, GREY);
  fillRect(cx - 95, ty + 8, 190, 12, RED);
  fillRect(cx - 85, ty + 10, 10, 8, WHITE);
  fillRect(cx - 60, ty + 10, 10, 8, WHITE);
  fillRect(cx - 35, ty + 10, 10, 8, WHITE);
  fillRect(cx - 10, ty + 10, 10, 8, WHITE);
  fillRect(cx + 15, ty + 10, 10, 8, WHITE);
  fillRect(cx + 40, ty + 10, 10, 8, WHITE);
  fillRect(cx + 65, ty + 10, 10, 8, WHITE);
  fillTri(cx - 95, ty + 90, cx + 35, ty + 90, cx - 30, ty + 106, GOLD);
}
function picTrain(cx: number, ty: number): void {
  line(cx - 105, ty + 6, cx - 105, ty + 34, 4, INK);
  fillTri(cx - 105, ty + 6, cx - 73, ty + 14, cx - 105, ty + 22, RED);
  line(cx + 105, ty + 6, cx + 105, ty + 34, 4, INK);
  fillTri(cx + 105, ty + 6, cx + 137, ty + 14, cx + 105, ty + 22, BLUE);
  fillRect(cx - 110, ty + 36, 220, 48, NAVY);
  fillRect(cx - 100, ty + 46, 28, 20, SKY);
  fillRect(cx - 60, ty + 46, 28, 20, SKY);
  fillRect(cx - 20, ty + 46, 28, 20, SKY);
  fillRect(cx + 20, ty + 46, 28, 20, SKY);
  fillRect(cx + 60, ty + 46, 28, 20, SKY);
  fillCircle(cx - 75, ty + 92, 10, INK);
  fillCircle(cx, ty + 92, 10, INK);
  fillCircle(cx + 75, ty + 92, 10, INK);
  fillRect(cx - 118, ty + 100, 236, 5, GREY);
}
function picSpace(cx: number, ty: number): void {
  fillCircle(cx - 70, ty + 78, 34, BLUE);
  fillCircle(cx - 82, ty + 70, 10, GREEN);
  fillCircle(cx - 58, ty + 86, 8, GREEN);
  fillRect(cx + 20, ty + 18, 46, 26, GREY);
  fillRect(cx - 22, ty + 24, 42, 12, GOLD);
  fillRect(cx + 66, ty + 24, 42, 12, GOLD);
  fillCircle(cx + 43, ty + 31, 6, RED);
  line(cx + 30, ty + 44, cx - 40, ty + 66, 3, RED);
  fillCircle(cx - 52, ty + 58, 4, RED);
  drawText(cx - 8, ty + 72, "ORBIT", 1, INK);
}
function picQuake(cx: number, ty: number): void {
  line(cx - 110, ty + 84, cx - 55, ty + 60, 5, INK);
  line(cx - 55, ty + 60, cx - 10, ty + 88, 5, INK);
  line(cx - 10, ty + 88, cx + 45, ty + 62, 5, INK);
  line(cx + 45, ty + 62, cx + 110, ty + 86, 5, INK);
  fillRect(cx - 110, ty + 88, 220, 14, [150, 110, 70]);
  circleOutline(cx - 60, ty + 46, 12, 3, RED);
  circleOutline(cx - 60, ty + 46, 20, 3, RED);
  circleOutline(cx + 60, ty + 46, 12, 3, RED);
  circleOutline(cx + 60, ty + 46, 20, 3, RED);
  drawText(cx - 78, ty + 8, "7.5", 2, RED);
  drawText(cx + 42, ty + 8, "6.8", 2, RED);
}
function picIndia(cx: number, ty: number): void {
  fillCircle(cx, ty + 34, 34, NAVY);
  fillRect(cx - 34, ty + 34, 68, 8, NAVY);
  fillRect(cx - 78, ty + 42, 156, 58, [200, 180, 140]);
  for (let i = 0; i < 5; i++) fillRect(cx - 70 + i * 32, ty + 50, 10, 42, WHITE);
  fillRect(cx - 78, ty + 42, 156, 8, NAVY);
  fillRect(cx + 88, ty + 58, 44, 34, RED);
  fillRect(cx + 98, ty + 52, 24, 8, INK);
  drawText(cx + 92, ty + 66, "850", 2, WHITE);
}

// ---- Panels ----
function panel(x: number, y: number, w: number, h: number, num: string, head: string, sub: string, pic: (cx: number, ty: number) => void, strip?: string): void {
  fillRect(x, y, w, h, WHITE);
  rectOutline(x, y, w, h, 3, INK);
  fillRect(x, y, w, 8, RED);
  fillCircle(x + 24, y + 30, 13, RED);
  drawText(x + 20, y + 24, num, 1, WHITE);
  drawText(x + 46, y + 23, head, 2, INK);
  pic(x + Math.floor(w / 2), y + 52);
  drawWrapped(x + 16, y + 168, w - 32, sub, 1, INK, 11);
  if (strip) {
    fillRect(x + 12, y + h - 30, w - 24, 20, NAVY);
    drawText(x + 22, y + h - 26, strip, 1, WHITE);
  }
}

function draw(): void {
  fillRect(0, 0, W, H, PAPER);
  // Masthead
  fillRect(0, 0, W, 150, NAVY);
  fillRect(0, 150, W, 6, RED);
  drawTextCentered(512, 22, "THE WORLD IN ONE PICTURE", 4, WHITE);
  drawTextCentered(512, 82, "THURSDAY 3 DECEMBER 2026", 3, GOLD);
  line(80, 122, 944, 122, 2, WHITE);
  drawTextCentered(512, 130, "SIX STORIES THAT DEFINED THE DAY", 1, WHITE);

  const pw = 488, ph = 260;
  panel(16, 166, pw, ph, "1", "BUFFETT DIES AT 96", "LEGENDARY INVESTOR WARREN BUFFETT DIES, AGE 96. BERKSHIRE HATHAWAY.", picBuffett);
  panel(520, 166, pw, ph, "2", "CAINE DIES AT 93", "BRITISH ACTOR MICHAEL CAINE DIES, AGE 93. STAR OF ALFIE AND THE ITALIAN JOB.", picCaine);
  panel(16, 442, pw, ph, "3", "KIM IN BEIJING", "NORTH KOREA'S KIM JONG UN ARRIVES IN BEIJING BY ARMOURED TRAIN. FIRST STATE VISIT TO CHINA IN 15 YEARS.", picTrain);
  panel(520, 442, pw, ph, "4", "CHINA SPACE WEAPON", "CHINA TESTED A NEW SPACE WEAPON IN ORBIT IN OCTOBER, THE PENTAGON CONFIRMS.", picSpace);
  panel(16, 718, pw, ph, "5", "TWIN QUAKES", "MAGNITUDE 7.5 QUAKE NEAR ALASKA'S ALEUTIAN ISLANDS. TSUNAMI WARNING. MAGNITUDE 6.8 QUAKE SHAKES SOUTHERN MEXICO.", picQuake);
  panel(520, 718, pw, ph, "6", "INDIA VOTES 850 SEATS", "LOK SABHA PASSES DELIMITATION BILL. PARLIAMENT GROWS TO 850 SEATS.", picIndia, "WORD OF THE YEAR: SLOPAGANDA");
  drawTextCentered(512, 994, "ALL STORIES REPORTED ON THURSDAY 3 DECEMBER 2026", 1, INK);
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!outDir) throw new Error("MAKEFUN_OUTPUT_DIR is not set");
  draw();
  const png = encodePng(buf, W, H);
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "entry.png");
  writeFileSync(outPath, png);
  try { chmodSync(outPath, 0o644); } catch { /* ignore */ }
}
main();
