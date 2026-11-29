/**
 * Scale the map up to a whole Milky Way: expected numbers at each Drake stage, in the galaxy and
 * inside Earth's detection horizon. The map sample sets only the shares of stars inside the
 * horizon and outside the hostile bulge; the factors set everything else.
 */

import { activeProbability, habitableProbability } from "./factors";
import { DISK_RADIUS, EARTH_RADIUS_FRAC, oldEnoughForMinds } from "./sim";
import { DrakeCounts, DrakeFactors, DrakeStage, DetectablePdf } from "./types";

/** Stars in the Milky Way: about 100 billion (estimates run from 100 to 400 billion). */
export const MILKY_WAY_STARS = 1e11;
/** The Sun is about 26,000 light-years from the galaxy's centre: that sets the map's scale. */
export const LY_PER_MAP_UNIT = 26_000 / (DISK_RADIUS * EARTH_RADIUS_FRAC);

export const TOTAL_STAGES: DrakeStage[] = ["star", "planets", "habitable", "life", "intelligent", "communicating", "active"];

export type StageTotal = { stage: DrakeStage; galaxy: number; detectable: number };

export function galaxyTotals(f: DrakeFactors, counts: DrakeCounts, detectable: DetectablePdf): StageTotal[] {
  const sample = Math.max(1, counts.stars);
  // Stars that could host a habitable world: outside the bulge, and (with the secret factor) in the ring.
  const capable = counts.habitableCapable / sample;
  const inHorizon = detectable.starsInHorizon / sample;
  const capableInHorizon = detectable.habitableCapableInHorizon / sample;
  // Chance of getting this far, for a star that could host a habitable world, stage by stage.
  const hab = f.fP * habitableProbability(f.nE);
  const minds = f.fI * oldEnoughForMinds(f.early ?? 0);
  const reach: Record<DrakeStage, number> = {
    star: 1,
    planets: f.fP,
    habitable: hab,
    life: hab * f.fL,
    intelligent: hab * f.fL * minds,
    communicating: hab * f.fL * minds * f.fC,
    active: hab * f.fL * minds * f.fC * activeProbability(f.L)
  };
  return TOTAL_STAGES.map((stage) => {
    // Stars and planets are found everywhere; the later stages only where a habitable world can be.
    const early = stage === "star" || stage === "planets";
    const galaxyShare = early ? 1 : capable;
    const horizonShare = early ? inHorizon : capableInHorizon;
    return {
      stage,
      galaxy: MILKY_WAY_STARS * galaxyShare * reach[stage],
      detectable: MILKY_WAY_STARS * horizonShare * reach[stage]
    };
  });
}

export type Verdict = { kind: "detected" | "hidden" | "alone"; title: string; stage: DrakeStage; total: StageTotal };

/**
 * The banner: judged on the focus stage, or on "life" if the focus is an earlier stage (stars,
 * planets and habitable worlds are not life).
 */
export function verdictFor(totals: StageTotal[], focus: DrakeStage): Verdict {
  const order = TOTAL_STAGES.indexOf(focus);
  const stage = order < TOTAL_STAGES.indexOf("life") ? "life" : focus;
  const total = totals.find((t) => t.stage === stage)!;
  if (total.detectable >= 1) {
    return { kind: "detected", title: "Life detected!", stage, total };
  }
  if (total.galaxy >= 1) {
    return { kind: "hidden", title: "It's out there, but we can't see it", stage, total };
  }
  return { kind: "alone", title: "Are we alone?", stage, total };
}

/** A count for students: "about 3", "57", "4,300", "12 million", "2.5 billion", or "less than 1". */
export function fmtCount(n: number): { value: string; unit: string } {
  if (n < 1) return { value: "<1", unit: "" };
  if (n < 10) return { value: n.toFixed(n < 9.95 ? 1 : 0).replace(/\.0$/, ""), unit: "" };
  if (n < 1e6) return { value: Math.round(n).toLocaleString("en-US"), unit: "" };
  if (n < 1e9) return { value: `${+(n / 1e6).toPrecision(n < 1e7 ? 2 : 3)}`, unit: "million" };
  if (n < 1e12) return { value: `${+(n / 1e9).toPrecision(n < 1e10 ? 2 : 3)}`, unit: "billion" };
  return { value: `${+(n / 1e12).toPrecision(2)}`, unit: "trillion" };
}
