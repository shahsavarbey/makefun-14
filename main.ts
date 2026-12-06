import { deflateSync } from 'node:zlib';
import * as fs from 'node:fs';
import * as path from 'node:path';

// 1. Minimal PNG Encoder & Buffer
const WIDTH = 1024;
const HEIGHT = 1024;
const rgba = new Uint8Array(WIDTH * HEIGHT * 4);

// Background off-white: RGB(245, 242, 235)
for (let i = 0; i < rgba.length; i += 4) {
  rgba[i] = 245;
  rgba[i + 1] = 242;
  rgba[i + 2] = 235;
  rgba[i + 3] = 255;
}

function setPixel(x: number, y: number, r: number, g: number, b: number, a: number = 255) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || ix >= WIDTH || iy < 0 || iy >= HEIGHT) return;
  const idx = (iy * WIDTH + ix) * 4;
  if (a === 255) {
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  } else {
    const fa = a / 255;
    const invFa = 1 - fa;
    rgba[idx] = Math.round(r * fa + rgba[idx] * invFa);
    rgba[idx + 1] = Math.round(g * fa + rgba[idx + 1] * invFa);
    rgba[idx + 2] = Math.round(b * fa + rgba[idx + 2] * invFa);
    rgba[idx + 3] = Math.max(rgba[idx + 3], a);
  }
}

function fillRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number) {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(WIDTH, Math.floor(x + w));
  const y1 = Math.min(HEIGHT, Math.floor(y + h));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      setPixel(px, py, r, g, b, 255);
    }
  }
}

function drawLine(x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, thickness: number = 1) {
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  let currX = x0;
  let currY = y0;

  while (true) {
    if (thickness <= 1) {
      setPixel(currX, currY, r, g, b);
    } else {
      fillRect(currX - thickness / 2, currY - thickness / 2, thickness, thickness, r, g, b);
    }
    if (currX === x1 && currY === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      currX += sx;
    }
    if (e2 < dx) {
      err += dx;
      currY += sy;
    }
  }
}

// Filled triangle / polygon helper (scanline fill)
function fillPolygon(pts: [number, number][], r: number, g: number, b: number) {
  if (pts.length < 3) return;
  let minY = pts[0][1];
  let maxY = pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][1] < minY) minY = pts[i][1];
    if (pts[i][1] > maxY) maxY = pts[i][1];
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(HEIGHT - 1, Math.ceil(maxY));

  for (let y = yStart; y <= yEnd; y++) {
    const nodes: number[] = [];
    let j = pts.length - 1;
    for (let i = 0; i < pts.length; i++) {
      const yi = pts[i][1];
      const yj = pts[j][1];
      if ((yi < y && yj >= y) || (yj < y && yi >= y)) {
        const xi = pts[i][0];
        const xj = pts[j][0];
        nodes.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
      }
      j = i;
    }
    nodes.sort((a, b) => a - b);
    for (let i = 0; i < nodes.length; i += 2) {
      if (i + 1 < nodes.length) {
        const xStart = Math.max(0, Math.floor(nodes[i]));
        const xEnd = Math.min(WIDTH - 1, Math.ceil(nodes[i + 1]));
        for (let x = xStart; x <= xEnd; x++) {
          setPixel(x, y, r, g, b);
        }
      }
    }
  }
}

// Circle helper
function fillCircle(cx: number, cy: number, radius: number, r: number, g: number, b: number) {
  const x0 = Math.max(0, Math.floor(cx - radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const x1 = Math.min(WIDTH, Math.ceil(cx + radius));
  const y1 = Math.min(HEIGHT, Math.ceil(cy + radius));
  const r2 = radius * radius;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        setPixel(x, y, r, g, b);
      }
    }
  }
}

function drawRing(cx: number, cy: number, innerR: number, outerR: number, r: number, g: number, b: number) {
  const x0 = Math.max(0, Math.floor(cx - outerR));
  const y0 = Math.max(0, Math.floor(cy - outerR));
  const x1 = Math.min(WIDTH, Math.ceil(cx + outerR));
  const y1 = Math.min(HEIGHT, Math.ceil(cy + outerR));
  const in2 = innerR * innerR;
  const out2 = outerR * outerR;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= in2 && d2 <= out2) {
        setPixel(x, y, r, g, b);
      }
    }
  }
}

