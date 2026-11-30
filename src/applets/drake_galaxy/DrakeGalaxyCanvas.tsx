import { useEffect, useMemo, useRef, useState } from "react";
import { logicalPointer } from "../../core/canvasScale";
import { AppletHostAdapter } from "../../core/host";
import { AppletStage } from "../../ui/stage/AppletStage";
import { useCanvasBackingStore } from "../../ui/stage/hooks";
import {
  StageDivider,
  StageHero,
  StageIconButton,
  StagePillButton,
  StagePills,
  StageReadout,
  StageSection,
  StageSegmented,
  StageSelect,
  StageSlider,
  StageToggle
} from "../../ui/stage/StageControls";
import {
  DEFAULT_FACTORS,
  DRAKE_PRESETS,
  FACTOR_META,
  HONESTY_NOTE,
  STAGE_LABELS,
  type DrakePresetId
} from "./factors";
import { DETECT_PLOT_H, DETECT_PLOT_W, renderDetectablePdfPlot } from "./detectPdfPlot";
import { renderSpreadPlot } from "./spreadPlot";
import { drakeSpread, MOON_TERM, type Spread } from "./uncertainty";
import { GALAXY_IMAGE_CREDIT, loadGalaxyLuminanceMap } from "./galaxyImage";
import { fmtCount, galaxyTotals, LY_PER_MAP_UNIT, MILKY_WAY_STARS, verdictFor, type Verdict } from "./galaxyTotals";
import "./drakeGalaxy.css";
import { readSavedSettings, writeSavedSettings, type DrakeSettings } from "./savedSettings";
import { BULGE_COLOR, renderDrakeGalaxy, STAGE_STYLE } from "./render";
import {
  createDrakeGalaxySim,
  DEFAULT_ARM_TIGHTNESS,
  DEFAULT_BULGE_RADIUS,
  DEFAULT_DETECT_RADIUS,
  DEFAULT_ZOOM,
  ghzEdges,
  MAX_ARM_TIGHTNESS,
  MAX_BULGE_RADIUS,
  MAX_DETECT_RADIUS,
  MAX_ZOOM,
  MIN_ARM_TIGHTNESS,
  MIN_BULGE_RADIUS,
  MIN_DETECT_RADIUS,
  MIN_ZOOM,
  oldEnoughForMinds
} from "./sim";
import { DetectablePdf, DrakeCounts, DrakeFactors, DrakeLayoutMode, DrakeSnapshot, DrakeStage } from "./types";

/** "14:32" today, or "3 Dec, 14:32" on another day. */
function savedTime(ms: number): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString([], { day: "numeric", month: "short" })}, ${time}`;
}

type DrakeGalaxyCanvasProps = {
  host?: AppletHostAdapter;
};

/** Logical canvas size; matches the simulation's map coordinates in sim.ts. */
const CANVAS_W = 900;
const CANVAS_H = 620;

const STAGE_OPTIONS: DrakeStage[] = [
  "star",
  "planets",
  "habitable",
  "life",
  "intelligent",
  "communicating",
  "active"
];

const TIP = {
  layout: "Galaxy layout: where the map's stars are placed.",
  procedural: "Synthetic 4-arm disk.",
  image: `Stars are sampled from image brightness (${GALAXY_IMAGE_CREDIT}). Not a star catalog.`,
  imageLoading: "The NASA image is still loading; the map uses the procedural spiral until it is ready.",
  imageError: "The NASA image could not be loaded, so only the procedural spiral is available.",
  play: "Pause or resume the animation (twinkling worlds, Earth's pulse). Sliders and dragging still work while paused.",
  reseed: "Draw a new random sample of stars with the same settings.",
  reset: "Restore the default factors, map settings, focus stage and Earth position.",
  save: "Remember every setting now: the factors, the secret factor, the map, the display, Earth's spot and this galaxy's stars. Kept in this browser until you save again.",
  loadNone: "Nothing saved yet in this browser. Use “Save settings” first.",
  zoom: "Zooms toward Earth so the detection horizon stays centered.",
  starCount: "Number of stars drawn in the map sample.",
  armImage: "Arm tightness applies only to the procedural spiral layout.",
  armProcedural: "Higher winds the logarithmic arms more tightly (and slightly narrows them).",
  bulge: "Stars inside the bulge cannot become habitable/green (galactic habitable zone cue).",
  detect: "Only worlds inside this horizon count as “detectable” in the PDF panel.",
  focus: "Stage used by “Dim stars below focus stage”.",
  dim: "Draw stars that have not reached the focus stage as plain stars.",
  twinkle: "Communicating and active worlds pulse gently. Off when the system asks for reduced motion.",
  classicN: "N = R★ · fₚ · nₑ · fₗ · fᵢ · f_c · L: the classic Drake product for the whole galaxy.",
  earlyN: "The Drake product, times the share of the galaxy inside today's habitable zone and the share of life-bearing worlds old enough for minds (Sergio's secret factor).",
  stars: "Stars in the map sample.",
  planets: "Map stars with planets.",
  habitable: "Map stars with a habitable world (or further along: life, intelligence…).",
  life: "Map stars where life arises (or further along).",
  intelligent: "Map stars with intelligence (or further along).",
  communicating: "Map stars with a communicating civilization, active now or not.",
  active: "Map sample active now: communicating worlds whose lifetime L overlaps the present.",
  bulgeCount: "Stars inside the hostile central bulge (uninhabitable zone).",
  ratio: "In this map ≈ 1 in this many sampled stars is active now.",
  moon: `Adds one more factor: the share of habitable planets with a large moon that steadies their tilt (${Math.round(100 * MOON_TERM.value)}%, uncertain by ×/÷ ${MOON_TERM.uncertainty}). It thins the map's life stage and changes N.`,
  plotView: "Detectable worlds near Earth, or how sure we can be of N.",
  early:
    "How early Earth is in the galaxy's life. Turning it up shrinks the habitable zone to a ring near the Sun (the inner galaxy too harsh, the outer galaxy short of heavy elements for rocky planets), and leaves fewer life-bearing worlds old enough to have evolved minds. A scenario to argue about, not a measurement.",
  milkyWay: "Scale this map up to a whole Milky Way of about 100 billion stars: how many worlds reach each stage, and how many lie inside our detection horizon.",
  spread:
    "Each factor is drawn many times within its plausible range, and N is recomputed. The width of the histogram is how unsure N is. Adding an uncertain factor widens it.",
  plot:
    "Detectable PDF inside Earth’s horizon: category fractions among stars in range, plus distance distribution of habitable+ worlds. Illustrative sample only — not a survey prediction."
} as const;

