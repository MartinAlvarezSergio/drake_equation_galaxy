import { setLogicalTransform } from "../../core/canvasScale";
import { DetectablePdf } from "./types";

/** Logical size of the plot; it sits in the stage's bottom-right inset (CSS width = logical width). */
export const DETECT_PLOT_W = 300;
export const DETECT_PLOT_H = 236;

const PAD_X = 8;
const PAD_T = 4;

const CATEGORY_COLORS: Record<string, string> = {
  habitable: "rgba(110, 185, 255, 0.88)",
  life: "rgba(80, 235, 215, 0.88)",
  intelligent: "rgba(85, 230, 125, 0.88)",
  communicating: "rgba(55, 255, 145, 0.88)",
  active: "rgba(190, 255, 145, 0.95)"
};

const TITLE = "rgba(225, 232, 245, 0.95)";
const SUB = "rgba(170, 185, 210, 0.8)";
const FONT_TITLE = "600 12px system-ui, sans-serif";
const FONT_SUB = "500 10px system-ui, sans-serif";

/**
 * Two-panel teaching plot, drawn in logical units on a transparent background
 * (the stage inset card provides the surface):
 * 1) Category PDF of Drake stages inside the Earth detection horizon
 * 2) Radial distance PDF of detectable (habitable+) worlds from Earth
 */
export function renderDetectablePdfPlot(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: DetectablePdf
): void {
  setLogicalTransform(ctx, width);
  ctx.clearRect(0, 0, width, height);

  const plotW = width - PAD_X * 2;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  // Panel 1: stage fractions among stars inside the horizon.
  ctx.fillStyle = TITLE;
  ctx.font = FONT_TITLE;
  ctx.fillText("Detectable-stage PDF within horizon", PAD_X, PAD_T);
  ctx.fillStyle = SUB;
  ctx.font = FONT_SUB;
  ctx.fillText(
    `${data.starsInHorizon.toLocaleString()} stars inside r ≤ ${Math.round(data.detectRadius)} px from Earth`,
    PAD_X,
    PAD_T + 16
  );

  const categories = data.categories;
  const nCat = categories.length;
  const denom = Math.max(1, data.starsInHorizon);
  let maxPdf = 0;
  for (const c of categories) {
    maxPdf = Math.max(maxPdf, c.count / denom);
  }
  if (maxPdf < 1e-12) {
    maxPdf = 1;
  }

  // Leave room above the tallest bar for its count label.
  const barTop = PAD_T + 46;
  const barH = 44;
  const gapX = 6;
  const barW = (plotW - gapX * (nCat - 1)) / Math.max(1, nCat);

  for (let i = 0; i < nCat; i += 1) {
    const c = categories[i];
    const pdf = c.count / denom;
    const bh = (pdf / maxPdf) * barH;
    const x = PAD_X + i * (barW + gapX);
    const y = barTop + barH - bh;

    ctx.fillStyle = "rgba(60, 78, 110, 0.4)";
    ctx.fillRect(x, barTop, barW, barH);

    ctx.fillStyle = CATEGORY_COLORS[c.id] ?? "rgba(160, 190, 255, 0.8)";
    ctx.fillRect(x, y, barW, Math.max(bh, pdf > 0 ? 2 : 0));

    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(230, 236, 248, 0.95)";
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.fillText(String(c.count), x + barW / 2, y - 13);

    ctx.fillStyle = "rgba(190, 202, 222, 0.9)";
    ctx.font = FONT_SUB;
    ctx.fillText(c.label, x + barW / 2, barTop + barH + 3);

    ctx.fillStyle = "rgba(160, 178, 202, 0.8)";
    ctx.font = "500 9px system-ui, sans-serif";
    ctx.fillText(`${(pdf * 100).toFixed(2)}%`, x + barW / 2, barTop + barH + 15);
  }

  // Panel 2: radial distance PDF of habitable+ worlds inside the horizon.
  const histTop = barTop + barH + 34;
  ctx.textAlign = "left";
  ctx.fillStyle = TITLE;
  ctx.font = FONT_TITLE;
  ctx.fillText("PDF of distance from Earth (habitable+)", PAD_X, histTop);

  const habitablePlus = categories.find((c) => c.id === "habitable")?.count ?? 0;
  const binTotal = data.radialBins.reduce((a, b) => a + b, 0);
  ctx.fillStyle = SUB;
  ctx.font = FONT_SUB;
  ctx.fillText(
    `${habitablePlus.toLocaleString()} habitable+ · ${binTotal.toLocaleString()} in histogram`,
    PAD_X,
    histTop + 16
  );

  const histBodyTop = histTop + 32;
  const axisY = height - 13;
  const histBodyH = axisY - 4 - histBodyTop;
  const nBins = data.radialBins.length;

  if (binTotal === 0 || nBins === 0) {
    ctx.fillStyle = "rgba(170, 185, 210, 0.8)";
    ctx.font = "500 11px system-ui, sans-serif";
    ctx.fillText("No habitable worlds inside the detection horizon yet.", PAD_X, histBodyTop + 14);
    return;
  }

  let maxRadialPdf = 0;
  for (const count of data.radialBins) {
    maxRadialPdf = Math.max(maxRadialPdf, count / binTotal);
  }
  if (maxRadialPdf < 1e-12) {
    maxRadialPdf = 1;
  }

  ctx.strokeStyle = "rgba(110, 140, 190, 0.28)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 2; i += 1) {
    const ly = histBodyTop + (i / 2) * histBodyH;
    ctx.beginPath();
    ctx.moveTo(PAD_X, ly);
    ctx.lineTo(PAD_X + plotW, ly);
    ctx.stroke();
  }

  const binGap = 1;
  const bw = (plotW - binGap * (nBins - 1)) / nBins;
  for (let i = 0; i < nBins; i += 1) {
    const pdf = data.radialBins[i] / binTotal;
    const bh = (pdf / maxRadialPdf) * histBodyH * 0.92;
    const x = PAD_X + i * (bw + binGap);
    const y = histBodyTop + histBodyH - bh;
    ctx.fillStyle = "rgba(110, 185, 255, 0.78)";
    ctx.fillRect(x, y, bw, bh);
  }

  ctx.fillStyle = SUB;
  ctx.font = FONT_SUB;
  ctx.textAlign = "left";
  ctx.fillText("0", PAD_X, axisY);
  ctx.textAlign = "right";
  ctx.fillText(`r_detect = ${Math.round(data.detectRadius)}`, PAD_X + plotW, axisY);
  ctx.textAlign = "center";
  ctx.fillText("distance from Earth →", PAD_X + plotW / 2, axisY);
}
