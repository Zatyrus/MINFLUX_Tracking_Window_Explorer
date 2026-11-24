/* Versioned tracking snapshots. Parsing builds a candidate without touching the live app. */
(function (root) {
  "use strict";
  const C = root.MFXCore;
  const F = root.MFXExport;
  const schema = "MINFLUX-Tracking-Explorer/2.0";
  const equations = "Brownian-Poisson/1.1 + geometric-ball/1.0";
  const keys = ["A", "B", "S", "C", "D"];
  const contentDefaults = {
    panelTitles: true, panelIndices: true, panelLabelCase: "upper",
    transparent: false, tightLayout: false, alignPanels: false,
  };
  const units = {
    length: "nm", time: "µs", photonRate: "kHz",
    diffusion: "µm²/s", diffusionDensity: "s/µm²", probability: "1",
  };
  // Each quantitative control has an unambiguous physical meaning, including inactive settings.
  const parameterDefinitions = {
    L: ["TCP circumdiameter", "nm"], fwhm: ["Excitation Gaussian-envelope FWHM, ν", "nm"],
    detectionFwhm: ["Collection Gaussian FWHM", "nm"],
    emitterX: ["Initial emitter x", "nm"], emitterY: ["Initial emitter y", "nm"],
    guard: ["Additional radial error allowance", "nm"], safety: ["Working-radius safety fraction", "1"],
    selectedD: ["Selected diffusion coefficient", "µm²/s"],
    dmin: ["Range population lower D", "µm²/s"], dmax: ["Range population upper D", "µm²/s"],
    mean: ["Parent normal mean, or lognormal population mean", "µm²/s"],
    sd: ["Parent normal SD, or lognormal population SD", "µm²/s"],
    truncLower: ["Truncated-normal lower D", "µm²/s"],
    truncUpper: ["Truncated-normal upper D (0 selects unbounded)", "µm²/s"],
    photons: ["Photon threshold per update", "photons"],
    psi: ["Detected rate in fixed mode, nominal on-axis rate in r₀ mode", "kHz"],
    dwell: ["Photon collection time per cycle", "µs"],
    overhead: ["Total cycle overhead, derived in component mode", "µs/cycle"],
    N_TCP: ["TCP repetitions per cycle", "count"], gamma_CFR: ["Extra CFR dwell fraction", "1"],
    t_EOD: ["EOD switching time per visit", "µs/visit"],
    repositionOverhead: ["Estimation and repositioning overhead per attempt", "µs/update"],
    maxCycles: ["Maximum cycles per attempted update", "count"],
    updates: ["Required successful updates after scouting", "count"],
    q: ["Selected probability contour level", "1"], particles: ["Generated independent particles", "count"],
    seed: ["Seed before xorshift32 unsigned conversion", "integer"],
    trajectoryCount: ["Realized illustrative Brownian paths", "count"], pathsShown: ["Paths displayed", "count"],
    exposureIndex: ["Selected excitation exposure (zero-based)", "index"],
    viewDMin: ["Displayed diffusion axis minimum", "µm²/s"], viewDMax: ["Displayed diffusion axis maximum (0 selects automatic)", "µm²/s"],
    viewRateMin: ["Displayed photon-rate axis minimum", "kHz"], viewRateMax: ["Displayed photon-rate axis maximum", "kHz"],
    densityMax: ["Displayed density maximum (0 selects automatic)", "s/µm²"],
    referenceMax: ["Dimensionless reference time DT/R² maximum", "1"], spatialScale: ["Spatial view scale", "1"],
    fontSize: ["Base figure annotation size", "px"], legendFontSize: ["Base legend text size", "px"],
    legendFontWeight: ["Legend type weight", "CSS font weight"], annotationFontWeight: ["Annotation type weight", "CSS font weight"],
    lineWidth: ["Base figure stroke width", "px"], bLineWidth: ["Base trajectory stroke width", "px"],
    gridWidth: ["Base grid line width", "px"], gridWidthA: ["Optical grid line width", "px"], gridWidthB: ["Path grid line width", "px"],
  };
  const enums = {
    timingMode: ["manual", "components"], geometry: ["triangle", "triangle_center", "square", "hexagon", "hexagon_center"],
    opticalMode: ["single", "mean", "weighted"], fontFamily: ["dejavuSans", "sans", "serif", "dejavuSerif", "mono"],
    legendMode: ["native", "matplotlib", "none"],
    legendPlacement: ["auto", "upper-left", "upper-center", "upper-right", "center-left", "center", "center-right", "lower-left", "lower-center", "lower-right"],
    layoutStyle: ["native"], color: ["ocean", "viridis", "cividis", "ember"], heatmapNorm: ["linear", "sqrt", "log"],
    referenceMode: ["disk", "both"], boundary: ["circumdisk", "polygon"],
    popMode: ["range", "truncnormal", "lognormal"], popLaw: ["uniform", "loguniform"], metric: ["retained", "local", "survival"],
  };
  function fail(field, why) { throw new Error(field + ": " + why); }
  function object(value, field) {
    if (!value || typeof value !== "object" || Array.isArray(value)) fail(field, "expected an object");
    return value;
  }
  function choice(value, choices, field) {
    if (!choices.includes(value)) fail(field, "expected " + choices.join(", "));
    return value;
  }
  function required(object, fields, prefix) {
    for (const key of fields) if (!Object.hasOwn(object, key)) fail(prefix + "." + key, "missing field");
  }
  function bool(value, field) {
    if (typeof value !== "boolean") fail(field, "expected true or false");
    return value;
  }
  function number(value, field) {
    if (typeof value !== "number" || !Number.isFinite(value)) fail(field, "expected a finite number");
    return value;
  }
  const photonMode = p => p.detectionWeighted ? "fixed based on r_0" : "fixed";
  function parametersOf(source, current) {
    object(source, "parameters");
    const fields = Object.keys(source);
    if (!fields.length) fail("parameters", "no tracking parameters found");
    if (current) required(source, Object.keys(C.defaults), "parameters");
    const p = { ...C.defaults };
    for (const key of fields) {
      const field = "parameters." + key;
      if (!Object.hasOwn(C.defaults, key)) fail(field, "unrecognized tracking parameter");
      let value = source[key];
      if (!current && key === "delta_CFR" && [0, 1].includes(value)) value = Boolean(value);
      if (!current && key === "layoutStyle" && value === "matplotlib") value = "native";
      if (typeof C.defaults[key] === "number") number(value, field);
      else if (typeof C.defaults[key] === "boolean") bool(value, field);
      else if (enums[key]) choice(value, enums[key], field);
      else if (key.includes("Color")) {
        const automatic = /^[absce]Color/.test(key) && value === "";
        if (!automatic && (typeof value !== "string" || !/^#[\da-f]{6}$/i.test(value)))
          fail(field, "expected a six-digit hex color" + (/^[absce]Color/.test(key) ? " or an empty string for the automatic palette" : ""));
      }
      p[key] = value;
    }
    if (!current) {
      // Older partial configurations used Ocean and the original legend and axis sizes.
      for (const key of ["color", "fontSize", "legendFontSize"]) {
        if (!Object.hasOwn(source, key)) p[key] = C.parameterDefaults[key];
      }
      if (!Object.hasOwn(source, "timingMode")) {
        p.timingMode = "manual";
        if (!Object.hasOwn(source, "repositionOverhead")) p.repositionOverhead = 0;
      }
      if (!Object.hasOwn(source, "bLineWidth")) p.bLineWidth = Math.max(1, p.lineWidth * 0.65);
      if (!Object.hasOwn(source, "opticalMode") && Object.hasOwn(source, "useDetection"))
        p.opticalMode = p.useDetection ? "weighted" : "mean";
    }
    if (!Number.isInteger(p.exposureIndex) || p.exposureIndex < 0 || p.exposureIndex >= C.vertices(p).length)
      fail("parameters.exposureIndex", "outside the selected TCP geometry");
    if (!C.validInputs(p)) fail("parameters", C.validate(p).join(" ") || "outside the supported model domain");
    if (p.timingMode === "components") p.overhead = C.cycleOverhead(p);
    return p;
  }
  function panelList(value, field, fullOrder = false) {
    if (!Array.isArray(value) || value.some(key => !keys.includes(key)) || new Set(value).size !== value.length ||
        (fullOrder && value.length !== keys.length)) fail(field, "expected unique source panel keys" + (fullOrder ? " covering A, B, S, C and D" : " from A, B, S, C, D"));
    return [...value];
  }
  function figureOf(input, current, defaultZipFormat) {
    const f = object(input, "figure");
    if (current) required(f, ["preset", "sciencePanel", "printWidthMm", "dpi", "zipFormat", "content"], "figure");
    const content = object(Object.hasOwn(f, "content") ? f.content : {}, "figure.content");
    if (current) required(content, [...Object.keys(contentDefaults), "panels", "panelOrder"], "figure.content");
    const flags = { ...contentDefaults };
    for (const key of Object.keys(flags)) {
      if (!Object.hasOwn(content, key)) continue;
      flags[key] = key === "panelLabelCase"
        ? choice(content[key], ["upper", "lower"], "figure.content." + key)
        : bool(content[key], "figure.content." + key);
    }
    if (Object.hasOwn(content, "reference")) bool(content.reference, "figure.content.reference");
    const panels = panelList(Object.hasOwn(content, "panels") ? content.panels :
      keys.filter(key => key !== "S" || content.reference !== false), "figure.content.panels");
    const panelOrder = panelList(Object.hasOwn(content, "panelOrder") ? content.panelOrder :
      [...panels, ...keys.filter(key => !panels.includes(key))], "figure.content.panelOrder", true);
    if (panelOrder.filter(key => panels.includes(key)).join() !== panels.join()) fail("figure.content.panels", "does not follow panelOrder");
    const options = { panels, panelOrder, ...flags };
    let scope = Object.hasOwn(f, "sciencePanel") ? f.sciencePanel : "full";
    if (!Object.hasOwn(f, "sciencePanel") && Object.hasOwn(f, "panel") && f.panel !== "full") {
      const labels = f.panelLabels || F.labels(options);
      scope = Object.keys(labels).find(key => labels[key] === f.panel) ?? f.panel;
    }
    choice(scope, ["full", ...panels], "figure.sciencePanel");
    const savedPreset = Object.hasOwn(f, "preset") ? f.preset : "publication";
    const migratedPreset = savedPreset === "manuscript" ? "publication" : savedPreset === "teaching" ? "presentation" : savedPreset;
    const preset = choice(migratedPreset, ["publication", "presentation"], "figure.preset");
    let printWidthMm = 240, dpi = 300;
    if (!current && Object.hasOwn(f, "panels")) {
      if (!Array.isArray(f.panels)) fail("figure.panels", "expected a panel manifest");
      const first = f.panels[0];
      if (first) {
        printWidthMm = first.printWidthMm ?? printWidthMm;
        dpi = first.dpi ?? dpi;
        for (const entry of f.panels) {
          object(entry, "figure.panels");
          if ((entry.printWidthMm ?? printWidthMm) !== printWidthMm || (entry.dpi ?? dpi) !== dpi)
            fail("figure.panels", "inconsistent physical settings across the panel files");
        }
      }
    }
    if (Object.hasOwn(f, "printWidthMm")) printWidthMm = f.printWidthMm;
    if (Object.hasOwn(f, "dpi")) dpi = f.dpi;
    number(printWidthMm, "figure.printWidthMm");
    if (printWidthMm < 100 || printWidthMm > 400) fail("figure.printWidthMm", "expected 100–400 mm");
    choice(dpi, [150, 300, 600], "figure.dpi");
    const zipFormat = choice(Object.hasOwn(f, "zipFormat") ? f.zipFormat : defaultZipFormat === undefined ? "both" : defaultZipFormat, ["both", "svg", "png"], "figure.zipFormat");
    return { preset, sciencePanel: scope, printWidthMm, dpi, zipFormat, content: options };
  }
  function workspaceOf(input) {
    if (input === undefined) return null;
    const w = object(input, "workspace"), result = {};
    if (Object.hasOwn(w, "controlMode")) result.controlMode = choice(w.controlMode, ["basic", "advanced"], "workspace.controlMode");
    for (const key of ["controlTrayOpen", "resultsTrayOpen", "appearanceMenuOpen"]) {
      if (Object.hasOwn(w, key)) result[key] = bool(w[key], "workspace." + key);
    }
    if (Object.hasOwn(w, "disclosures")) {
      object(w.disclosures, "workspace.disclosures");
      result.disclosures = Object.fromEntries(Object.entries(w.disclosures).map(([key, open]) => [key, bool(open, "workspace.disclosures." + key)]));
    }
    return result;
  }
  function disclosureEntries(doc) {
    return [...doc.querySelectorAll("#tab-explore details, #tab-export details")].map(el => {
      if (el.id) return ["id/" + el.id, el];
      const scope = el.closest("[data-science-panel]")?.dataset.sciencePanel || el.closest(".tab-panel").id;
      const label = el.querySelector(":scope > summary")?.textContent.trim().replace(/\s+/g, " ");
      return [scope + "/" + label, el];
    });
  }
  function captureWorkspace(doc) {
    return {
      controlMode: doc.querySelector('[data-control-mode][aria-selected="true"]')?.dataset.controlMode || "basic",
      disclosures: Object.fromEntries(disclosureEntries(doc).map(([key, el]) => [key, el.open])),
    };
  }
  function restoreWorkspace(doc, w) {
    if (!w) return;
    if (w.controlMode) doc.querySelector('[data-control-mode="' + w.controlMode + '"]')?.click();
    for (const [key, el] of disclosureEntries(doc)) {
      if (Object.hasOwn(w.disclosures || {}, key)) el.open = w.disclosures[key];
    }
    for (const [key, id] of [["controlTrayOpen", "controlTray"], ["resultsTrayOpen", "resultsTray"], ["appearanceMenuOpen", "appearanceMenu"]]) {
      if (Object.hasOwn(w, key) && doc.getElementById(id)) doc.getElementById(id).open = w[key];
    }
  }
  function describe(p, pre, mc, figure) {
    if (pre?.pending || pre?.provisional || mc?.provisional) fail("results", "wait for the complete calculation");
    const f = figureOf(figure, false);
    const options = { ...f.content, selected: f.sciencePanel };
    const caption = f.content.panels.length ? F.makeCaption(p, pre, mc, f.preset, options) : "Select at least one panel to compose a figure.";
    const metadata = F.makeMetadata(p, pre, mc, f.preset, options) +
      "\n\nPhysical output\nPrint width: " + f.printWidthMm + " mm\nPNG resolution: " + f.dpi + " dpi\nIndividual panel format: " + f.zipFormat;
    return { caption, modelParameters: F.parameterTable(p, pre, options), metadata };
  }
  // Small, deterministic damage check for the numeric archive and its replay settings.
  // Sort object properties so reindenting or reordering a JSON object's fields is harmless.
  function checksum(state) {
    const data = [state.parameters, state.sample_counts, state.geometry, state.acquisition, state.analytical, state.monte_carlo];
    const json = JSON.stringify(data, (_, value) => {
      if (value && typeof value === "object" && !Array.isArray(value))
        return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
      return value;
    });
    let hash = 2166136261;
    for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16).padStart(8, "0");
  }
  function capture({ parameters, preview, sample, figure, workspace, artwork, softwareVersion = "0.1.1" }) {
    if (!preview || preview.invalid || preview.pending || preview.provisional || !sample || sample.provisional) fail("results", "wait for matching analytical and seeded results");
    const p = parametersOf(parameters, true), f = figureOf(figure, false);
    const options = f.content, labels = F.labels(options);
    const vector = options.panels.length ? (artwork ?? F.svg(p, preview, sample, f.preset, f.sciencePanel, options)) : null;
    if (sample.seed !== p.seed || sample.N !== p.particles) fail("sample", "does not match current seed and particle count");
    const { durationMs, ...realization } = sample; // elapsed computer time is not experimental data
    const state = {
      schema, schemaVersion: 2, softwareVersion, equationsVersion: equations,
      model: { id: "brownian-poisson-geometric-tracking", photonRateMode: photonMode(p), timingMode: p.timingMode },
      units: { ...units }, parameterDefinitions, parameters: p,
      reproducibility: {
        randomGenerator: "xorshift32", seed: p.seed, trajectorySeedOffset: 124097,
        trajectorySteps: sample.trajectories.steps, checksumAlgorithm: "fnv1a32-json-sorted-v1",
      },
      figure: { ...f, panel: f.sciencePanel === "full" ? "full" : labels[f.sciencePanel],
        dimensions: vector ? F.artworkDimensions(vector) : null, panelLabels: labels },
      generatedAt: new Date().toISOString(), activePopulation: C.populationDescription(p),
      geometry: preview.g, acquisition: preview.timing,
      sample_counts: { generated: sample.N, detected: sample.detected, localized: sample.localized, retained: sample.retained },
      monte_carlo: realization,
      analytical: {
        absoluteRetention: preview.idealAbsolute, meanRetainedD: preview.meanRetained,
        effectiveRateKHz: preview.effectiveRate, expectedStages: preview.expectedStages,
        xs: preview.xs, truth: preview.trueY, observed: preview.observed, retention: preview.weights,
        stage_probabilities: preview.stats, gridD: preview.gridD, gridPsi: preview.gridPsi, heat: preview.heat,
        contour: preview.contour, contourPath: preview.contourPath,
        densityDrawing: preview.densityDrawing, displayNormalization: preview.displayNormalization,
        selected: preview.selected, quadratureError: preview.quadratureError, populationBounds: preview.popBounds,
      },
      ...describe(p, preview, sample, f),
    };
    if (workspace != null) state.workspace = workspaceOf(workspace);
    state.reproducibility.numericalChecksum = checksum(state);
    return state;
  }
  function verifyArchivedFigure(stored, figure) {
    required(stored, ["dimensions", "panel", "panelLabels"], "figure");
    const labels = F.labels(figure.content);
    object(stored.panelLabels, "figure.panelLabels");
    if (Object.keys(stored.panelLabels).length !== Object.keys(labels).length ||
        Object.entries(labels).some(([key, label]) => stored.panelLabels[key] !== label))
      fail("figure.panelLabels", "does not describe the selected source panels in figure order");
    const expectedPanel = figure.sciencePanel === "full" ? "full" : labels[figure.sciencePanel];
    choice(stored.panel, [expectedPanel], "figure.panel");
    if (!figure.content.panels.length) {
      if (stored.dimensions !== null) fail("figure.dimensions", "expected null for an empty composition");
      return;
    }
    object(stored.dimensions, "figure.dimensions");
    for (const axis of ["width", "height"]) {
      if (number(stored.dimensions[axis], "figure.dimensions." + axis) <= 0)
        fail("figure.dimensions." + axis, "expected a positive size");
    }
  }
  function verifyArchivedData(state, parameters) {
    object(state.geometry, "geometry");
    object(state.acquisition, "acquisition");
    const a = object(state.analytical, "analytical");
    if (!Array.isArray(a.xs) || !a.xs.length) fail("analytical.xs", "missing diffusion coordinates");
    for (const key of ["truth", "observed", "retention", "stage_probabilities"])
      if (!Array.isArray(a[key]) || a[key].length !== a.xs.length) fail("analytical." + key, "must match the diffusion coordinate count");
    if (!Array.isArray(a.gridD) || !Array.isArray(a.gridPsi) || a.gridD.length < 2 || a.gridPsi.length < 2 ||
        !Array.isArray(a.heat) || a.heat.length !== a.gridPsi.length ||
        a.heat.some(row => !Array.isArray(row) || row.length !== a.gridD.length ||
          row.some(value => value !== null && (!Number.isFinite(value) || value < 0 || value > 1))))
      fail("analytical.heat", "expected a probability or null for each (gridPsi, gridD) coordinate");
    const sample = object(state.monte_carlo, "monte_carlo");
    if (sample.seed !== parameters.seed || sample.N !== parameters.particles) fail("monte_carlo", "does not match the selected seed or population size");
    const counts = object(state.sample_counts, "sample_counts");
    let previous = sample.N;
    for (const [key, alias] of [["generated", "N"], ["detected", "detected"], ["localized", "localized"], ["retained", "retained"]]) {
      const value = counts[key];
      if (!Number.isSafeInteger(value) || value < 0 || value > previous || value !== sample[alias])
        fail("sample_counts." + key, "inconsistent stage count");
      previous = value;
    }
    const paths = object(sample.trajectories, "monte_carlo.trajectories");
    if (!Array.isArray(paths.paths) || paths.paths.length !== parameters.trajectoryCount ||
        paths.steps !== state.reproducibility.trajectorySteps)
      fail("monte_carlo.trajectories", "does not match the realized path count or simulation step count");
  }
  function verifyUnits(input) {
    object(input, "units");
    const specs = {
      length: ["nm"], time: ["us"], D: ["um2/s"], diffusion: ["um2/s"],
      rate: ["khz"], photonRate: ["khz"], diffusionDensity: ["s/um2"], probability: ["1", "fraction"],
    };
    for (const [field, allowed] of Object.entries(specs)) {
      if (!Object.hasOwn(input, field)) continue;
      const value = input[field];
      const normalized = typeof value === "string"
        ? value.normalize("NFKC").toLowerCase().replace(/[μµ]/g, "u").replace(/[\^\s]/g, "")
        : "";
      if (!allowed.includes(normalized)) fail("units." + field, "incompatible unit " + String(value));
    }
  }
  function read(raw) {
    object(raw, "snapshot");
    const current = raw.schema === schema;
    if (Object.hasOwn(raw, "schema") && !current && (typeof raw.schema !== "string" || !/^MINFLUX-Tracking-Explorer\/1\.\d$/.test(raw.schema)))
      fail("schema", "unsupported tracking snapshot version " + String(raw.schema));
    if (Object.hasOwn(raw, "schemaVersion") && (!current || raw.schemaVersion !== 2)) fail("schemaVersion", "unsupported version");
    if (current && raw.schemaVersion !== 2) fail("schemaVersion", "expected 2");
    if (Object.hasOwn(raw, "equationsVersion") && raw.equationsVersion !== equations) fail("equationsVersion", "unsupported scientific model " + String(raw.equationsVersion));
    const wrapped = Object.hasOwn(raw, "parameters");
    if ((current || Object.hasOwn(raw, "schema") || Object.hasOwn(raw, "figure")) && !wrapped)
      fail("parameters", "missing tracking parameter object");
    const parameters = parametersOf(wrapped ? raw.parameters : raw, current);
    if (current) required(raw, ["figure", "equationsVersion", "model", "reproducibility", "units", "sample_counts", "monte_carlo", "analytical", "geometry", "acquisition"], "snapshot");
    const figure = figureOf(Object.hasOwn(raw, "figure") ? raw.figure : {}, current, raw.format);
    const workspace = workspaceOf(raw.workspace);
    if (!current && Object.hasOwn(raw, "units")) verifyUnits(raw.units);
    if (current) {
      object(raw.model, "model");
      choice(raw.model.id, ["brownian-poisson-geometric-tracking"], "model.id");
      choice(raw.model.photonRateMode, [photonMode(parameters)], "model.photonRateMode");
      choice(raw.model.timingMode, [parameters.timingMode], "model.timingMode");
      object(raw.units, "units");
      for (const [key, unit] of Object.entries(units)) choice(raw.units[key], [unit], "units." + key);
      const replay = object(raw.reproducibility, "reproducibility");
      choice(replay.randomGenerator, ["xorshift32"], "reproducibility.randomGenerator");
      choice(replay.seed, [parameters.seed], "reproducibility.seed");
      choice(replay.trajectorySeedOffset, [124097], "reproducibility.trajectorySeedOffset");
      choice(replay.trajectorySteps, [260], "reproducibility.trajectorySteps");
      choice(replay.checksumAlgorithm, ["fnv1a32-json-sorted-v1"], "reproducibility.checksumAlgorithm");
      verifyArchivedFigure(raw.figure, figure);
      verifyArchivedData(raw, parameters);
      if (checksum(raw) !== replay.numericalChecksum) fail("reproducibility.numericalChecksum", "archived numerical data or effective parameters have changed");
    }
    return { parameters, figure, workspace, defaultsApplied: !current };
  }
  const api = { schema, capture, read, describe, captureWorkspace, restoreWorkspace };
  root.MFXSnapshot = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