type MapStats = { classicN: number; counts: DrakeCounts; detectable: DetectablePdf };

function statsOf(snapshot: DrakeSnapshot): MapStats {
  return { classicN: snapshot.classicN, counts: snapshot.counts, detectable: snapshot.detectable };
}

function statsKey(s: MapStats): string {
  const c = s.counts;
  const d = s.detectable;
  return [s.classicN, c.stars, c.withPlanets, c.habitable, c.withLife, c.intelligent, c.communicating, c.active, c.inBulge, d.starsInHorizon, d.starsInHorizonOutsideBulge].join("|");
}

const TOTAL_LABELS: Record<DrakeStage, string> = {
  star: "Stars",
  planets: "With planets",
  habitable: "Habitable",
  life: "With life",
  intelligent: "Intelligent",
  communicating: "Ever signalled",
  active: "On the air now"
};

const VERDICT_NOUN: Record<DrakeStage, [string, string]> = {
  star: ["star", "stars"],
  planets: ["star with planets", "stars with planets"],
  habitable: ["habitable world", "habitable worlds"],
  life: ["world with life", "worlds with life"],
  intelligent: ["world with intelligent life", "worlds with intelligent life"],
  communicating: ["civilization that has ever signalled", "civilizations that have ever signalled"],
  active: ["civilization on the air right now", "civilizations on the air right now"]
};

function countText(n: number): string {
  const c = fmtCount(n);
  return c.unit ? `${c.value} ${c.unit}` : c.value;
}

function verdictLine(v: Verdict, horizonLy: number): string {
  const [one, many] = VERDICT_NOUN[v.stage];
  if (v.kind === "detected") {
    return `About ${countText(v.total.detectable)} ${many} inside our detection horizon.`;
  }
  if (v.kind === "hidden") {
    return `About ${countText(v.total.galaxy)} ${many} in the galaxy, but fewer than one within ${horizonLy.toLocaleString("en-US")} light-years of us.`;
  }
  return `Fewer than one ${one} expected in the whole galaxy.`;
}

function formatClassicN(n: number): string {
  if (n === 0) {
    return "0";
  }
  if (n >= 1e6) {
    return n.toExponential(2);
  }
  if (n >= 100) {
    return Math.round(n).toLocaleString();
  }
  if (n >= 1) {
    return n.toFixed(2);
  }
  return n.toExponential(2);
}

/** Colour dot in a readout label, so the counts double as the map's colour key. */
function Dot({ color }: { color: string }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        marginRight: 7,
        borderRadius: "50%",
        background: color,
        boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.6)"
      }}
    />
  );
}

