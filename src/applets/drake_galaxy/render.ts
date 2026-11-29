import { setLogicalTransform } from "../../core/canvasScale";
import { drawGlow } from "../../core/glowSprites";
import { classifyStar, DISK_RADIUS, DISK_Y_SCALE, GALAXY_CX, GALAXY_CY, ghzEdges, stageRank } from "./sim";
import { DrakeSnapshot, DrakeStage } from "./types";

/**
 * Colours per stage; the readouts reuse `fill` as the colour key. Stars are drawn as light:
 * `hex` tints a soft glow sprite, `radius` is the glow's core size.
 */
export const STAGE_STYLE: Record<DrakeStage, { fill: string; hex: string; radius: number }> = {
  star: { fill: "rgba(220, 225, 240, 0.6)", hex: "#dfe6ff", radius: 1.2 },
  planets: { fill: "rgba(240, 228, 190, 0.85)", hex: "#f3e1b0", radius: 1.4 },
  habitable: { fill: "rgba(110, 185, 255, 0.95)", hex: "#6eb9ff", radius: 2 },
  life: { fill: "rgba(80, 235, 215, 0.96)", hex: "#50ebd7", radius: 2.3 },
  intelligent: { fill: "rgba(85, 230, 125, 0.96)", hex: "#55e67d", radius: 2.6 },
  communicating: { fill: "rgba(55, 255, 145, 0.98)", hex: "#37ff91", radius: 2.9 },
  active: { fill: "rgba(190, 255, 145, 1)", hex: "#beff91", radius: 3.3 }
};

/** Outline of the hostile central bulge. */
export const BULGE_COLOR = "rgba(255, 170, 110, 0.95)";
/** Warm light of old bulge stars. */
const BULGE_STAR = "#ffc48f";

const OUTLINE = "rgba(0, 0, 0, 0.85)";

function fillTextOutlined(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, lineWidth = 3.2): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = OUTLINE;
  ctx.strokeText(text, x, y);
  ctx.fillText(text, x, y);
  ctx.restore();
}