// 3. 5x7 Bitmap Font
// Each character is represented by an array of 7 numbers (each representing 5 bits across)
const FONT: Record<string, number[]> = {
  'A': [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  'B': [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  'C': [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  'D': [0x1e, 0x12, 0x11, 0x11, 0x11, 0x12, 0x1e],
  'E': [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  'F': [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  'G': [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  'H': [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  'I': [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  'J': [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  'K': [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  'L': [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  'M': [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  'N': [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  'O': [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  'P': [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  'Q': [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d],
  'R': [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  'S': [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  'T': [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  'U': [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  'V': [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  'W': [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  'X': [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  'Y': [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  'Z': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  '0': [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e],
  '1': [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  '2': [0x0e, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1f],
  '3': [0x1f, 0x01, 0x02, 0x0e, 0x01, 0x01, 0x1e],
  '4': [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02],
  '5': [0x1f, 0x10, 0x10, 0x1e, 0x01, 0x01, 0x1e],
  '6': [0x0e, 0x10, 0x10, 0x1e, 0x11, 0x11, 0x0e],
  '7': [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  '8': [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  '9': [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x01, 0x0e],
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  '.': [0x00, 0x00, 0x00, 0x00, 0x00, 0x06, 0x06],
  ',': [0x00, 0x00, 0x00, 0x00, 0x06, 0x06, 0x04],
  '\'': [0x04, 0x04, 0x02, 0x00, 0x00, 0x00, 0x00],
  '-': [0x00, 0x00, 0x00, 0x1f, 0x00, 0x00, 0x00],
  ':': [0x00, 0x06, 0x06, 0x00, 0x06, 0x06, 0x00],
  '/': [0x01, 0x02, 0x02, 0x04, 0x08, 0x08, 0x10],
  '+': [0x00, 0x04, 0x04, 0x1f, 0x04, 0x04, 0x00],
  '%': [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
  '$': [0x04, 0x0f, 0x14, 0x0e, 0x05, 0x1e, 0x04],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02],
  ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04],
  '—': [0x00, 0x00, 0x00, 0x1f, 0x1f, 0x00, 0x00],
};

const FALLBACK_GLYPH = [0x1f, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x1f]; // 'H' like box

function drawText(x: number, y: number, text: string, scale: number, r: number, g: number, b: number): number {
  const upper = text.toUpperCase();
  let currX = x;
  const charWidth = 5 * scale;
  const charSpacing = 1 * scale;
  const rowHeight = 7 * scale;

  for (let i = 0; i < upper.length; i++) {
    const ch = upper[i];
    const glyph = FONT[ch] || FALLBACK_GLYPH;
    for (let row = 0; row < 7; row++) {
      const bits = glyph[row];
      for (let col = 0; col < 5; col++) {
        if ((bits & (1 << (4 - col))) !== 0) {
          fillRect(currX + col * scale, y + row * scale, scale, scale, r, g, b);
        }
      }
    }
    currX += charWidth + charSpacing;
  }
  return currX;
}

function drawTextWrapped(x: number, y: number, text: string, scale: number, r: number, g: number, b: number, maxWidthChars: number, lineHeightExtra: number = 2): number {
  const upper = text.toUpperCase();
  const words = upper.split(' ');
  const charWidth = 5 * scale;
  const charSpacing = 1 * scale;
  const spaceWidth = charWidth + charSpacing;
  const maxLineWidthPx = maxWidthChars * (charWidth + charSpacing);
  const rowHeight = 7 * scale + lineHeightExtra;

  let lines: string[] = [];
  let currentLine = '';
  let currentLineWidth = 0;

  for (let w = 0; w < words.length; w++) {
    const word = words[w];
    // approximate width of word
    let wordLenPx = word.length * (charWidth + charSpacing) - charSpacing;
    if (currentLine === '') {
      currentLine = word;
      currentLineWidth = wordLenPx;
    } else {
      const testWidth = currentLineWidth + spaceWidth + wordLenPx;
      if (testWidth <= maxLineWidthPx) {
        currentLine += ' ' + word;
        currentLineWidth = testWidth;
      } else {
        lines.push(currentLine);
        currentLine = word;
        currentLineWidth = wordLenPx;
      }
    }
  }
  if (currentLine !== '') {
    lines.push(currentLine);
  }

  let currY = y;
  for (let l = 0; l < lines.length; l++) {
    drawText(x, currY, lines[l], scale, r, g, b);
    currY += rowHeight;
  }
  return currY;
}

// 4. Page Frame and Masthead
const MARGIN = 40;
const PAGE_W = WIDTH - 2 * MARGIN;

// Outer thin box / border
// Thin double rule near top
fillRect(MARGIN, 40, PAGE_W, 2, 20, 20, 20);
fillRect(MARGIN, 44, PAGE_W, 1, 20, 20, 20);

// Masthead Title
const mastheadTitle = "THE WORLD IN ONE PICTURE";
// scale 5: each char is 5*5 = 25px wide. 24 chars * 26 = 624px.
const titleScale = 5;
const titleWidth = mastheadTitle.length * (5 * titleScale + 1 * titleScale) - 1 * titleScale;
const titleX = MARGIN + Math.floor((PAGE_W - titleWidth) / 2);
drawText(titleX, 55, mastheadTitle, titleScale, 20, 20, 20);

// Red rule under masthead
fillRect(MARGIN, 95, PAGE_W, 3, 178, 34, 52);

// Dateline row
const dateText = "SUNDAY - 6 DECEMBER 2026";
const dateScale = 2;
const dateWidth = dateText.length * (5 * dateScale + 1 * dateScale);
const dateX = MARGIN + Math.floor((PAGE_W - dateWidth) / 2);
drawText(dateX, 105, dateText, dateScale, 20, 20, 20);

drawText(MARGIN + 10, 105, "ONE IMAGE", 2, 20, 20, 20);
const oneDayText = "ONE DAY";
const oneDayWidth = oneDayText.length * (5 * 2 + 1 * 2);
drawText(MARGIN + PAGE_W - 10 - oneDayWidth, 105, oneDayText, 2, 20, 20, 20);

// Thin rule under dateline
fillRect(MARGIN, 125, PAGE_W, 1, 20, 20, 20);

// 5. The Lead Story Block (top half, y: 135 to ~530)
// Kicker in red
drawText(MARGIN + 10, 140, "STRAIT OF HORMUZ", 2, 178, 34, 52);

// Headline (largest text on page, scale 4, wrapped)
const leadHeadline = "F-16 DOWN, TANKERS ABLAZE IN HORMUZ";
let nextY = drawTextWrapped(MARGIN + 10, 162, leadHeadline, 4, 20, 20, 32, 55, 4);

// Sub-headline
const leadSub = "EXPLOSIONS AND FIRES ABOARD FIVE OIL TANKERS AS TENSIONS SOAR IN THE GULF";
nextY = drawTextWrapped(MARGIN + 10, nextY + 4, leadSub, 2, 60, 60, 60, 55);

// Illustration to the right of headline text (x: 680 to 984, y: 140 to 380)
const illX = 660;
const illY = 140;
const illW = 324;
const illH = 220;

// Draw background box for illustration
fillRect(illX, illY, illW, illH, 238, 235, 226);
// Border around illustration (removed per instructions)

// Fighter-jet silhouette (Polygon) in ink black, red afterburner
// Jet side-profile silhouette: long fuselage running horizontally, pointed nose at right end, TWO visible swept wings (filled triangles jutting out below fuselage), tall vertical tail fin at left/rear end, small red afterburner triangle at very rear.
// Illustration area: x: 660 to 984, y: 140 to 360. Center around y: 220-240.
const jetFuselage: [number, number][] = [
  [710, 220],  // rear top
  [830, 220],  // canopy/mid top
  [910, 230],  // nose tip
  [830, 240],  // mid bottom
  [710, 240],  // rear bottom
];
fillPolygon(jetFuselage, 20, 20, 20);

// Vertical tail fin at the left/rear end (pointing up)
const tailFinPts: [number, number][] = [
  [710, 220],
  [730, 190],
  [760, 220],
];
fillPolygon(tailFinPts, 20, 20, 20);

// TWO swept wings clearly visible as filled triangles jutting out below fuselage
// Each wing at least 60 px long:
// Wing 1 (swept back-left / near side or angled): root from [780, 240] to [830, 240], tip at [740, 310] (length > 60px)
const wing1: [number, number][] = [
  [790, 235],
  [830, 235],
  [740, 310],
];
fillPolygon(wing1, 20, 20, 20);

// Wing 2 (swept back-right / other wing visible): root from [800, 240] to [850, 240], tip at [770, 320] (length > 60px)
const wing2: [number, number][] = [
  [800, 235],
  [840, 235],
  [770, 320],
];
fillPolygon(wing2, 20, 20, 20);

// Small red afterburner triangle at the very rear
const burnerPts: [number, number][] = [
  [710, 225],
  [695, 230],
  [710, 235],
];
fillPolygon(burnerPts, 178, 34, 52);

// 3 wavy sea lines below jet
const seaY1 = illY + 160;
const seaY2 = illY + 180;
const seaY3 = illY + 200;
for (let sx = illX + 20; sx < illX + illW - 20; sx += 24) {
  drawLine(sx, seaY1, sx + 12, seaY1 + 6, 20, 20, 20, 2);
  drawLine(sx + 12, seaY1 + 6, sx + 24, seaY1, 20, 20, 2);

  drawLine(sx + 6, seaY2, sx + 18, seaY2 + 6, 20, 20, 2);
  drawLine(sx + 18, seaY2 + 6, sx + 30, seaY2, 20, 20, 2);

  drawLine(sx, seaY3, sx + 12, seaY3 + 6, 20, 20, 2);
  drawLine(sx + 12, seaY3 + 6, sx + 24, seaY3, 20, 20, 2);
}

// Rescue ring floating on waves: hollow ring about 28 px across (radius ~14, inner radius ~8), in red or ink black
drawRing(illX + 240, seaY1 - 5, 8, 14, 178, 34, 52);

// Two short body lines in small text under lead story
const body1 = "A U.S. F-16 FIGHTER JET CRASHED OVER THE STRAIT OF HORMUZ ON SATURDAY.";
const body2 = "EXPLOSIONS AND FIRES BROKE OUT ABOARD FIVE OIL TANKERS IN THE STRAIT.";
let bodyY = Math.max(nextY + 10, illY + illH + 15);
bodyY = drawTextWrapped(MARGIN + 10, bodyY, body1, 1.5, 40, 40, 40, 65, 2);
bodyY = drawTextWrapped(MARGIN + 10, bodyY + 4, body2, 1.5, 40, 40, 40, 65, 2);

// Horizontal divider separator before panels
fillRect(MARGIN, bodyY + 10, PAGE_W, 2, 20, 20, 20);

// 6. Two rows of three panels in the lower half (y: ~530 to ~870)
const panelStartY = bodyY + 20;
const panelAreaH = 310;
const colW = Math.floor((PAGE_W - 20) / 3); // 3 panels per row with gap
const rowH = 145;

const panelsData = [
  // Row 1
  {
    label: "WASHINGTON",
    headline: "TRUMP DEFENDS FOREIGN POLICY",
    line: "REAGAN LIBRARY SPEECH AFTER ELECTION SETBACKS",
    col: 0, row: 0,
    icon: (px: number, py: number) => {
      // Podium / courthouse columns: 3 vertical rects + top/bottom bar
      fillRect(px + 10, py + 15, 6, 30, 20, 20, 20);
      fillRect(px + 22, py + 15, 6, 30, 20, 20, 20);
      fillRect(px + 34, py + 15, 6, 30, 20, 20, 20);
      fillRect(px + 6, py + 10, 38, 5, 20, 20, 20);
      fillRect(px + 6, py + 48, 38, 5, 20, 20, 20);
    }
  },
  {
    label: "TEXAS",
    headline: "FORT HOOD SHOOTER EXECUTED",
    line: "NIDAL HASAN PUT TO DEATH BY FIRING SQUAD",
    col: 1, row: 0,
    icon: (px: number, py: number) => {
      // Scales / cross
      fillRect(px + 23, py + 8, 4, 40, 20, 20, 20);
      fillRect(px + 10, py + 15, 30, 4, 20, 20, 20);
      // pans
      drawLine(px + 10, py + 15, px + 5, py + 32, 20, 20, 20, 1);
      drawLine(px + 10, py + 15, px + 15, py + 32, 20, 20, 20, 1);
      fillPolygon([[px + 2, py + 32], [px + 18, py + 32], [px + 10, py + 40]], 20, 20, 20);

      drawLine(px + 40, py + 15, px + 35, py + 32, 20, 20, 20, 1);
      drawLine(px + 40, py + 15, px + 45, py + 32, 20, 20, 20, 1);
      fillPolygon([[px + 32, py + 32], [px + 48, py + 32], [px + 40, py + 40]], 20, 20, 20);
    }
  },
  {
    label: "PAKISTAN",
    headline: "MINE HOSTAGES KILLED",
    line: "EIGHT DEAD AT REKO DIQ AS RESCUE ENDS",
    col: 2, row: 0,
    icon: (px: number, py: number) => {
      // Mountain peak triangle with pickaxe
      fillPolygon([[px + 8, py + 45], [px + 25, py + 12], [px + 42, py + 45]], 20, 20, 20);
      fillPolygon([[px + 20, py + 45], [px + 35, py + 20], [px + 48, py + 45]], 120, 120, 120);
      // snow cap
      fillPolygon([[px + 25, py + 12], [px + 21, py + 22], [px + 29, py + 22]], 245, 242, 235);
    }
  },
  // Row 2
  {
    label: "GAZA",
    headline: "FLOODS SWAMP TENT CAMPS",
    line: "HEALTH RISKS RISE FOR FAMILIES IN GAZA",
    col: 0, row: 1,
    icon: (px: number, py: number) => {
      // Waves / raindrops
      for (let rx = px + 8; rx < px + 42; rx += 10) {
        drawLine(rx, py + 15, rx + 4, py + 25, 178, 34, 52, 2);
        drawLine(rx + 6, py + 22, rx + 10, py + 32, 178, 34, 52, 2);
      }
      drawLine(px + 10, py + 38, px + 40, py + 38, 20, 20, 20, 2);
      drawLine(px + 15, py + 44, px + 35, py + 44, 20, 20, 20, 2);
    }
  },
  {
    label: "WHITE HOUSE",
    headline: "WALTZ NAMED PRESS SECRETARY",
    line: "UN AMBASSADOR TAKES PODIUM IN JANUARY",
    col: 1, row: 1,
    icon: (px: number, py: number) => {
      // Microphone on stand
      fillCircle(px + 25, py + 18, 7, 20, 20, 20);
      fillRect(px + 23, py + 25, 4, 18, 20, 20, 20);
      fillRect(px + 15, py + 43, 20, 4, 20, 20, 20);
    }
  },
  {
    label: "LONDON",
    headline: "CORGIS IN CHRISTMAS JUMPERS",
    line: "DOGS STROLL FOR LATE QUEEN ELIZABETH",
    col: 2, row: 1,
    icon: (px: number, py: number) => {
      // Small Christmas tree triangle stack + star
      fillPolygon([[px + 25, py + 10], [px + 15, py + 26], [px + 35, py + 26]], 34, 139, 34);
      fillPolygon([[px + 25, py + 20], [px + 11, py + 36], [px + 39, py + 36]], 34, 139, 34);
      fillPolygon([[px + 25, py + 30], [px + 8, py + 46], [px + 42, py + 46]], 34, 139, 34);
      fillRect(px + 23, py + 46, 4, 5, 120, 70, 40); // trunk
    }
  }
];

for (const p of panelsData) {
  const px = MARGIN + p.col * (colW + 10);
  const py = panelStartY + p.row * (rowH + 10);
  const pw = colW;
  const ph = rowH;

  // Panel background & border
  fillRect(px, py, pw, ph, 250, 248, 242);
  // thin black border
  drawLine(px, py, px + pw, py, 20, 20, 20, 1);
  drawLine(px, py + ph, px + pw, py + ph, 20, 20, 20, 1);
  drawLine(px, py, px, py + ph, 20, 20, 20, 1);
  drawLine(px + pw, py, px + pw, py + ph, 20, 20, 20, 1);

  // Red section label background & text
  const labelText = p.label;
  const labelScale = 1.2;
  const labelW = labelText.length * 6 * labelScale + 6;
  fillRect(px + 6, py + 6, labelW, 16, 178, 34, 52);
  drawText(px + 9, py + 9, labelText, 1, 245, 242, 235);

  // Headline inside panel (wrapped, bold)
  const headEndY = drawTextWrapped(px + 8, py + 28, p.headline, 1.5, 20, 20, 20, Math.floor((pw - 16) / 9), 2);

  // Grey-dark line of text
  drawTextWrapped(px + 8, headEndY + 4, p.line, 1, 80, 80, 80, Math.floor((pw - 16) / 6), 2);

  // Tiny flat icon in bottom right of panel
  p.icon(px + pw - 55, py + ph - 55);
}

// 7. Footer / Bottom Section (y: ~880 to 1000)
const footerTop = panelStartY + 2 * (rowH + 10) + 5;

// Above the band: small centred line
const finalLeadText = "AND FINALLY: VIETNAM RAIL RESCUE GETS OLD FRIENDS BACK ON TRACK";
const finalLeadScale = 1.2;
const finalLeadW = finalLeadText.length * (5 * finalLeadScale + 1 * finalLeadScale);
const finalLeadX = MARGIN + Math.floor((PAGE_W - finalLeadW) / 2);
drawText(finalLeadX, footerTop, finalLeadLeadCheck(finalLeadText), finalLeadScale, 20, 20, 20);

function finalLeadLeadCheck(s: string) { return s; }

// Black band across bottom
const bandY = footerTop + 22;
const bandH = 65;
fillRect(MARGIN, bandY, PAGE_W, bandH, 20, 20, 20);

// Two centered white lines inside black band
const line1Text = "INDIA AND CANADA REVIEW TRADE PACT TALKS / KIM TO VISIT CHINA";
const line2Text = "1.5 MILLION DISPLACED IN HAITI, UN SAYS / HENNA NAMED UNESCO HERITAGE";
const bandTextScale = 1.3;

const l1W = line1Text.length * (5 * bandTextScale + 1 * bandTextScale);
const l1X = MARGIN + Math.floor((PAGE_W - l1W) / 2);
drawText(l1X, bandY + 10, line1Text, bandTextScale, 245, 242, 235);

const l2W = line2Text.length * (5 * bandTextScale + 1 * bandTextScale);
const l2X = MARGIN + Math.floor((PAGE_W - l2W) / 2);
drawText(l2X, bandY + 36, line2Text, bandTextScale, 245, 242, 235);

// 8. PNG Encoding and Writing
function computeCrc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeChunk(type: string, data: Uint8Array): Uint8Array {
  const len = data.length;
  const chunk = new Uint8Array(12 + len);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, len);
  
  // type
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);

  chunk.set(data, 8);

  const crcTypeAndData = new Uint8Array(4 + len);
  crcTypeAndData[0] = chunk[4];
  crcTypeAndData[1] = chunk[5];
  crcTypeAndData[2] = chunk[6];
  crcTypeAndData[3] = chunk[7];
  crcTypeAndData.set(data, 4);

  const crc = computeCrc32(crcTypeAndData);
  view.setUint32(8 + len, crc);

  return chunk;
}

// Build filtered scanlines (filter byte 0 per row)
const scanlineLen = 1 + WIDTH * 4;
const rawScanlines = new Uint8Array(HEIGHT * scanlineLen);
for (let y = 0; y < HEIGHT; y++) {
  const rowOffset = y * scanlineLen;
  rawScanlines[rowOffset] = 0; // filter type 0 (None)
  const srcOffset = y * WIDTH * 4;
  rawScanlines.set(rgba.subarray(srcOffset, srcOffset + WIDTH * 4), rowOffset + 1);
}

const compressed = deflateSync(rawScanlines, { level: 9 });

// PNG Signature
const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// IHDR Chunk
const ihdrData = new Uint8Array(13);
const ihdrView = new DataView(ihdrData.buffer);
ihdrView.setUint32(0, WIDTH);
ihdrView.setUint32(4, HEIGHT);
ihdrData[8] = 8; // bit depth
ihdrData[9] = 6; // color type RGBA
ihdrData[10] = 0; // compression
ihdrData[11] = 0; // filter
ihdrData[12] = 0; // interlace
const ihdrChunk = writeChunk('IHDR', ihdrData);

// IDAT Chunk
const idatChunk = writeChunk('IDAT', compressed);

// IEND Chunk
const iendChunk = writeChunk('IEND', new Uint8Array(0));

// Combine all parts
const pngTotalLen = signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length;
const pngBuffer = new Uint8Array(pngTotalLen);
let offset = 0;
pngBuffer.set(signature, offset); offset += signature.length;
pngBuffer.set(ihdrChunk, offset); offset += ihdrChunk.length;
pngBuffer.set(idatChunk, offset); offset += idatChunk.length;
pngBuffer.set(iendChunk, offset);

// Determine output directory
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir, { recursive: true });
}
const outputPath = path.join(outputDir, 'entry.png');
fs.writeFileSync(outputPath, pngBuffer);

const stats = fs.statSync(outputPath);
console.log(`PNG successfully written to ${outputPath} (${stats.size} bytes)`);
