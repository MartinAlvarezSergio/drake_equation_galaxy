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
import { GALAXY_IMAGE_CREDIT, loadGalaxyLuminanceMap } from "./galaxyImage";
import { BULGE_COLOR, renderDrakeGalaxy, STAGE_STYLE } from "./render";
import {
  createDrakeGalaxySim,
  DEFAULT_ARM_TIGHTNESS,
  DEFAULT_BULGE_RADIUS,
  DEFAULT_DETECT_RADIUS,
  DEFAULT_ZOOM,
  MAX_ARM_TIGHTNESS,
  MAX_BULGE_RADIUS,
  MAX_DETECT_RADIUS,
  MAX_ZOOM,
  MIN_ARM_TIGHTNESS,
  MIN_BULGE_RADIUS,
  MIN_DETECT_RADIUS,
  MIN_ZOOM
} from "./sim";
import { DrakeCounts, DrakeFactors, DrakeLayoutMode, DrakeSnapshot, DrakeStage } from "./types";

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
  stars: "Stars in the map sample.",
  planets: "Map stars with planets.",
  habitable: "Map stars with a habitable world (or further along: life, intelligence…).",
  life: "Map stars where life arises (or further along).",
  intelligent: "Map stars with intelligence (or further along).",
  communicating: "Map stars with a communicating civilization, active now or not.",
  active: "Map sample active now: communicating worlds whose lifetime L overlaps the present.",
  bulgeCount: "Stars inside the hostile central bulge (uninhabitable zone).",
  ratio: "In this map ≈ 1 in this many sampled stars is active now.",
  plot:
    "Detectable PDF inside Earth’s horizon: category fractions among stars in range, plus distance distribution of habitable+ worlds. Illustrative sample only — not a survey prediction."
} as const;

type MapStats = { classicN: number; counts: DrakeCounts };

function statsOf(snapshot: DrakeSnapshot): MapStats {
  return { classicN: snapshot.classicN, counts: snapshot.counts };
}

function statsKey(s: MapStats): string {
  const c = s.counts;
  return [s.classicN, c.stars, c.withPlanets, c.habitable, c.withLife, c.intelligent, c.communicating, c.active, c.inBulge].join("|");
}

function formatClassicN(n: number): string {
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
  const statsKeyRef = useRef("");

  useCanvasBackingStore([detectPlotRef]);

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
    sim.setFactors(factors);
  }, [factors, sim]);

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
        renderDetectablePdfPlot(plotCtx, DETECT_PLOT_W, DETECT_PLOT_H, snapshot.detectable);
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
    setFactors({ ...preset.factors });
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

  const controls = (
    <>
      <StageSection title="Drake factors">
        {factorSliders}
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
    </>
  );

  const { counts } = stats;
  const oneIn = counts.active > 0 ? Math.round(counts.stars / counts.active) : null;
  const readouts = (
    <>
      <StageHero label="Classic Drake N" value={formatClassicN(stats.classicN)} tip={TIP.classicN} />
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

  const inset = (
    <div title={TIP.plot} data-hover-help={TIP.plot}>
      <canvas
        ref={detectPlotRef}
        role="img"
        aria-label="Detectable worlds PDF within detection radius"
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
    />
  );
}