export function DrakeGalaxyCanvas({ host }: DrakeGalaxyCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const detectPlotRef = useRef<HTMLCanvasElement | null>(null);
  const draggingEarthRef = useRef(false);
  const [running, setRunning] = useState(true);
  const [paused, setPaused] = useState(false);
  const [factors, setFactors] = useState<DrakeFactors>({ ...DEFAULT_FACTORS });
  const [starCount, setStarCount] = useState(10000);
  const [bulgeRadius, setBulgeRadius] = useState(DEFAULT_BULGE_RADIUS);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [detectRadius, setDetectRadius] = useState(DEFAULT_DETECT_RADIUS);
  const [armTightness, setArmTightness] = useState(DEFAULT_ARM_TIGHTNESS);
  const [layoutMode, setLayoutMode] = useState<DrakeLayoutMode>("image");
  const [imageStatus, setImageStatus] = useState<"loading" | "ready" | "error">("loading");
  const [highlightStage, setHighlightStage] = useState<DrakeStage>("active");
  const [dimBelow, setDimBelow] = useState(false);
  const [twinkle, setTwinkle] = useState(true);
  const [moon, setMoon] = useState(false);
  const [plotView, setPlotView] = useState<"detectable" | "spread">("detectable");
  const [milkyWay, setMilkyWay] = useState(false);
  const [saved, setSaved] = useState<DrakeSettings | null>(() => readSavedSettings());
  /** A brief "Saved ✓" / "Loaded ✓" on the button that was pressed. */
  const [flash, setFlash] = useState<{ which: "save" | "load"; text: string } | null>(null);

  const reducedMotion = host?.readReducedMotion?.() ?? false;
  const sim = useMemo(
    () =>
      createDrakeGalaxySim({
        starCount: 10000,
        seed: 42,
        factors: DEFAULT_FACTORS,
        highlightStage: "active",
        bulgeRadius: DEFAULT_BULGE_RADIUS,
        zoom: DEFAULT_ZOOM,
        detectRadius: DEFAULT_DETECT_RADIUS,
        armTightness: DEFAULT_ARM_TIGHTNESS,
        layoutMode: "image"
      }),
    []
  );
  const [stats, setStats] = useState<MapStats>(() => statsOf(sim.getSnapshot()));
  const spreads = useMemo(() => ({ classic: drakeSpread(factors, false), current: moon ? drakeSpread(factors, true) : null }), [factors, moon]);
  /** The animation reads the latest spread and plot choice from here, so it never restarts. */
  const plotLive = useRef<{ view: "detectable" | "spread"; spreads: { classic: Spread; current: Spread | null } }>({ view: plotView, spreads });
  plotLive.current = { view: plotView, spreads };
  const statsKeyRef = useRef("");

  useCanvasBackingStore([detectPlotRef]);

  useEffect(() => {
    if (!milkyWay) {
      return;
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        setMilkyWay(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [milkyWay]);

  useEffect(() => {
    if (reducedMotion) {
      setTwinkle(false);
    }
  }, [reducedMotion]);

  useEffect(() => {
    let cancelled = false;
    setImageStatus("loading");
    loadGalaxyLuminanceMap()
      .then((map) => {
        if (cancelled) {
          return;
        }
        sim.setGalaxyImageMap(map);
        setImageStatus("ready");
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        sim.setGalaxyImageMap(null);
        setImageStatus("error");
        setLayoutMode((prev) => (prev === "image" ? "procedural" : prev));
      });
    return () => {
      cancelled = true;
    };
  }, [sim]);

  useEffect(() => {
    // The moon term sits between "habitable" and "life": only planets with a big moon go on.
    sim.setFactors(moon ? { ...factors, fL: factors.fL * MOON_TERM.value } : factors);
  }, [factors, moon, sim]);

  useEffect(() => {
    sim.setHighlightStage(highlightStage);
  }, [highlightStage, sim]);

  useEffect(() => {
    sim.setStarCount(starCount);
  }, [starCount, sim]);

  useEffect(() => {
    sim.setBulgeRadius(bulgeRadius);
  }, [bulgeRadius, sim]);

  useEffect(() => {
    sim.setZoom(zoom);
  }, [zoom, sim]);

  useEffect(() => {
    sim.setDetectRadius(detectRadius);
  }, [detectRadius, sim]);

  useEffect(() => {
    sim.setArmTightness(armTightness);
  }, [armTightness, sim]);

  useEffect(() => {
    sim.setLayoutMode(layoutMode);
  }, [layoutMode, sim]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const el = canvas;

    // Earth and its hit test live in the map's logical coordinates.
    function canvasPoint(event: PointerEvent): { x: number; y: number } {
      return logicalPointer(event, el, CANVAS_W, CANVAS_H);
    }

    function onPointerDown(event: PointerEvent): void {
      const p = canvasPoint(event);
      if (!sim.hitTestEarth(p.x, p.y)) {
        return;
      }
      draggingEarthRef.current = true;
      el.setPointerCapture(event.pointerId);
      el.style.cursor = "grabbing";
      // Earth-centered zoom keeps Earth at its world coords on screen, so drag in screen space.
      sim.setEarthPosition(p.x, p.y);
      event.preventDefault();
    }

    function onPointerMove(event: PointerEvent): void {
      const p = canvasPoint(event);
      if (draggingEarthRef.current) {
        sim.setEarthPosition(p.x, p.y);
        return;
      }
      el.style.cursor = sim.hitTestEarth(p.x, p.y) ? "grab" : "default";
    }

    function onPointerUp(event: PointerEvent): void {
      if (!draggingEarthRef.current) {
        return;
      }
      draggingEarthRef.current = false;
      if (el.hasPointerCapture(event.pointerId)) {
        el.releasePointerCapture(event.pointerId);
      }
      const p = canvasPoint(event);
      el.style.cursor = sim.hitTestEarth(p.x, p.y) ? "grab" : "default";
    }

    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
    };
  }, [sim]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) {
      return;
    }
    const plotCtx = detectPlotRef.current?.getContext("2d") ?? null;

    let last = performance.now();
    let raf = 0;
    const tick = (time: number): void => {
      const dt = (time - last) / 1000;
      last = time;
      if (running && !paused) {
        sim.step(dt);
      }
      const snapshot = sim.getSnapshot();
      // Both renderers set the logical transform for their canvas before drawing.
      renderDrakeGalaxy(ctx, snapshot, {
        dimBelowHighlight: dimBelow,
        twinkle: twinkle && !reducedMotion
      });
      if (plotCtx) {
        const p = plotLive.current;
        if (p.view === "spread") {
          renderSpreadPlot(plotCtx, p.spreads.classic, p.spreads.current);
        } else {
          renderDetectablePdfPlot(plotCtx, DETECT_PLOT_W, DETECT_PLOT_H, snapshot.detectable);
        }
      }
      // Re-render the readouts only when a number actually changes.
      const next = statsOf(snapshot);
      const key = statsKey(next);
      if (key !== statsKeyRef.current) {
        statsKeyRef.current = key;
        setStats(next);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, paused, dimBelow, twinkle, reducedMotion, sim]);

  function patchFactor<K extends keyof DrakeFactors>(key: K, value: number): void {
    setFactors((prev) => ({ ...prev, [key]: value }));
  }

  function applyPreset(id: DrakePresetId): void {
    const preset = DRAKE_PRESETS.find((p) => p.id === id);
    if (!preset) {
      return;
    }
    // Presets set the classic seven factors; the secret factor stays where it is.
    setFactors((prev) => ({ ...preset.factors, early: prev.early }));
  }

  useEffect(() => {
    if (!flash) {
      return;
    }
    const id = window.setTimeout(() => setFlash(null), 1600);
    return () => window.clearTimeout(id);
  }, [flash]);

  function onSave(): void {
    const snap = sim.getSnapshot();
    const settings: DrakeSettings = {
      factors: { ...factors },
      moon,
      starCount,
      bulgeRadius,
      zoom,
      detectRadius,
      armTightness,
      layoutMode,
      highlightStage,
      dimBelow,
      twinkle,
      plotView,
      earth: { x: snap.earth.x, y: snap.earth.y },
      seed: snap.seed,
      savedAt: Date.now()
    };
    if (writeSavedSettings(settings)) {
      setSaved(settings);
      setFlash({ which: "save", text: "Saved ✓" });
    } else {
      setFlash({ which: "save", text: "Can't save here" });
    }
  }

  function onLoad(): void {
    // Read it again, in case it was saved in another tab.
    const s = readSavedSettings() ?? saved;
    if (!s) {
      return;
    }
    setSaved(s);
    setFactors({ ...s.factors });
    setMoon(s.moon);
    setStarCount(s.starCount);
    setBulgeRadius(s.bulgeRadius);
    setZoom(s.zoom);
    setDetectRadius(s.detectRadius);
    setArmTightness(s.armTightness);
    setLayoutMode(s.layoutMode === "image" && imageStatus === "error" ? "procedural" : s.layoutMode);
    setHighlightStage(s.highlightStage);
    setDimBelow(s.dimBelow);
    setTwinkle(reducedMotion ? false : s.twinkle);
    setPlotView(s.plotView);
    // The seed and Earth live only in the simulation; the state effects above rebuild the stars with this seed.
    sim.reseed(s.seed);
    sim.setEarthPosition(s.earth.x, s.earth.y);
    setFlash({ which: "load", text: "Loaded ✓" });
    host?.onResult?.({ event: "load-settings" });
  }

  function onLayoutChange(next: DrakeLayoutMode): void {
    // The kit's segmented control cannot disable a single option, so ignore an unavailable image.
    if (next === "image" && imageStatus === "error") {
      return;
    }
    setLayoutMode(next);
  }

  function onPlayPause(): void {
    if (!running) {
      setRunning(true);
      setPaused(false);
    } else {
      setPaused((v) => !v);
    }
  }

  function onReset(): void {
    sim.reset();
    setFactors({ ...DEFAULT_FACTORS });
    setHighlightStage("active");
    setBulgeRadius(DEFAULT_BULGE_RADIUS);
    setZoom(DEFAULT_ZOOM);
    setDetectRadius(DEFAULT_DETECT_RADIUS);
    setArmTightness(DEFAULT_ARM_TIGHTNESS);
    // sim.reset() returns to the image layout; stay procedural if the image is unavailable.
    const layout: DrakeLayoutMode = imageStatus === "error" ? "procedural" : "image";
    sim.setLayoutMode(layout);
    setLayoutMode(layout);
    setDimBelow(false);
    setMoon(false);
    setPlotView("detectable");
    setMilkyWay(false);
    setPaused(false);
    setRunning(true);
    host?.onResult?.({ event: "reset" });
  }

  const moving = running && !paused;
  const playLabel = moving ? "Pause" : running ? "Resume" : "Start";
  const imageLabel =
    imageStatus === "loading"
      ? "NASA image (loading…)"
      : imageStatus === "error"
        ? "NASA image (unavailable)"
        : "NASA image sample";
  const imageTip = imageStatus === "loading" ? TIP.imageLoading : imageStatus === "error" ? TIP.imageError : TIP.image;

  const toolbar = (
    <>
      <StageSegmented
        ariaLabel="Galaxy layout"
        tip={TIP.layout}
        value={layoutMode}
        options={[
          { value: "procedural", label: "Procedural spiral", tip: TIP.procedural },
          { value: "image", label: imageLabel, tip: imageTip, disabled: imageStatus === "error" }
        ]}
        onChange={onLayoutChange}
      />
      <StageDivider />
      <StageIconButton icon={moving ? "pause" : "play"} label={playLabel} tip={TIP.play} onClick={onPlayPause} />
      <StageIconButton icon="shuffle" label="Reseed galaxy" tip={TIP.reseed} onClick={() => sim.reseed()} />
      <StageIconButton icon="reset" label="Reset" tip={TIP.reset} onClick={onReset} />
      <StageDivider />
      <StagePillButton
        label={flash?.which === "save" ? flash.text : "Save settings"}
        tip={TIP.save}
        onClick={onSave}
      />
      <StagePillButton
        label={flash?.which === "load" ? flash.text : "Load saved"}
        disabled={!saved}
        tip={saved ? `Go back to the settings saved at ${savedTime(saved.savedAt)}.` : TIP.loadNone}
        onClick={onLoad}
      />
    </>
  );

  const factorSliders = FACTOR_META.map((meta) => {
    if (meta.key === "L") {
      // Lifetime spans 10 yr to 1 Gyr, so its slider is logarithmic.
      const logMin = Math.log10(meta.min);
      const logMax = Math.log10(meta.max);
      const logVal = Math.log10(Math.max(factors.L, meta.min));
      return (
        <StageSlider
          key={meta.key}
          label={meta.label}
          display={meta.format(factors.L)}
          value={((logVal - logMin) / (logMax - logMin)) * 100}
          min={0}
          max={100}
          step={0.1}
          tip={meta.hint}
          onChange={(pos) => patchFactor("L", 10 ** (logMin + (pos / 100) * (logMax - logMin)))}
        />
      );
    }
    return (
      <StageSlider
        key={meta.key}
        label={meta.label}
        display={meta.format(factors[meta.key])}
        value={factors[meta.key]}
        min={meta.min}
        max={meta.max}
        step={meta.step}
        tip={meta.hint}
        onChange={(v) => patchFactor(meta.key, v)}
      />
    );
  });

  const early = factors.early ?? 0;
  const ghz = ghzEdges(early);
  const ringText =
    ghz.inner < 1
      ? `out to ${Math.round((ghz.outer * LY_PER_MAP_UNIT) / 1000)},000 light-years from the centre`
      : `a ring ${Math.round((ghz.inner * LY_PER_MAP_UNIT) / 1000)},000–${Math.round((ghz.outer * LY_PER_MAP_UNIT) / 1000)},000 light-years from the centre`;

  const minds = oldEnoughForMinds(early);
  const mindsText = minds >= 0.01 ? `${Math.round(100 * minds)}%` : "under 1%";

  const controls = (
    <>
      <StageSection title="Drake factors">
        {factorSliders}
        <StagePills>
          <StageToggle
            label="Add a term: a big moon"
            on={moon}
            tip={TIP.moon}
            onChange={(on) => {
              setMoon(on);
              if (on) {
                setPlotView("spread");
              }
            }}
          />
        </StagePills>
        <div className="stage-pills stage-presets" role="group" aria-label="Drake presets">
          {DRAKE_PRESETS.map((preset) => (
            <StagePillButton key={preset.id} label={preset.label} tip={preset.blurb} onClick={() => applyPreset(preset.id)} />
          ))}
        </div>
      </StageSection>
      <StageSection title="Galaxy map">
        <StageSlider
          label="Galaxy zoom (on Earth)"
          display={`${zoom.toFixed(1)}×`}
          value={zoom}
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.1}
          tip={TIP.zoom}
          onChange={setZoom}
        />
        <StageSlider
          label="Stars in map sample"
          display={starCount.toLocaleString()}
          value={starCount}
          min={2000}
          max={16000}
          step={500}
          tip={TIP.starCount}
          onChange={setStarCount}
        />
        <StageSlider
          label="Spiral arm tightness"
          display={armTightness.toFixed(2)}
          value={armTightness}
          min={MIN_ARM_TIGHTNESS}
          max={MAX_ARM_TIGHTNESS}
          step={0.05}
          disabled={layoutMode === "image"}
          tip={layoutMode === "image" ? TIP.armImage : TIP.armProcedural}
          onChange={setArmTightness}
        />
        <StageSlider
          label="Hostile central bulge size"
          display={String(Math.round(bulgeRadius))}
          value={bulgeRadius}
          min={MIN_BULGE_RADIUS}
          max={MAX_BULGE_RADIUS}
          step={1}
          tip={TIP.bulge}
          onChange={setBulgeRadius}
        />
        <StageSlider
          label="Detectable radius from Earth"
          display={String(Math.round(detectRadius))}
          value={detectRadius}
          min={MIN_DETECT_RADIUS}
          max={MAX_DETECT_RADIUS}
          step={1}
          tip={TIP.detect}
          onChange={setDetectRadius}
        />
      </StageSection>
      <StageSection title="Display">
        <StageSelect
          label="Focus stage"
          value={highlightStage}
          options={STAGE_OPTIONS.map((stage) => ({ value: stage, label: STAGE_LABELS[stage] }))}
          tip={TIP.focus}
          onChange={setHighlightStage}
        />
        <StagePills>
          <StageToggle label="Dim stars below focus stage" on={dimBelow} tip={TIP.dim} onChange={setDimBelow} />
          <StageToggle
            label="Twinkle active worlds"
            on={twinkle}
            disabled={reducedMotion}
            tip={TIP.twinkle}
            onChange={setTwinkle}
          />
        </StagePills>
      </StageSection>
      <StageSection title="Sergio's secret factor" defaultOpen={false}>
        <StageSlider
          label="Early life at Earth"
          display={early === 0 ? "off" : `${Math.round(early * 100)}%`}
          value={early}
          min={0}
          max={1}
          step={0.01}
          tip={TIP.early}
          onChange={(v) => patchFactor("early", v)}
        />
        <p className="dg-note">
          {early === 0
            ? "What if Earth is early? Most of the galaxy still too harsh or too young, and most worlds not yet old enough for minds."
            : oldEnoughForMinds(early) === 0
              ? `Habitable zone: ${ringText}. No other world is old enough for minds yet: we would be the first.`
              : `Habitable zone: ${ringText}. Old enough for minds: ${mindsText} of life-bearing worlds.`}
        </p>
      </StageSection>
    </>
  );

  const { counts } = stats;
  // With the secret factor, N keeps only the habitable zone's share of the galaxy and the worlds old enough for minds.
  const zoneShare = counts.habitableCapable / Math.max(1, counts.stars - counts.inBulge);
  const heroN = early > 0 ? stats.classicN * zoneShare * oldEnoughForMinds(early) : stats.classicN;
  const heroLabel = `${moon ? "Drake N, 8 terms" : "Classic Drake N"}${early > 0 ? " + secret" : ""}`;
  const oneIn = counts.active > 0 ? Math.round(counts.stars / counts.active) : null;
  const readouts = (
    <>
      <StageHero label={heroLabel} value={formatClassicN(heroN)} tip={early > 0 ? TIP.earlyN : TIP.classicN} />
      <StageReadout label={<><Dot color={STAGE_STYLE.star.fill} />Stars</>} value={counts.stars.toLocaleString()} tip={TIP.stars} />
      <StageReadout label={<><Dot color={STAGE_STYLE.planets.fill} />Planets</>} value={counts.withPlanets.toLocaleString()} tip={TIP.planets} />
      <StageReadout label={<><Dot color={STAGE_STYLE.habitable.fill} />Habitable</>} value={counts.habitable.toLocaleString()} tip={TIP.habitable} />
      <StageReadout label={<><Dot color={STAGE_STYLE.life.fill} />Life</>} value={counts.withLife.toLocaleString()} tip={TIP.life} />
      <StageReadout label={<><Dot color={STAGE_STYLE.intelligent.fill} />Intelligent</>} value={counts.intelligent.toLocaleString()} tip={TIP.intelligent} />
      <StageReadout label={<><Dot color={STAGE_STYLE.communicating.fill} />Communicating</>} value={counts.communicating.toLocaleString()} tip={TIP.communicating} />
      <StageReadout label={<><Dot color={STAGE_STYLE.active.fill} />Active now</>} value={counts.active.toLocaleString()} tip={TIP.active} />
      <StageReadout label={<><Dot color={BULGE_COLOR} />Hostile bulge</>} value={counts.inBulge.toLocaleString()} tip={TIP.bulgeCount} />
      <StageReadout label="Active rate" value={oneIn === null ? "none" : `1 in ${oneIn.toLocaleString()}`} tip={TIP.ratio} muted />
    </>
  );

  // The factors the map uses: the moon term thins the life stage.
  const mapFactors = moon ? { ...factors, fL: factors.fL * MOON_TERM.value } : factors;
  const totals = galaxyTotals(mapFactors, stats.counts, stats.detectable);
  const verdict = verdictFor(totals, highlightStage);
  const horizonLy = Math.round((detectRadius * LY_PER_MAP_UNIT) / 1000) * 1000;

  const milkyWayPanel = (
    <div className="dg-mw" role="dialog" aria-label="The whole Milky Way">
      <div className={`dg-verdict is-${verdict.kind}`} role="status">
        <strong>{verdict.title}</strong>
        <span>{verdictLine(verdict, horizonLy)}</span>
      </div>
      <p className="dg-mw-intro">
        Scaled up to a whole Milky Way of about {countText(MILKY_WAY_STARS)} stars. Big numbers: inside our detection horizon (about{" "}
        {horizonLy.toLocaleString("en-US")} light-years). In brackets: the whole galaxy.
      </p>
      {early > 0 ? (
        <p className="dg-mw-secret">
          Sergio's secret factor is on ({Math.round(early * 100)}%): habitable worlds only in {ringText}, and{" "}
          {oldEnoughForMinds(early) === 0
            ? "no other world old enough for minds yet. We would be the first."
            : `only ${mindsText} of life-bearing worlds old enough for minds. Are we one of the first?`}
        </p>
      ) : null}
      <ol className="dg-mw-grid">
        {totals.map((t) => {
          const near = fmtCount(t.detectable);
          return (
            <li key={t.stage} className={t.stage === verdict.stage ? "is-focus" : undefined}>
              <span className="dg-mw-label">
                <Dot color={STAGE_STYLE[t.stage].fill} />
                {TOTAL_LABELS[t.stage]}
              </span>
              <span className="dg-mw-big">
                {near.value}
                {near.unit ? <small>{near.unit}</small> : null}
              </span>
              <span className="dg-mw-total">({countText(t.galaxy)})</span>
            </li>
          );
        })}
      </ol>
      <div className="dg-mw-foot">
        <StagePillButton label="← Back to the map" onClick={() => setMilkyWay(false)} />
        <span>Expected numbers from your factors. Change a slider or the focus stage and watch them move.</span>
      </div>
    </div>
  );

  // One canvas in a fixed place in the tree, hidden while the Milky Way panel shows: the
  // animation holds on to its drawing context, so it must never be swapped for a new element.
  const inset = (
    <div
      title={milkyWay ? undefined : plotView === "spread" ? TIP.spread : TIP.plot}
      data-hover-help={milkyWay ? undefined : plotView === "spread" ? TIP.spread : TIP.plot}
    >
      {milkyWay ? (
        milkyWayPanel
      ) : (
        <>
          <button
            type="button"
            className="dg-mw-open"
            data-hover-help={TIP.milkyWay}
            onClick={() => {
              setMilkyWay(true);
              host?.onResult?.({ event: "milky-way" });
            }}
          >
            <span aria-hidden="true">🌌</span> Scale up to the whole Milky Way
          </button>
          <StageSegmented
            ariaLabel="Chart"
            tip={TIP.plotView}
            value={plotView}
            options={[
              { value: "detectable", label: "Near Earth" },
              { value: "spread", label: "How sure is N?" }
            ]}
            onChange={setPlotView}
          />
        </>
      )}
      <canvas
        ref={detectPlotRef}
        hidden={milkyWay}
        role="img"
        aria-label={plotView === "spread" ? "Histogram of plausible values of N" : "Detectable worlds PDF within detection radius"}
        style={{ width: DETECT_PLOT_W, aspectRatio: `${DETECT_PLOT_W} / ${DETECT_PLOT_H}` }}
      />
    </div>
  );

  const info = (
    <>
      <h4>Reading the map</h4>
      <ul>
        <li>
          Each dot is a star in the map sample, coloured by how far it gets through the Drake factors. Blue = habitable,
          green = inhabited/active; the readout dots are the colour key.
        </li>
        <li>Readout counts are cumulative: “Habitable” includes every star that got at least that far.</li>
        <li>
          The warm central bulge (dashed orange) is treated as largely uninhabitable: stars inside it cannot become
          habitable/green.
        </li>
        <li>
          Drag Earth (Sun) to move the detection horizon; the cyan ellipse feeds the PDF panel. Zoom centres on Earth so
          the horizon stays centred.
        </li>
      </ul>
      <h4>Drake equation</h4>
      <ul>
        <li>N = R★ · fₚ · nₑ · fₗ · fᵢ · f_c · L, shown as Classic Drake N.</li>
        <li>
          On the map each factor thins the stars in turn. nₑ is an average count, so a planet-bearing system is habitable
          with probability 1 − e^(−nₑ).
        </li>
        <li>L is compared with a ~10¹⁰ yr galactic age to decide which communicating worlds are active now.</li>
        <li>R★ enters Classic Drake N only; the map always holds the chosen number of sampled stars.</li>
      </ul>
      <h4>How sure is N?</h4>
      <ul>
        <li>
          Most factors are guesses. The chart draws every factor many times within a plausible range (the star and planet
          terms are measured fairly well; life, intelligence and lifetime could be off by a factor of 100 either way) and
          recomputes N each time.
        </li>
        <li>
          The histogram's width is how unsure N is. Add the moon term: N drops, and the spread gets wider. Adding a
          factor we don't know makes the answer less certain, not more accurate.
        </li>
        <li>The ranges are teaching choices, not survey results.</li>
      </ul>
      <h4>Scaling up to the Milky Way</h4>
      <ul>
        <li>
          The 🌌 button imagines this galaxy with the Milky Way's roughly 100 billion stars (estimates run from 100 to 400
          billion). Each stage's count is 100 billion × the chance of getting that far, from your factors.
        </li>
        <li>
          The map only supplies two shares: how many stars lie inside the detection horizon, and how many sit outside the
          hostile bulge. The map's scale comes from the Sun's distance from the centre, about 26,000 light-years.
        </li>
        <li>
          The banner judges the focus stage (or life, if the focus is an earlier stage): at least one inside our horizon,
          at least one somewhere in the galaxy, or fewer than one anywhere. These are expected numbers, not a forecast.
        </li>
      </ul>
      <h4>Sergio's secret factor: are we early?</h4>
      <ul>
        <li>
          Hidden at the bottom of the controls. It asks what changes if Earth formed early in the galaxy's life, so most of
          the galaxy is not ready yet.
        </li>
        <li>
          Turning it up does two things. The habitable zone shrinks to a ring near the Sun (gold on the map): the harsh
          inner region spreads outwards, because an early galaxy forms stars fast there and supernovae and radiation are
          frequent, and the outer galaxy has not yet made enough heavy elements for rocky planets. And fewer life-bearing
          worlds are old enough to have evolved minds: Earth needed about 4.5 billion years, and worlds that formed later
          have not had the time. From 80% on, none have: N and every civilization count go to zero, whatever the other
          factors, and we would be the first.
        </li>
        <li>
          The case for: the galaxy and the Universe are still making stars and planets. Behroozi &amp; Peeples (2015)
          estimate that Earth formed before about 92% of the Earth-like planets the Universe will ever make.
        </li>
        <li>
          The case against: Lineweaver, Fenner &amp; Gibson (2004) estimate that most stars in the galaxy's habitable zone
          are older than the Sun, by about a billion years on average, which would give others a head start.
        </li>
        <li>
          The ring's edges and the 80% cutoff are illustrative choices, not measurements. Life itself still arises in the ring;
          only minds become rare.
        </li>
      </ul>
      <h4>Detectable PDF</h4>
      <ul>
        <li>
          Category fractions among stars inside Earth’s horizon, plus the distance distribution of habitable+ worlds.
        </li>
        <li>Illustrative sample only — not a survey prediction.</li>
      </ul>
      <h4>Galaxy layout</h4>
      <ul>
        <li>Procedural spiral: a synthetic 4-arm disk. Spiral arm tightness applies only to this layout.</li>
        <li>NASA image sample: stars are sampled from image brightness. Not a star catalog.</li>
      </ul>
      <h4>Model</h4>
      <ul>
        <li>{HONESTY_NOTE}</li>
        <li>Distances and radii are in map units (px), not light-years.</li>
      </ul>
      <h4>Image credit</h4>
      <ul>
        <li>
          Milky Way artist’s impression (Spitzer-based): {GALAXY_IMAGE_CREDIT}. Public domain (U.S. government work);
          source: Wikimedia Commons “Milky Way 2005.jpg”.
        </li>
      </ul>
    </>
  );

  return (
    <AppletStage
      logicalWidth={CANVAS_W}
      logicalHeight={CANVAS_H}
      controlsWidth={290}
      canvasRef={canvasRef}
      canvasLabel="Drake galaxy map. Drag Earth to move the detection horizon."
      canvasProps={{ style: { touchAction: "none" } }}
      toolbar={toolbar}
      controls={controls}
      readouts={readouts}
      inset={inset}
      info={info}
      play={{ visible: !running || paused, label: playLabel, onClick: onPlayPause }}
      rootClassName={`drake-galaxy${milkyWay ? " is-milky-way" : ""}`}
    />
  );
}
