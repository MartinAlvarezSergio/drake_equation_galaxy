/**
 * One saved snapshot of the applet's settings, kept in this browser's local storage, so a class can
 * set up a scenario, save it, play around, and come back to it.
 */

import { FACTOR_META, STAGE_LABELS } from "./factors";
import {
  MAX_ARM_TIGHTNESS,
  MAX_BULGE_RADIUS,
  MAX_DETECT_RADIUS,
  MAX_ZOOM,
  MIN_ARM_TIGHTNESS,
  MIN_BULGE_RADIUS,
  MIN_DETECT_RADIUS,
  MIN_ZOOM
} from "./sim";
import type { DrakeFactors, DrakeLayoutMode, DrakeStage } from "./types";

export type DrakeSettings = {
  factors: DrakeFactors;
  moon: boolean;
  starCount: number;
  bulgeRadius: number;
  zoom: number;
  detectRadius: number;
  armTightness: number;
  layoutMode: DrakeLayoutMode;
  highlightStage: DrakeStage;
  dimBelow: boolean;
  twinkle: boolean;
  plotView: "detectable" | "spread";
  /** Earth's spot on the map (logical map coordinates). */
  earth: { x: number; y: number };
  /** The galaxy's random seed, so the same stars come back. */
  seed: number;
  /** When it was saved (ms since 1970). */
  savedAt: number;
};

export const SETTINGS_KEY = "drake-galaxy:saved-settings:v1";

const MAP_W = 900;
const MAP_H = 620;

const num = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null;

/** Check and clamp settings read back from storage; null if anything essential is missing or wrong. */
export function parseSettings(raw: unknown): DrakeSettings | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const r = raw as Record<string, unknown>;
  const f = r.factors as Record<string, unknown> | undefined;
  if (!f || typeof f !== "object") {
    return null;
  }
  const factors = {} as DrakeFactors;
  for (const meta of FACTOR_META) {
    const v = num(f[meta.key], meta.min, meta.max);
    if (v === null) {
      return null;
    }
    factors[meta.key] = v;
  }
  factors.early = num(f.early, 0, 1) ?? 0;

  const earth = r.earth as Record<string, unknown> | undefined;
  const starCount = num(r.starCount, 2000, 16000);
  const bulgeRadius = num(r.bulgeRadius, MIN_BULGE_RADIUS, MAX_BULGE_RADIUS);
  const zoom = num(r.zoom, MIN_ZOOM, MAX_ZOOM);
  const detectRadius = num(r.detectRadius, MIN_DETECT_RADIUS, MAX_DETECT_RADIUS);
  const armTightness = num(r.armTightness, MIN_ARM_TIGHTNESS, MAX_ARM_TIGHTNESS);
  const ex = num(earth?.x, 8, MAP_W - 8);
  const ey = num(earth?.y, 8, MAP_H - 8);
  const seed = typeof r.seed === "number" && Number.isInteger(r.seed) ? r.seed : null;
  if (
    starCount === null ||
    bulgeRadius === null ||
    zoom === null ||
    detectRadius === null ||
    armTightness === null ||
    ex === null ||
    ey === null ||
    seed === null
  ) {
    return null;
  }
  const stage = r.highlightStage;
  return {
    factors,
    moon: r.moon === true,
    starCount: Math.round(starCount / 500) * 500,
    bulgeRadius,
    zoom,
    detectRadius,
    armTightness,
    layoutMode: r.layoutMode === "procedural" ? "procedural" : "image",
    highlightStage: typeof stage === "string" && stage in STAGE_LABELS ? (stage as DrakeStage) : "active",
    dimBelow: r.dimBelow === true,
    twinkle: r.twinkle !== false,
    plotView: r.plotView === "spread" ? "spread" : "detectable",
    earth: { x: ex, y: ey },
    seed,
    savedAt: num(r.savedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0
  };
}

/** The saved settings, or null if there are none (or storage is blocked, as in some private windows). */
export function readSavedSettings(): DrakeSettings | null {
  try {
    const text = window.localStorage.getItem(SETTINGS_KEY);
    return text ? parseSettings(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

/** Save the settings; false if the browser would not let us. */
export function writeSavedSettings(settings: DrakeSettings): boolean {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
