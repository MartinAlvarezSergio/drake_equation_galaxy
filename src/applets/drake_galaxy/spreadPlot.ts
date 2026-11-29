import { setLogicalTransform } from "../../core/canvasScale";
import { DETECT_PLOT_H, DETECT_PLOT_W } from "./detectPdfPlot";
import { Spread } from "./uncertainty";

const TITLE = "rgba(225, 232, 245, 0.95)";
const SUB = "rgba(170, 185, 210, 0.85)";
const WITH = "rgba(255, 196, 110, 0.85)";
const WITHOUT = "rgba(110, 185, 255, 0.8)";

/** N as a plain number for axis ticks: 0.001, 1, 1,000, 10⁶. */
function tick(power: number): string {
  if (power >= -3 && power <= 4) {
    return (10 ** power).toLocaleString("en-US", { maximumFractionDigits: 3 });
  }
  const sup = String(power).replace(/[-0-9]/g, (c) => "⁻⁰¹²³⁴⁵⁶⁷⁸⁹"["-0123456789".indexOf(c)]);
  return `10${sup}`;
}

function fmtN(n: number): string {
  if (n >= 1e5 || n < 1e-3) {
    return tick(Math.round(Math.log10(n))).replace(/^10/, "~10");
  }
  return n >= 10 ? Math.round(n).toLocaleString("en-US") : n.toPrecision(2);
}

/**
 * Histogram of log₁₀ N over many plausible draws of the factors. With the extra term on, the
 * classic seven-term spread is drawn behind it as an outline, so the widening shows directly.
 */
export function renderSpreadPlot(ctx: CanvasRenderingContext2D, classic: Spread, current: Spread | null): void {
  const width = DETECT_PLOT_W;
  const height = DETECT_PLOT_H;
  setLogicalTransform(ctx, width);
  ctx.clearRect(0, 0, width, height);
  const shown = current ?? classic;

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = TITLE;
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.fillText("How sure is N?", 8, 4);
  ctx.fillStyle = SUB;
  ctx.font = "500 10px system-ui, sans-serif";
  ctx.fillText(`90% of plausible draws: N from ${fmtN(shown.low)} to ${fmtN(shown.high)}`, 8, 20);

  const all = current ? [...classic.logN, ...current.logN] : classic.logN;
  const lo = Math.floor(all[0] ?? 0);
  const hi = Math.ceil(all.reduce((m, v) => Math.max(m, v), -Infinity));
  const left = 10;
  const right = width - 10;
  const top = 44;
  const bottom = height - 58;
  const bins = 36;
  const binOf = (v: number): number => Math.min(bins - 1, Math.max(0, Math.floor(((v - lo) / Math.max(1, hi - lo)) * bins)));
  const hist = (s: Spread): number[] => {
    const h = new Array<number>(bins).fill(0);
    s.logN.forEach((v) => (h[binOf(v)] += 1));
    return h;
  };
  const hc = hist(classic);
  const hs = current ? hist(current) : null;
  const peak = Math.max(...hc, ...(hs ?? [0]));
  const bw = (right - left) / bins;
  const x = (logN: number): number => left + ((logN - lo) / Math.max(1, hi - lo)) * (right - left);

  // "Just us": N = 1.
  if (lo < 0 && hi > 0) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x(0), top);
    ctx.lineTo(x(0), bottom);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const bars = (h: number[], fill: string | null, stroke: string | null): void => {
    h.forEach((count, i) => {
      const bh = (count / peak) * (bottom - top);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fillRect(left + i * bw + 0.5, bottom - bh, bw - 1, bh);
      }
      if (stroke && bh > 0) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 1.2;
        ctx.strokeRect(left + i * bw + 0.5, bottom - bh, bw - 1, bh);
      }
    });
  };
  if (hs) {
    bars(hs, WITH, null);
    bars(hc, null, WITHOUT);
  } else {
    bars(hc, WITHOUT, null);
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.3)";
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(right, bottom);
  ctx.stroke();
  ctx.fillStyle = SUB;
  ctx.font = "500 9px system-ui, sans-serif";
  ctx.textAlign = "center";
  const step = Math.max(1, Math.ceil((hi - lo) / 6));
  for (let p = lo; p <= hi; p += step) {
    ctx.fillText(tick(p), x(p), bottom + 3);
  }
  ctx.fillText("N, civilisations we could hear now (log scale)", (left + right) / 2, bottom + 15);

  ctx.textAlign = "left";
  ctx.font = "600 10px system-ui, sans-serif";
  ctx.fillStyle = WITHOUT;
  ctx.fillText(`7 terms: spread of ${classic.decades.toFixed(1)} powers of ten`, 8, height - 28);
  if (current) {
    ctx.fillStyle = WITH;
    ctx.fillText(`8 terms: spread of ${current.decades.toFixed(1)} powers of ten`, 8, height - 14);
  } else {
    ctx.fillStyle = SUB;
    ctx.font = "500 10px system-ui, sans-serif";
    ctx.fillText("Add the moon term to see what one more factor does.", 8, height - 14);
  }
}