/** Deterministic background stars: [x, y, size, brightness]. */
const SKY = Array.from({ length: 260 }, (_, i) => {
  const h = (n: number): number => {
    const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  return [h(1) * 900, h(2) * 620, 0.4 + 1.2 * h(3) ** 3, 0.15 + 0.5 * h(4)] as const;
});

function drawBackground(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const g = ctx.createRadialGradient(GALAXY_CX, GALAXY_CY, 20, GALAXY_CX, GALAXY_CY, 520);
  g.addColorStop(0, "#121a30");
  g.addColorStop(0.45, "#090e1c");
  g.addColorStop(1, "#03050a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  for (const [x, y, r, a] of SKY) {
    ctx.globalAlpha = a;
    ctx.fillStyle = "#cdd8ff";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGalaxyImage(ctx: CanvasRenderingContext2D, image: HTMLImageElement): void {
  const rx = DISK_RADIUS;
  const ry = DISK_RADIUS * DISK_Y_SCALE;
  ctx.save();
  // Feather the image's edge into the sky with a radial mask.
  ctx.beginPath();
  ctx.ellipse(GALAXY_CX, GALAXY_CY, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalCompositeOperation = "screen";
  ctx.globalAlpha = 0.42;
  ctx.drawImage(image, GALAXY_CX - rx, GALAXY_CY - ry, rx * 2, ry * 2);
  ctx.restore();
}

/** Soft disk light under the stars, and the warm glow of the bulge. */
function drawGalaxyGlow(ctx: CanvasRenderingContext2D, bulgeRadius: number, softDisk: boolean): void {
  ctx.save();
  ctx.translate(GALAXY_CX, GALAXY_CY);
  ctx.scale(1, DISK_Y_SCALE);
  if (softDisk) {
    const disk = ctx.createRadialGradient(0, 0, 10, 0, 0, DISK_RADIUS * 1.1);
    disk.addColorStop(0, "rgba(255, 220, 170, 0.22)");
    disk.addColorStop(0.3, "rgba(150, 170, 230, 0.1)");
    disk.addColorStop(1, "rgba(80, 110, 200, 0)");
    ctx.fillStyle = disk;
    ctx.beginPath();
    ctx.arc(0, 0, DISK_RADIUS * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }
  const bulge = ctx.createRadialGradient(0, 0, 0, 0, 0, bulgeRadius * 1.5);
  bulge.addColorStop(0, "rgba(255, 236, 200, 0.75)");
  bulge.addColorStop(0.3, "rgba(255, 190, 120, 0.4)");
  bulge.addColorStop(0.7, "rgba(230, 120, 70, 0.12)");
  bulge.addColorStop(1, "rgba(200, 80, 50, 0)");
  ctx.fillStyle = bulge;
  ctx.beginPath();
  ctx.arc(0, 0, bulgeRadius * 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBulgeEdge(ctx: CanvasRenderingContext2D, bulgeRadius: number): void {
  ctx.save();
  ctx.setLineDash([3, 6]);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "rgba(255, 170, 110, 0.7)";
  ctx.beginPath();
  ctx.ellipse(GALAXY_CX, GALAXY_CY, bulgeRadius, bulgeRadius * DISK_Y_SCALE, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Sergio's secret factor: today's galactic habitable zone, a gold ring around the Sun's distance. */
function drawHabitableZone(ctx: CanvasRenderingContext2D, early: number): void {
  if (early <= 0.01) {
    return;
  }
  const { inner, outer } = ghzEdges(early);
  ctx.save();
  ctx.translate(GALAXY_CX, GALAXY_CY);
  ctx.scale(1, DISK_Y_SCALE);
  if (inner >= 1) {
    // The harsh inner galaxy: fast star formation, frequent supernovae and radiation.
    const harsh = ctx.createRadialGradient(0, 0, 0, 0, 0, inner);
    harsh.addColorStop(0, `rgba(255, 120, 70, ${0.22 * early})`);
    harsh.addColorStop(0.85, `rgba(255, 110, 60, ${0.14 * early})`);
    harsh.addColorStop(1, "rgba(255, 110, 60, 0)");
    ctx.fillStyle = harsh;
    ctx.beginPath();
    ctx.arc(0, 0, inner, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(255, 210, 110, ${0.08 * early})`;
  ctx.beginPath();
  ctx.arc(0, 0, outer, 0, Math.PI * 2);
  if (inner >= 1) {
    ctx.arc(0, 0, inner, 0, Math.PI * 2, true);
  }
  ctx.fill("evenodd");
  ctx.restore();
  ctx.save();
  ctx.setLineDash([2, 6]);
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = `rgba(255, 210, 110, ${0.35 + 0.5 * early})`;
  for (const r of inner >= 1 ? [inner, outer] : [outer]) {
    ctx.beginPath();
    ctx.ellipse(GALAXY_CX, GALAXY_CY, r, r * DISK_Y_SCALE, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.fillStyle = `rgba(255, 220, 140, ${0.5 + 0.5 * early})`;
  fillTextOutlined(ctx, "Habitable zone today", GALAXY_CX, GALAXY_CY - outer * DISK_Y_SCALE - 4, 3.2);
  if (early > 0.3) {
    ctx.font = "600 11px system-ui, sans-serif";
    ctx.textBaseline = "top";
    ctx.fillStyle = `rgba(255, 160, 120, ${early})`;
    fillTextOutlined(ctx, "too harsh: star formation, supernovae", GALAXY_CX, GALAXY_CY + inner * DISK_Y_SCALE - 30, 3.2);
    ctx.fillStyle = `rgba(200, 210, 235, ${0.8 * early})`;
    fillTextOutlined(ctx, "too few heavy elements yet", GALAXY_CX, GALAXY_CY + outer * DISK_Y_SCALE + 6, 3.2);
  }
}

function drawEarth(ctx: CanvasRenderingContext2D, snapshot: DrakeSnapshot): void {
  const { earth, time, detectRadius } = snapshot;
  const pulse = 0.65 + 0.35 * Math.sin(time * 2.4);
  const ry = detectRadius * DISK_Y_SCALE;

  // Detection horizon: a soft lens of light around Earth, with a fine dashed rim.
  ctx.save();
  ctx.translate(earth.x, earth.y);
  ctx.scale(1, DISK_Y_SCALE);
  const lens = ctx.createRadialGradient(0, 0, 0, 0, 0, detectRadius);
  lens.addColorStop(0, "rgba(120, 200, 255, 0.02)");
  lens.addColorStop(0.8, "rgba(120, 200, 255, 0.06)");
  lens.addColorStop(1, "rgba(140, 215, 255, 0.22)");
  ctx.fillStyle = lens;
  ctx.beginPath();
  ctx.arc(0, 0, detectRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.setLineDash([5, 6]);
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = "rgba(160, 225, 255, 1)";
  ctx.beginPath();
  ctx.ellipse(earth.x, earth.y, detectRadius, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  drawGlow(ctx, "#5db7ff", earth.x, earth.y, 16 + 3 * pulse, 0.55 + 0.3 * pulse);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = `rgba(170, 225, 255, ${0.5 + 0.4 * pulse})`;
  ctx.beginPath();
  ctx.arc(earth.x, earth.y, 10 + pulse * 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#5db7ff";
  ctx.beginPath();
  ctx.arc(earth.x, earth.y, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3f9a57";
  ctx.beginPath();
  ctx.arc(earth.x - 1.1, earth.y - 0.4, 1.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.fillStyle = "rgba(235, 245, 255, 1)";
  fillTextOutlined(ctx, "Earth (Sun)", earth.x + 14, earth.y - 1, 3.6);
  ctx.font = "500 11px system-ui, sans-serif";
  ctx.fillStyle = "rgba(200, 225, 255, 0.95)";
  fillTextOutlined(ctx, "detection horizon · drag me", earth.x + 14, earth.y + 14, 3.2);
  ctx.restore();
}

/** Intelligent and beyond: drawn brighter, since they are rare and the point of the map. */
function rank4(stage: DrakeStage): boolean {
  return stageRank(stage) >= 4;
}

export function renderDrakeGalaxy(
  ctx: CanvasRenderingContext2D,
  snapshot: DrakeSnapshot,
  options: { dimBelowHighlight: boolean; twinkle: boolean }
): void {
  const { width, height, stars, factors, highlightStage, time, bulgeRadius, zoom, earth, layoutMode, galaxyImage } = snapshot;
  // The backing store is at device resolution; draw in logical units.
  setLogicalTransform(ctx, width);
  ctx.clearRect(0, 0, width, height);
  drawBackground(ctx, width, height);

  // Zoom about Earth so the detection horizon stays centered on screen.
  ctx.save();
  ctx.translate(earth.x, earth.y);
  ctx.scale(zoom, zoom);
  ctx.translate(-earth.x, -earth.y);

  const useImage = layoutMode === "image" && galaxyImage !== null;
  if (useImage && galaxyImage) {
    drawGalaxyImage(ctx, galaxyImage);
  }
  drawGalaxyGlow(ctx, bulgeRadius, !useImage);

  const minRank = options.dimBelowHighlight ? stageRank(highlightStage) : 0;
  // Stars shrink less than the map when zoomed, so a zoomed view stays a field of points.
  const size = 1 / Math.sqrt(zoom);

  // Light layer: every star is a glow; overlapping glows add up, so dense arms shine.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const worlds: { x: number; y: number; stage: DrakeStage; alpha: number }[] = [];
  for (const star of stars) {
    let stage = classifyStar(star, factors, bulgeRadius);
    let rank = stageRank(stage);
    if (options.dimBelowHighlight && rank < minRank) {
      stage = "star";
      rank = 0;
    }
    const inBulge = star.radius <= bulgeRadius;
    let alpha = 0.35 + 0.5 * star.brightness;
    if (options.twinkle && rank >= 5) {
      alpha *= 0.7 + 0.3 * Math.sin(time * 3.2 + star.phase);
    }
    if (rank < 2) {
      const style = STAGE_STYLE[stage];
      const hex = inBulge ? BULGE_STAR : style.hex;
      drawGlow(ctx, hex, star.x, star.y, style.radius * 2.2 * size, alpha * (rank === 0 ? 0.2 : 0.28), 0.25);
    } else {
      const style = STAGE_STYLE[stage];
      drawGlow(ctx, style.hex, star.x, star.y, style.radius * (rank >= 4 ? 4 : 2.6) * size, alpha * (rank >= 4 ? 0.7 : 0.32), 0.25);
      worlds.push({ x: star.x, y: star.y, stage, alpha });
    }
  }
  ctx.restore();

  // Crisp cores on top, so each world reads as a point of its stage's colour.
  for (const w of worlds) {
    const style = STAGE_STYLE[w.stage];
    ctx.globalAlpha = Math.min(1, (rank4(w.stage) ? 0.5 : 0.25) + 0.6 * w.alpha);
    ctx.fillStyle = style.hex;
    ctx.beginPath();
    ctx.arc(w.x, w.y, style.radius * 0.55 * size, 0, Math.PI * 2);
    ctx.fill();
    if (w.stage === "active") {
      // A ring that breathes: a world on the air right now.
      const breathe = options.twinkle ? 0.5 + 0.5 * Math.sin(time * 2.2 + w.x) : 0.6;
      ctx.globalAlpha = 0.35 + 0.45 * breathe;
      ctx.strokeStyle = style.hex;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(w.x, w.y, (style.radius + 2.5 + 2 * breathe) * size, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  drawBulgeEdge(ctx, bulgeRadius);
  drawHabitableZone(ctx, factors.early ?? 0);
  drawEarth(ctx, snapshot);
  ctx.restore();

  // A gentle vignette frames the galaxy.
  const v = ctx.createRadialGradient(width / 2, height / 2, height * 0.45, width / 2, height / 2, width * 0.7);
  v.addColorStop(0, "rgba(0, 0, 0, 0)");
  v.addColorStop(1, "rgba(0, 0, 0, 0.45)");
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, width, height);
  // The colour key, Classic Drake N and the map counts are shown in the stage readouts.
}
