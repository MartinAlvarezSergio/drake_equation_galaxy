import { createRng, nextRandom } from "../../core/seededRng";
import { DrakeFactorKey, DrakeFactors } from "./types";

/**
 * How unsure each factor is, as "times or divided by": a value of 100 means anything from 100 times
 * smaller to 100 times larger than the slider's value is plausible. Teaching choices, not survey
 * results: the astronomical terms are measured, the biological and social ones are guesses.
 */
export const UNCERTAINTY: Record<DrakeFactorKey, number> = {
  rStar: 2,
  fP: 1.5,
  nE: 5,
  fL: 100,
  fI: 100,
  fC: 10,
  L: 100
};

/** The optional extra term: the share of habitable planets with a large moon to steady their tilt. */
export const MOON_TERM = { value: 0.1, uncertainty: 10 };

export type Spread = {
  /** log₁₀ N for each draw, sorted. */
  logN: number[];
  /** 5th, 50th and 95th percentiles of N. */
  low: number;
  median: number;
  high: number;
  /** Powers of ten between the 5th and 95th percentiles. */
  decades: number;
};

const FRACTIONS = new Set<DrakeFactorKey>(["fP", "fL", "fI", "fC"]);

/** A value drawn evenly in log space between value ÷ k and value × k; fractions never exceed 1. */
function draw(rng: { s: number }, value: number, k: number, fraction: boolean): number {
  const v = value * k ** (2 * nextRandom(rng) - 1);
  return fraction ? Math.min(1, v) : v;
}

/**
 * Many plausible versions of N: every factor drawn within its uncertainty, multiplied together.
 * With `moon`, the extra term joins the product with its own uncertainty.
 */
export function drakeSpread(f: DrakeFactors, moon: boolean, draws = 4000, seed = 7): Spread {
  const rng = createRng(seed);
  const logN: number[] = [];
  for (let i = 0; i < draws; i += 1) {
    let n = 1;
    for (const key of Object.keys(UNCERTAINTY) as DrakeFactorKey[]) {
      n *= draw(rng, f[key], UNCERTAINTY[key], FRACTIONS.has(key));
    }
    if (moon) {
      n *= draw(rng, MOON_TERM.value, MOON_TERM.uncertainty, true);
    }
    logN.push(Math.log10(n));
  }
  logN.sort((a, b) => a - b);
  const at = (q: number): number => logN[Math.min(logN.length - 1, Math.floor(q * logN.length))];
  return { logN, low: 10 ** at(0.05), median: 10 ** at(0.5), high: 10 ** at(0.95), decades: at(0.95) - at(0.05) };
}
