/* Reactive application state, interaction, asynchronous versioned Monte Carlo, and exports. */
(function (root) {
  "use strict";
  const C = root.MFXCore,
    E = root.MFXEngine,
    G = root.MFXCharts,
    F = root.MFXExport;
  const $ = (id) => document.getElementById(id);
  const controlElements = Array.from(document.querySelectorAll("[data-key]")),
    panelMenus = Array.from(document.querySelectorAll(".panel-picker select")),
    displayElements = Array.from(document.querySelectorAll("[data-display]")),
    emitterControls = controlElements.filter((el) =>
      ["emitterX", "emitterY"].includes(el.dataset.key),
    ),
    opticalColorStates = Array.from(
      document.querySelectorAll("[data-color-state]"),
    ),
    clockElements = Array.from(document.querySelectorAll("[data-clock]")),
    rangeElements = Array.from(document.querySelectorAll(".population-range")),
    momentElements = Array.from(
      document.querySelectorAll(".population-moments"),
    ),
    displayFormatter = new Intl.NumberFormat("en-US", {
      maximumFractionDigits: 3,
    });
  const writeText = (el, value) => {
    if (el && el.textContent !== value) el.textContent = value;
  };
  const splitValues = new Map();
  function writeRatioPercent(id, ratio, percent) {
    const el = $(id);
    let parts = splitValues.get(id);
    if (!parts) {
      parts = [document.createElement("span"), document.createElement("span")];
      parts[0].className = "yield-ratio";
      parts[1].className = "yield-percent";
      el.replaceChildren(...parts);
      splitValues.set(id, parts);
    }
    writeText(parts[0], ratio);
    writeText(parts[1], percent);
    el.setAttribute("aria-label", [ratio, percent].filter(Boolean).join(", "));
  }
  let params = { ...C.defaults };
  let numericInputSource = null;
  const runtimeWarnings = new Set();
  let preview = null, mc = null, sequence = 0, frame = 0;
  let previewError = "", sampleError = "", calculationStage = "queued";
  const formatterCache = new Map();
  const formatNumber = (v, d = 2) => {
    if (!Number.isFinite(v)) return "undefined";
    if (!formatterCache.has(d))
      formatterCache.set(
        d,
        new Intl.NumberFormat("en-US", {
          minimumFractionDigits: d,
          maximumFractionDigits: d,
        }),
      );
    return formatterCache.get(d).format(v);
  };
  const numberKeys = [
    "L",
    "fwhm",
    "selectedD",
    "psi",
    "dmin",
    "dmax",
    "mean",
    "sd",
    "truncLower",
    "truncUpper",
    "safety",
    "photons",
    "dwell",
    "overhead",
    "N_TCP",
    "gamma_CFR",
    "t_EOD",
    "maxCycles",
    "updates",
    "guard",
    "q",
    "particles",
    "seed",
    "emitterX",
    "emitterY",
    "detectionFwhm",
    "repositionOverhead",
    "exposureIndex",
    "fontSize",
    "legendFontSize",
    "legendFontWeight",
    "annotationFontWeight",
    "bLineWidth",
    "lineWidth",
    "gridWidth",
    "gridWidthA",
    "gridWidthB",
    "spatialScale",
    "viewDMin",
    "viewDMax",
    "viewRateMin",
    "viewRateMax",
    "densityMax",
    "referenceMax",
    "trajectoryCount",
    "pathsShown",
  ];
  const canonicalPanels = ["A", "B", "S", "C", "D"];
  let exportPanelOrder = [...canonicalPanels],
    exportPanelsEnabled = new Set(canonicalPanels),
    draggingPanel = null;
  function renderPanelTable(focusKey) {
    const labels = F.panelLabels(true);
    $("panelOrderRows").innerHTML = exportPanelOrder
      .map(
        (key, i) =>
          `<tr draggable="false" tabindex="0" data-panel-key="${key}" aria-label="${labels[key]} ${F.names[key]}"><td><input type="checkbox" data-panel-include="${key}" aria-label="Include app panel ${labels[key]}" ${exportPanelsEnabled.has(key) ? "checked" : ""}/></td><td>${labels[key]} · ${F.names[key]}</td><td><button type="button" data-move="-1" aria-label="Move app panel ${labels[key]} up" ${i === 0 ? "disabled" : ""}>↑</button><button type="button" data-move="1" aria-label="Move app panel ${labels[key]} down" ${i === 4 ? "disabled" : ""}>↓</button></td></tr>`,
      )
      .join("");
    updatePanelSelectionStatus();
    if (focusKey)
      $("panelOrderRows")
        .querySelector(`[data-panel-key="${focusKey}"]`)
        .focus({ preventScroll: true });
  }
  function updatePanelSelectionStatus() {
    const count = exportPanelsEnabled.size;
    $("panelSelectionStatus").textContent = count
      ? `${count} ${count === 1 ? "panel" : "panels"} selected. Letters follow the displayed order.`
      : "Select at least one panel to export.";
  }
  function moveExportPanel(key, target) {
    const from = exportPanelOrder.indexOf(key);
    if (from < 0 || from === C.clamp(target, 0, exportPanelOrder.length - 1)) return;
    exportPanelOrder.splice(from, 1);
    exportPanelOrder.splice(C.clamp(target, 0, 4), 0, key);
    renderPanelTable(key);
    queueExportPreview();
  }
  function installPanelTable() {
    const body = $("panelOrderRows");
    renderPanelTable();
    body.addEventListener("change", (e) => {
      const key = e.target.dataset.panelInclude;
      if (!key) return;
      e.target.checked
        ? exportPanelsEnabled.add(key)
        : exportPanelsEnabled.delete(key);
      updatePanelSelectionStatus();
      if (exportPanelsEnabled.size) queueExportPreview();
      else refreshExportPreview();
    });
    body.addEventListener("click", (e) => {
      const button = e.target.closest("[data-move]");
      if (button) {
        const key = button.closest("tr").dataset.panelKey;
        moveExportPanel(
          key,
          exportPanelOrder.indexOf(key) + Number(button.dataset.move),
        );
      }
    });
    body.addEventListener("keydown", (e) => {
      if (e.altKey && ["ArrowUp", "ArrowDown"].includes(e.key)) {
        e.preventDefault();
        const key = e.target.closest("tr").dataset.panelKey;
        moveExportPanel(
          key,
          exportPanelOrder.indexOf(key) + (e.key === "ArrowUp" ? -1 : 1),
        );
      }
    });
    let pointerDrag = null;
    body.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button,input") || e.button !== 0) return;
      const row = e.target.closest("tr");
      if (!row) return;
      pointerDrag = {
        key: row.dataset.panelKey,
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        moved: false,
      };
      body.setPointerCapture?.(e.pointerId);
    });
    body.addEventListener("pointermove", (e) => {
      if (!pointerDrag) return;
      if (
        Math.hypot(e.clientX - pointerDrag.x, e.clientY - pointerDrag.y) > 5
      ) {
        pointerDrag.moved = true;
        e.preventDefault();
      }
    });
    body.addEventListener("pointerup", (e) => {
      if (!pointerDrag) return;
      const drag = pointerDrag;
      pointerDrag = null;
      body.releasePointerCapture?.(drag.id);
      const target = document
        .elementFromPoint(e.clientX, e.clientY)
        ?.closest("tr[data-panel-key]");
      if (drag.moved && target)
        moveExportPanel(
          drag.key,
          exportPanelOrder.indexOf(target.dataset.panelKey),
        );
    });
    body.addEventListener("pointercancel", () => (pointerDrag = null));
    body.addEventListener("dragstart", (e) => {
      draggingPanel = e.target.closest("tr")?.dataset.panelKey;
      if (draggingPanel) {
        e.dataTransfer.setData("text/plain", draggingPanel);
        e.dataTransfer.effectAllowed = "move";
        e.target.closest("tr").classList.add("dragging");
      }
    });
    body.addEventListener("dragover", (e) => {
      if (draggingPanel) e.preventDefault();
    });
    body.addEventListener("drop", (e) => {
      e.preventDefault();
      const target = e.target.closest("tr")?.dataset.panelKey;
      if (draggingPanel && target)
        moveExportPanel(draggingPanel, exportPanelOrder.indexOf(target));
      draggingPanel = null;
    });
    body.addEventListener("dragend", () => {
      draggingPanel = null;
      renderPanelTable();
    });
  }
  function applyControls() {
    if (root.MFInterface) queueMicrotask(() => root.MFInterface.syncRanges());
    document
      .querySelectorAll("[data-timing-mode]")
      .forEach((el) =>
        el.setAttribute(
          "aria-pressed",
          String(el.dataset.timingMode === params.timingMode),
        ),
      );
    document
      .querySelectorAll("[data-timing-part]")
      .forEach(
        (el) =>
          (el.hidden =
            el.dataset.timingPart !== "shared" &&
            el.dataset.timingPart !== params.timingMode),
      );
    $("photonModeNote").textContent = params.detectionWeighted
      ? "The on-axis rate is weighted by collection at the starting position, then held fixed for every cycle and update."
      : "The detected rate stays fixed as the particle moves.";
    document
      .querySelectorAll(".population-truncated")
      .forEach((el) => (el.hidden = params.popMode !== "truncnormal"));
    const countCapacity = Math.max(params.maxCycles, params.updates) + 5;
    controlElements
      .filter((el) => ["maxCycles", "updates"].includes(el.dataset.key))
      .forEach(
        (el) =>
          (el.max = Number.isSafeInteger(countCapacity)
            ? countCapacity
            : Number.MAX_SAFE_INTEGER),
      );
    controlElements
      .filter((el) => el.dataset.key === "N_TCP")
      .forEach(
        (el) =>
          (el.max = Math.max(
            100,
            Math.min(Number.MAX_SAFE_INTEGER, params.N_TCP + 5),
          )),
      );
    for (const key of ["truncLower", "truncUpper"])
      controlElements
        .filter((el) => el.dataset.key === key && el.type === "range")
        .forEach((el) => (el.max = Math.max(25, params[key] * 1.1)));
    const theme = params.darkMode ? "dark" : "bright";
    const familyRoot = document.documentElement;
    if (familyRoot.dataset.familyDark !== String(params.darkMode))
      familyRoot.dataset.familyDark = String(params.darkMode);
    if (familyRoot.dataset.familyCb !== String(params.colorBlind))
      familyRoot.dataset.familyCb = String(params.colorBlind);
    if (document.body.dataset.theme !== theme)
      document.body.dataset.theme = theme;
    document.body.dataset.colorblind = String(params.colorBlind);
    if (document.body.dataset.format !== params.layoutStyle)
      document.body.dataset.format = params.layoutStyle;
    if (params.timingMode === "components")
      params.overhead = C.cycleOverhead(params);
    controlElements.forEach((el) => {
      if (el.dataset.key === "legendPlacement")
        el.disabled = params.legendMode !== "matplotlib";
      if (el.dataset.key === "overhead")
        el.disabled = params.timingMode === "components";
      if (["N_TCP", "gamma_CFR", "delta_CFR", "t_EOD"].includes(el.dataset.key))
        el.disabled = params.timingMode !== "components";
    });
    if ($("timingReadout"))
      $("timingReadout").textContent = Number.isFinite(C.cycleTime(params))
        ? `One-cycle elapsed time: ${C.cycleTime(params).toFixed(2)} µs = ${params.dwell} µs integration + ${C.cycleOverhead(params).toFixed(2)} µs cycle cost + ${params.repositionOverhead} µs estimation/repositioning.`
        : "Enter finite timing values.";
    clockElements.forEach((el) => {
      el.disabled = false;
      el.dataset.tip = "Sets per-visit steering and per-update repositioning delays.";
    });
    const family = root.MFXScene.fontFamily(params);
    if (
      document.documentElement.style.getPropertyValue("--ui-family") !== family
    )
      document.documentElement.style.setProperty("--ui-family", family);
    const stageColors = root.MFXScene.panelPalette("D", params),
      opticalColors = root.MFXScene.opticalPalette(params);
    if (
      document.documentElement.style.getPropertyValue("--figure-font") !==
      params.fontSize + "px"
    )
      document.documentElement.style.setProperty(
        "--figure-font",
        params.fontSize + "px",
      );
    for (const [id, col] of [
      ["barDetected", stageColors.Scout],
      ["barLocalized", stageColors.First],
      ["barRetained", stageColors.Retained],
    ])
      if ($(id)) $(id).style.background = col;
    const fieldMenu = $("opticalMode");
    const n = C.vertices(params).length;
    if (fieldMenu.dataset.exposures !== String(n)) {
      const group = document.createElement("optgroup");
      group.label = "Single exposure";
      for (let i = 0; i < n; i++) {
        const option = document.createElement("option");
        option.value = "single:" + i;
        option.textContent = option.dataset.short = "Exposure q" + i;
        group.append(option);
      }
      fieldMenu.querySelector("optgroup, option[value^='single:']").replaceWith(group);
      fieldMenu.dataset.exposures = String(n);
    }
    params.exposureIndex = C.clamp(params.exposureIndex, 0, n - 1);
    fieldMenu.value = params.opticalMode === "single" ? "single:" + params.exposureIndex : params.opticalMode;

    controlElements.forEach((el) => {
      const v = params[el.dataset.key];
      if (
        el.dataset.numeric === "decimal" &&
        el !== numericInputSource &&
        Number.isFinite(v)
      )
        el.setCustomValidity("");
      if (el.tagName === "SELECT" && el.dataset.key === "detectionWeighted") {
        el.value = String(params.detectionWeighted);
      } else if (el.type === "checkbox") {
        if (el.checked !== !!v) el.checked = !!v;
      } else if (el.type === "color" && /^[absce]Color/.test(el.dataset.key)) {
        const color = root.MFXScene.controlColor(params, el.dataset.key);
        if (el.value !== color) el.value = color;
      } else if (
        el.type === "color" ||
        el.type === "range" ||
        el.type === "number" ||
        el.dataset.numeric === "decimal" ||
        el.tagName === "SELECT"
      )
        if (
          el !== numericInputSource &&
          el.value !== String(v) &&
          (el.dataset.numeric !== "decimal" || Number.isFinite(v))
        )
          el.value =
            el.dataset.key === "overhead"
              ? Number(Number(v).toPrecision(12))
              : v;
    });
    for (const menu of panelMenus)
      writeText(menu.previousElementSibling, menu.selectedOptions[0]?.dataset.short || "");
    opticalColorStates.forEach((el) => {
      writeText(el, params[el.dataset.colorState] || "Automatic");
    });
    controlElements
      .filter((el) => el.dataset.key === "pathsShown")
      .forEach((el) => (el.max = params.trajectoryCount));
    root.MFXLegends?.update(document, params, preview);
    rangeElements.forEach((e) => (e.hidden = params.popMode !== "range"));
    momentElements.forEach((e) => (e.hidden = params.popMode === "range"));
    $("populationMomentsLabel").textContent =
      params.popMode === "truncnormal"
        ? "Parent normal mean / SD · µm²/s"
        : "Population mean / SD · µm²/s";
    $("actualMoments").textContent =
      params.popMode === "truncnormal"
        ? (() => {
            const z = C.actualMoments(params);
            return Number.isFinite(z.mean) && Number.isFinite(z.sd)
              ? `After truncation: mean ${z.mean.toFixed(3)}, SD ${z.sd.toFixed(3)} µm²/s`
              : "Enter a finite parent mean and positive standard deviation.";
          })()
        : params.popMode === "lognormal"
          ? "Mean and SD are moments of the resulting positive lognormal law."
          : "";
    displayElements.forEach((el) => {
      const value = Number(params[el.dataset.display]);
      writeText(
        el,
        Number.isFinite(value) ? displayFormatter.format(value) : "-",
      );
    });
  }
  // Pointer/keyboard motion changes only these coordinates. Avoid revisiting
  // fonts, palettes, population moments and all other controls on every move.
  function syncEmitterControls() {
    if (root.MFInterface) queueMicrotask(() => root.MFInterface.syncRanges());
    emitterControls.forEach((el) => {
      const value = String(params[el.dataset.key]);
      if (el.value !== value) el.value = value;
    });
  }
  function setParam(k, value, fast = false) {
    if (k === "detectionWeighted") value = value === true || value === "true";
    params[k] = numberKeys.includes(k)
      ? typeof value === "string" && value.trim() === ""
        ? NaN
        : Number(value)
      : value;
    if (k === "pathsShown")
      params.pathsShown = C.clamp(
        Math.round(params.pathsShown),
        1,
        params.trajectoryCount,
      );
    if (k === "trajectoryCount")
      params.pathsShown = Math.min(
        params.pathsShown,
        Math.round(params.trajectoryCount),
      );
    if (
      k === "photons" ||
      k === "maxCycles" ||
      k === "updates" ||
      k === "particles" ||
      k === "trajectoryCount" ||
      k === "pathsShown" ||
      k === "seed"
    )
      params[k] = Math.round(params[k]);
    const displayKeys = [
      "color",
      "useDetection",
      "opticalMode",
      "exposureIndex",
      "darkMode",
      "colorBlind",
      "layoutStyle",
      "legendMode",
      "fontSize",
      "legendFontSize",
      "legendFontWeight",
      "annotationFontWeight",
      "legendRounded",
      "legendPlacement",
      "bLineWidth",
      "fontFamily",
      "lineWidth",
      "heatmapNorm",
      "gridA",
      "gridB",
      "gridColor",
      "gridWidth",
      "gridColorA",
      "gridColorB",
      "gridWidthA",
      "gridWidthB",
      "spatialScale",
      "referenceMax",
      "referenceMode",
      "reference3D",
      "pathsShown",
      "densityMax",
      "viewDMin",
      "viewDMax",
      "viewRateMin",
      "viewRateMax",
      "metric",
      "q",
    ];
    if (k === "detectionFwhm" && !params.detectionWeighted) displayKeys.push(k);
    // Keep range endpoints valid without silently transforming populations; show warnings for invalid input.
    applyControls();
    if (
      displayKeys.includes(k) ||
      k.startsWith("show") ||
      /^[absce]Color/.test(k)
    ) {
      if (preview?.invalid) {
        recompute(fast);
        return;
      }
      if (!C.validInputs(params)) {
        recompute(fast);
        return;
      }
      if (
        [
          "viewDMin",
          "viewDMax",
          "viewRateMin",
          "viewRateMax",
          "metric",
          "q",
        ].includes(k) ||
        preview?.invalid
      ) {
        requestPreview();
        return;
      }
      showSummary();
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
      return;
    }
    recompute(
      fast,
      ["seed", "particles", "trajectoryCount"].includes(k),
    );
  }
  const resultValue = (number, digits, unit = "") =>
    Number.isFinite(number) ? formatNumber(number, digits) + unit : "Undefined";
  const probability = value => {
    if (!Number.isFinite(value)) return "Undefined";
    const percent = 100 * value;
    return percent > 0 && percent < 0.005
      ? percent.toExponential(2) + "%" : resultValue(percent, 2, "%");
  };

  function fillResults(values) {
    for (const [id, value] of Object.entries(values)) writeText($(id), value);
  }

  function showStatusRow(row, state, value, detail) {
    if (row.dataset.level !== state.level) {
      row.dataset.level = state.level;
      row.querySelector("use").setAttribute("href", "#status-icon-" + state.level);
    }
    writeText(value, state.label);
    writeText(detail, state.detail);
    detail.hidden = !state.detail;
  }

  function updateStatus() {
    const {model, calculation, more: extra, level} =
      root.MFXStatus.describe(preview, mc, runtimeWarnings, previewError, sampleError, calculationStage, params.particles);
    $("modelStatus").dataset.level = level;
    showStatusRow($("modelCheck"), model, $("warningCount"), $("firstWarning"));
    showStatusRow($("calculationCheck"), calculation, $("status"), $("calculationDetail"));
    $("status").dataset.status = calculation.level === "clear" ? "good" : calculation.level;
    const more = $("moreWarnings");
    more.hidden = !extra.length;
    const kind = model.level === "error" ? "message" : "warning";
    writeText($("moreWarningCount"), extra.length + " more " + kind + (extra.length === 1 ? "" : "s"));
    const list = $("warningList");
    if (list.childElementCount !== extra.length ||
        extra.some((text, i) => list.children[i].textContent !== text)) {
      list.replaceChildren(...extra.map(text => {
        const message = document.createElement("p");
        message.textContent = text;
        return message;
      }));
    }
    writeText($("statusAnnouncement"), [
      "Calculations " + calculation.label.toLowerCase() + ".",
      calculation.detail,
      "Model status " + model.label.toLowerCase() + ".",
      model.level === "warning" || model.level === "error" ? model.detail : "",
    ].filter(Boolean).join(" "));
  }

  function showOpticsAndPaths() {
    const g = preview.g, sample = mc?.trajectories;
    const timed = Number.isFinite(preview.timing.meanUs);
    const T = timed ? preview.timing.meanUs : C.cycleTime(params);
    const pathCount = key => sample ? sample.counts[key] + " / " + sample.paths.length : "…";
    fillResults({
      hudPeak: resultValue(g.rho, 1, " nm"),
      hudSafe: resultValue(g.radius, 1, " nm"),
      hudRadius: resultValue(g.effectiveRadius, 1, " nm"),
      hudOffset: resultValue(g.offset, 1, " nm"),
      hudCollection: probability(C.detectionEfficiency(params.emitterX, params.emitterY, params)),
      pathSurvived: pathCount("survived"),
      pathReturned: pathCount("returned"),
      pathEscaped: pathCount("escaped"),
      pathsShownValue: !params.showTrajectories ? "0" : sample ? String(Math.min(params.pathsShown, sample.paths.length)) : "…",
      pathStep: sample ? resultValue(sample.dt, 3, " µs") : "…",
      pathTime: resultValue(T / 1000, 3, " ms"),
      pathStay: resultValue(C.survival(params.selectedD, T, g.effectiveRadius), 3),
      pathInside: resultValue(C.endpoint(params.selectedD, T, g.radius), 3),
    });
    $("pathClockNote").hidden = timed;
  }

  function showAcquisition() {
    const s = preview.selected, t = preview.timing, stages = preview.expectedStages;
    fillResults({
      hudD: resultValue(params.selectedD, 2, " µm²/s"),
      hudScout: probability(s.initial),
      hudLocal: probability(s.local),
      hudSelected: probability(s.retained),
      retentionLabel: "Retained (" + params.updates + (params.updates === 1 ? " update)" : " updates)"),
      expectedScout: stages ? probability(stages.detected) : "…",
      expectedFirst: stages ? probability(stages.localized) : "…",
      hudYield: stages ? probability(stages.retained) : "…",
      hudMean: stages ? resultValue(preview.meanRetained, 3, " µm²/s") : "…",
      hudRate: resultValue(preview.effectiveRate, 1, " kHz"),
      hudComplete: t.completion === 0 && Number.isFinite(t.meanCycles)
        ? "Below numeric range" : probability(t.completion),
      hudTimeout: probability(t.timeout),
      hudTime: resultValue(Number.isFinite(t.meanUs) ? t.meanUs / 1000 : NaN, 3, " ms"),
      hudCycles: resultValue(t.meanCycles, 3),
      hudAllCycles: resultValue(t.spentCycles, 3),
      hudAllTime: resultValue(t.spentUs / 1000, 3, " ms"),
    });
    $("analyticZero").hidden = !stages || preview.meanRetained !== null;
  }

  function showDiffusionSample() {
    const sample = preview.invalid ? null : mc;
    const empty = preview.invalid ? "-" : "…";
    for (const [key, field] of [["Detected", "detected"], ["Localized", "localized"], ["Retained", "retained"]]) {
      const fraction = sample ? sample[field] / sample.N : 0;
      $("bar" + key).style.width = (100 * fraction) + "%";
      writeRatioPercent("bar" + key + "Value",
        sample ? sample[field].toLocaleString("en-US") + " / " + sample.N.toLocaleString("en-US") : empty,
        sample ? probability(fraction) : "");
    }
    const interval = sample?.confidence.retained;
    const conditional = (k, n) => n ? probability(k / n) : "Undefined";
    fillResults({
      confidenceText: interval ? interval.map(v => formatNumber(100 * v, 1)).join("–") + "%" : empty,
      sampleMean: sample ? resultValue(sample.retainedMeanD, 3, " µm²/s") : empty,
      sampleFirstGivenScout: sample ? conditional(sample.localized, sample.detected) : empty,
      sampleRetGivenFirst: sample ? conditional(sample.retained, sample.localized) : empty,
    });
    const message = preview.invalid ? "" : !sample ? "Awaiting the current sample."
      : sample.retained === 0 ? "No particles were retained in this sample." : "";
    writeText($("sampleNote"), message);
    $("sampleNote").hidden = !message;
  }

  function showSummary() {
    writeText($("rateParameterLabel"), params.detectionWeighted ? "Nominal photon rate ψ₀ (kHz)" : "Effective photon rate ψ (kHz)");
    writeText($("rateParameterNote"), params.detectionWeighted ? "Collection-weighted rate at the starting position." : "Fixed detected rate, independent of the optical display.");
    writeText($("rateModeDescription"), params.detectionWeighted
      ? "Collection at the starting position sets the detected rate for every cycle."
      : "The detected photon rate stays fixed across positions and optical display modes.");
    root.MFXLegends.update(document, params, preview);
    updateStatus();
    if (!preview) { updateExportAvailability(); return; }
    if (preview.invalid) {
      document.querySelectorAll(".result-card [data-result]").forEach(el => writeText(el, "-"));
      writeText($("retentionLabel"), "Full retention");
      $("pathClockNote").hidden = $("analyticZero").hidden = true;
    } else {
      showOpticsAndPaths();
      showAcquisition();
    }
    showDiffusionSample();
    updateExportAvailability();
  }
  function updateExportAvailability() {
    const ready = resultsReady();
    if (!ready) {
      if (pendingPreviewUrl) { cancelPendingImage(); proof = null; }
      enableProofActions(false);
    }
    $("exportJson").disabled = !ready || !printWidthValid();
    $("exportData").disabled = !ready || dataBusy;
    $("exportPanelZip").disabled = !ready || zipBusy || !exportPanelsEnabled.size;
    writeText($("exportReady"), ready ? "" : preview?.invalid ? "Check the experiment settings." : "Calculating the current experiment…");
  }


  function draw() {
    frame = 0;
    if (!preview) return;
    if ($("tab-explore").hidden) {
      if (!$("tab-export").hidden) refreshExportPreview();
      return;
    }
    if (calculationStage === "queued" && lastDisplayParams && !preview.invalid) {
      drawRequestedPoint();
      return;
    }
    G.drawAll(params, preview, mc);
  }
  function workerURL() {
    const source = [installTrackingSpectral, installTrackingCore, installTrackingEngine, installTrackingWorker]
      .map(initialize => '(' + initialize.toString() + ')();')
      .join('\n');
    return URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  }
  function scheduleDraw() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function resultsReady() {
    return calculationStage === "complete" && !!mc && !!preview && !preview.invalid &&
      !preview.pending && !preview.provisional && !mc.provisional;
  }
  let sharedWorkerURL = null;
  let workersAvailable = true;
  const coarseLane = {worker: null, active: null};
  const fullLane = {worker: null, active: null};
  let nextCoarseTask = null, coarseFrame = 0, fullTimer = 0;
  let exactAnalysis = null, exactSample = null, lastDisplayParams = null;
  let samplePrefix = null, refiningId = 0, fieldRefiningId = 0;
  let fieldDrag = null, opticalDrag = null;

  function stopLane(lane) {
    lane.worker?.terminate();
    lane.worker = null;
    lane.active = null;
  }
  function stopCalculations() {
    stopLane(fullLane);
    stopLane(coarseLane);
    if (coarseFrame) cancelAnimationFrame(coarseFrame);
    clearTimeout(fullTimer);
    nextCoarseTask = null;
    coarseFrame = fullTimer = 0;
  }
  function isCurrent(task) {
    return task.id === sequence && !(task.coarse && (calculationStage === "complete" || fieldRefiningId === task.id));
  }
  function commitPass(task, result) {
    if (!isCurrent(task)) return;
    previewError = "";
    if (result.field) {
      // The full sample and quantitative curves were committed with the intermediate map.
      // Patch only the map so this pass never duplicates or resamples their values.
      const {provisional, ...analysis} = preview;
      result.preview = {...analysis, ...result.field};
    }
    const refinesField = !task.coarse && !!result.preview?.provisional;
    if (task.coarse) samplePrefix = result.continuation || null;
    else {
      samplePrefix = null;
      if (result.preview && !refinesField) {
        exactAnalysis = result.preview;
        E.rememberField(task.params, exactAnalysis);
      }
      if (result.sample) exactSample = result.sample;
    }
    preview = result.preview || exactAnalysis;
    mc = result.sample || exactSample;
    lastDisplayParams = task.params;
    calculationStage = refinesField ? "refining"
      : task.coarse ? (refiningId === task.id ? "refining" : "preview") : "complete";
    if (refinesField) fieldRefiningId = task.id;
    showSummary();
    if (task.coarse && !frame) draw(); else scheduleDraw();
    if (refinesField) {
      const field = {lo: preview.displayDMin, hi: preview.displayDMax};
      inWorker(fullLane, {id: task.id, params: task.params, field});
    }
  }
  function calculateHere(task) {
    if (!isCurrent(task)) return;
    function failed(error) {
      if (!isCurrent(task)) return;
      previewError = "Calculation failed. " + error.message;
      updateStatus();
    }
    try {
      if (!task.field) {
        commitPass(task, E.calculate(task.params, task.analysis, task.sample, task.coarse, task.prefix, !task.coarse));
        return;
      }
      // Local/offline browsers can disallow workers. Yield between rows so a new
      // gesture can supersede the fine mesh without waiting for the old field.
      const rows = E.fieldRows(task.params, task.field.lo, task.field.hi);
      function slice() {
        if (!isCurrent(task)) return;
        try {
          const end = performance.now() + 7;
          do {
            const step = rows.next();
            if (step.done) { commitPass(task, {field: step.value}); return; }
          } while (performance.now() < end);
          setTimeout(slice, 0);
        } catch (error) { failed(error); }
      }
      slice();
    } catch (error) { failed(error); }
  }
  function inWorker(lane, task) {
    function fallback(failed) {
      stopLane(lane);
      workersAvailable = false;
      runtimeWarnings.add("Background workers are unavailable. The full calculation runs locally and may take longer.");
      // Let the preview paint before a fallback full pass takes the main thread.
      setTimeout(() => calculateHere(failed), 0);
      if (lane === coarseLane) flushCoarse();
    }
    if (!workersAvailable) { setTimeout(() => calculateHere(task), 0); return; }
    try {
      if (!lane.worker) {
        if (!sharedWorkerURL) sharedWorkerURL = workerURL();
        const service = new Worker(sharedWorkerURL);
        lane.worker = service;
        service.onmessage = event => {
          const active = lane.active;
          if (lane.worker !== service || !active || event.data.id !== active.id) return;
          lane.active = null;
          if (event.data.error) {
            if (active.id === sequence && calculationStage !== "complete") {
              previewError = "Calculation failed. " + event.data.error.split("\n")[0];
              updateStatus();
            }
          } else commitPass(active, event.data.data);
          if (lane === coarseLane) flushCoarse();
        };
        service.onerror = () => { if (lane.worker === service && lane.active) fallback(lane.active); };
      }
      lane.active = task;
      lane.worker.postMessage({...task, kind: task.field ? "field" : task.coarse ? "coarse" : "refining"});
    } catch { fallback(task); }
  }
  function drawRequestedPoint() {
    if (!$("tab-explore").hidden && preview?.heat && lastDisplayParams)
      G.drawC($("plotC"), {...lastDisplayParams, selectedD: params.selectedD, psi: params.psi}, preview, mc);
  }
  function inlinePreview(p) {
    return p.maxCycles <= 32 && p.updates <= 16 && p.photons <= 64;
  }
  function flushCoarse() {
    if (!nextCoarseTask) return;
    if (coarseLane.active) { drawRequestedPoint(); return; }
    const task = nextCoarseTask;
    nextCoarseTask = null;
    if (task.id !== sequence || calculationStage === "complete") return;
    // Ordinary operating points fit in the input frame. Long Poisson budgets
    // and large update counts use a worker even for the provisional pass.
    if (inlinePreview(task.params)) calculateHere(task);
    else { drawRequestedPoint(); inWorker(coarseLane, task); }
  }
  function beginFull(task) {
    if (task.id !== sequence) return;
    refiningId = task.id;
    if (calculationStage === "preview") {
      calculationStage = "refining";
      updateStatus();
    }
    inWorker(fullLane, {...task, coarse: false, prefix: samplePrefix});
  }
  function requestCalculation(analysisChanged, sampleChanged, fast = false) {
    const id = ++sequence;
    samplePrefix = null;
    clearTimeout(fullTimer);
    if (fullLane.active) stopLane(fullLane);
    if (analysisChanged) exactAnalysis = null;
    if (sampleChanged) exactSample = null;
    previewError = sampleError = "";
    if (!C.validInputs(params)) {
      stopCalculations();
      preview = {invalid: true, warnings: C.validate(params)};
      mc = null;
      calculationStage = "invalid";
      showSummary();
      scheduleDraw();
      return;
    }
    if (preview?.invalid) preview = null;
    calculationStage = "queued";
    updateStatus();
    updateExportAvailability();
    const task = {id, params: {...params}, analysis: !exactAnalysis, sample: !exactSample};
    const coarseParams = fieldDrag ? {...task.params, viewDMin: fieldDrag.box.minD, viewDMax: fieldDrag.box.maxD} : task.params;
    nextCoarseTask = {...task, coarse: true, params: coarseParams};
    if (coarseLane.active && inlinePreview(coarseParams)) stopLane(coarseLane);
    if (!coarseFrame) coarseFrame = requestAnimationFrame(() => {
      coarseFrame = 0;
      flushCoarse();
    });
    // Keep the initial axes fixed under a captured pointer. On release, restore
    // automatic limits and refine one immutable copy of the final inputs.
    if (!fieldDrag && !opticalDrag) fullTimer = setTimeout(() => beginFull(task), fast ? 110 : 65);
  }
  function requestPreview() {
    requestCalculation(true, false);
  }
  function recompute(fast = false, keepAnalytic = false) {
    requestCalculation(!keepAnalytic, true, fast);
  }
  function setTab(tab) {
    document.querySelectorAll(".tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
    });
    document
      .querySelectorAll(".tab-panel")
      .forEach((el) => (el.hidden = el.id !== `tab-${tab}`));
    if (tab === "explore") scheduleDraw();
    if (tab === "export") refreshExportPreview();
  }
  function openFragment() {
    if (location.hash === '#instructions') {
      try { history.replaceState(history.state, '', '#experiments'); }
      catch (_) { location.replace('#experiments'); return; }
    }
    const fragment = location.hash.slice(1);
    if (["explore", "help", "experiments", "science", "export"].includes(fragment)) {
      setTab(fragment);
      return;
    }
    const target = document.getElementById(fragment);
    const readingTab = target?.closest(".reading-tab");
    if (readingTab) {
      setTab(readingTab.id.slice(4));
      requestAnimationFrame(() => target.scrollIntoView({ block: "start" }));
    }
  }

  function currentFigure() {
    return {
      preset: $("preset").value,
      sciencePanel: $("panelChoice").value,
      printWidthMm: Number($("printWidth").value),
      dpi: Number($("exportDpi").value),
      zipFormat: $("zipFormat").value,
      content: exportOptions(),
    };
  }
  function printWidthValid() {
    const width = Number($("printWidth").value);
    return Number.isFinite(width) && width >= 100 && width <= 400;
  }
  let displayedPreviewUrl = null;
  let pendingPreviewUrl = null;
  let previewFrame = 0;
  let proof = null;
  let decodedProof = null;
  const proofActions = ["exportSvg", "exportPng", "exportCaption", "copyCaption", "copyParameters",
    "copyMetadata", "saveMetadata", "saveParameterTable"];
  function enableProofActions(enabled) {
    for (const id of proofActions) $(id).disabled = !enabled;
  }
  let dataBusy = false;
  function queueExportPreview() {
    // A decoded image may finish between this edit and the next animation frame.
    // Keep the displayed proof visible and discard only the superseded candidate.
    if (pendingPreviewUrl) {
      cancelPendingImage();
      proof = null;
    }
    if (previewFrame) return;
    previewFrame = requestAnimationFrame(() => {
      previewFrame = 0;
      refreshExportPreview();
    });
  }
  function cancelPendingImage() {
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    pendingPreviewUrl = null;
  }
  function releaseProof() {
    cancelPendingImage();
    if (displayedPreviewUrl) URL.revokeObjectURL(displayedPreviewUrl);
    displayedPreviewUrl = null;
    proof = decodedProof = null;
    $("figurePreview").removeAttribute("src");
    $("figurePreview").hidden = true;
    $("proofSurface").removeAttribute("aria-busy");
  }
  function showDecodedProof(next, transparent) {
    cancelPendingImage();
    enableProofActions(false);
    const url = URL.createObjectURL(new Blob([next.svg], {type: "image/svg+xml"}));
    pendingPreviewUrl = url;
    const image = document.createElement("img");
    image.alt = $("figurePreview").alt;
    image.decoding = "async";
    $("proofSurface").setAttribute("aria-busy", "true");
    const commit = () => {
      if (proof !== next || pendingPreviewUrl !== url) return;
      image.id = "figurePreview";
      $("figurePreview").replaceWith(image);
      $("proofSurface").classList.toggle("transparent", transparent);
      $("proofSurface").removeAttribute("aria-busy");
      $("proofMessage").hidden = true;
      $("printDimensions").textContent = next.dimensions;
      $("figureCaption").value = next.caption;
      $("figureParameters").value = next.modelParameters;
      $("figureMetadata").value = next.metadata;
      $("publicationParameters").innerHTML = next.parameters;
      decodedProof = next;
      enableProofActions(true);
      if (displayedPreviewUrl) URL.revokeObjectURL(displayedPreviewUrl);
      displayedPreviewUrl = url;
      pendingPreviewUrl = null;
    };
    image.src = url;
    if (typeof image.decode !== "function") {
      commit();
      return;
    }
    image.decode().then(commit, () => {
      if (proof !== next || pendingPreviewUrl !== url) return;
      cancelPendingImage();
      $("proofSurface").removeAttribute("aria-busy");
      $("proofMessage").textContent = "The preview could not be displayed. Refresh to try again.";
      $("proofMessage").hidden = false;
    });
  }
  function feedback(message, error = false) {
    $("exportFeedback").textContent = message;
    $("exportFeedback").classList.toggle("error", error);
  }
  function refreshExportPreview(force = false) {
    if (previewFrame) cancelAnimationFrame(previewFrame);
    previewFrame = 0;
    if (!preview || $("tab-export").hidden) return;
    const presenting = $("preset").value === "presentation";
    for (const input of document.querySelectorAll(".exportformat [data-key^='legend']")) {
      const key = input.dataset.key;
      if (key === "legendMode") input.value = presenting ? "none" : params.legendMode;
      input.disabled = presenting || (key === "legendPlacement" && params.legendMode !== "matplotlib");
    }
    const empty = !exportPanelsEnabled.size;
    for (const option of $("panelChoice").options)
      option.disabled = option.value !== "full" && !exportPanelsEnabled.has(option.value);
    if ($("panelChoice").selectedOptions[0]?.disabled) $("panelChoice").value = "full";
    updateExportLabels();
    const ready = resultsReady();
    const validSize = printWidthValid();
    $("printWidth").setCustomValidity(validSize ? "" : "Enter a print width from 100 to 400 mm.");
    const canDraw = ready && validSize && !empty;
    enableProofActions(canDraw && !!proof && decodedProof === proof);
    $("exportPanelZip").disabled = !canDraw || zipBusy;
    $("exportJson").disabled = !ready || !validSize;
    $("exportData").disabled = !ready || dataBusy;
    if (!canDraw) {
      releaseProof();
      const message = preview.invalid ? "Correct the experiment settings to generate a figure."
        : !validSize ? "Enter a print width from 100 to 400 mm."
        : empty ? "Select a panel to compose the figure." : "Calculating the current experiment…";
      $("proofMessage").textContent = message;
      $("proofMessage").hidden = false;
      const text = {caption: empty && ready && validSize ? message : "", modelParameters: "", metadata: ""};
      $("figureCaption").value = text.caption;
      $("figureParameters").value = text.modelParameters;
      $("figureMetadata").value = text.metadata;
      $("publicationParameters").replaceChildren();
      $("printDimensions").textContent = "";
      return;
    }
    const figure = currentFigure();
    const key = JSON.stringify([params, figure]);
    if (force !== true && proof?.key === key && proof.sample === mc && proof.preview === preview) return;
    const svg = F.svg(params, preview, mc, figure.preset, figure.sciencePanel, figure.content);
    const dims = F.artworkDimensions(svg);
    const {caption, modelParameters, metadata} = root.MFXSnapshot.describe(params, preview, mc, figure);
    const heightMm = figure.printWidthMm * dims.height / dims.width;
    const pixels = mm => Math.round(mm * figure.dpi / 25.4);
    const dimensions = `${figure.printWidthMm} × ${heightMm.toFixed(1)} mm  ·  ${pixels(figure.printWidthMm)} × ${pixels(heightMm)} px at ${figure.dpi} dpi${figure.content.transparent ? "  ·  Transparent background" : ""}`;
    const parameters =
      '<thead><tr><th scope="col">Parameter</th><th scope="col">Value</th><th scope="col">Unit</th></tr></thead><tbody>' +
      F.parameterRows(params, preview, {...figure.content, selected: figure.sciencePanel}).map(row => "<tr>" +
        '<th scope="row">' + root.MFXScene.esc(row[0]) + "</th>" + row.slice(1).map(value => "<td>" + root.MFXScene.esc(value || "-") + "</td>").join("") + "</tr>").join("") + "</tbody>";
    proof = {key, svg, preview, sample: mc, caption, modelParameters, metadata, parameters, dimensions};
    showDecodedProof(proof, figure.content.transparent);
    $("copyCaptionStatus").textContent = "";
    $("copyParametersStatus").textContent = "";
    $("copyMetadataStatus").textContent = "";
  }
  function updateExportLabels() {
    const options = exportOptions();
    const count = options.panels.length;
    const labels = F.labels(options);
    for (const o of $("panelChoice").options)
      o.textContent =
        o.value === "full"
          ? count + (count === 1 ? " selected panel" : " selected panels")
          : (labels[o.value] || F.panelLabels(true)[o.value]) + " · " + F.names[o.value];
  }
  function exportOptions() {
    const o = {
      panels: exportPanelOrder.filter((k) => exportPanelsEnabled.has(k)),
      panelOrder: [...exportPanelOrder],
    };
    document
      .querySelectorAll("[data-export]")
      .forEach(
        (el) =>
          (o[el.dataset.export] =
            el.type === "checkbox" ? el.checked : el.value),
      );
    return o;
  }
  function downloadBlob(blob, name) {
    const u = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = u;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 3000);
  }
  function figureFile(ext) {
    const scope = $("panelChoice").value,
      label =
        scope === "full" ? "full" : F.labels(exportOptions())[scope] || "C";
    const style = $("preset").value;
    return `minflux_${style}_${label}_seed${params.seed}.${ext}`;
  }
  function exportSvg() {
    refreshExportPreview();
    if (!proof || decodedProof !== proof) return;
    downloadBlob(new Blob([proof.svg], {type: "image/svg+xml"}), figureFile("svg"));
  }
  function exportPNG() {
    refreshExportPreview();
    if (!proof || decodedProof !== proof) return;
    const outputName = figureFile("png"),
      rasterBackground = exportOptions().transparent
        ? null
        : root.MFXScene.palette(params).surface;
    const sv = proof.svg,
      doc = new DOMParser().parseFromString(sv, "image/svg+xml");
    const svgRoot = doc.documentElement,
      W = Number(svgRoot.getAttribute("width")),
      H = Number(svgRoot.getAttribute("height"));
    const dpi = Number($("exportDpi").value),
      scale = (((Number($("printWidth").value) || 240) / 25.4) * dpi) / W;
    const cv = document.createElement("canvas");
    cv.width = Math.round(W * scale);
    cv.height = Math.round(H * scale);
    const ctx = cv.getContext("2d");
    const img = new Image();
    const url = URL.createObjectURL(new Blob([sv], { type: "image/svg+xml" }));
    feedback("Rendering the PNG…");
    img.onload = () => {
      if (rasterBackground) {
        ctx.fillStyle = rasterBackground;
        ctx.fillRect(0, 0, cv.width, cv.height);
      }
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob(async (b) => {
        URL.revokeObjectURL(url);
        try {
          if (!b) throw Error("PNG encoding failed");
          downloadBlob(await F.pngWithResolution(b, dpi), outputName);
          feedback("Saved the PNG from the captured figure.");
        } catch {
          feedback("The PNG could not be encoded.", true);
        }
      }, "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      feedback("PNG rendering failed. SVG export is available.", true);
    };
    img.src = url;
  }
  function snapshot(figure = currentFigure()) {
    if (!resultsReady()) throw Error("Wait for the complete calculation before capturing a snapshot.");
    const matches = proof?.sample === mc && proof?.preview === preview &&
      proof?.key === JSON.stringify([params, figure]);
    return root.MFXSnapshot.capture({
      parameters: params, preview, sample: mc, figure,
      workspace: root.MFXSnapshot.captureWorkspace(document), artwork: matches ? proof.svg : undefined,
    });
  }
  function exportJson() {
    if (!resultsReady() || !printWidthValid()) return;
    refreshExportPreview();
    downloadBlob(new Blob([JSON.stringify(snapshot(), null, 2)], {type: "application/json"}), figureFile("json"));
  }
  async function exportSourceData() {
    if (dataBusy || !resultsReady()) return;
    const figure = currentFigure();
    const name = `minflux_source_data_seed${params.seed}.zip`;
    const button = $("exportData");
    dataBusy = true;
    button.disabled = true;
    try {
      const entries = root.MFXSourceData.entries({...params}, preview, mc, {
        ...figure.content, selected: figure.sciencePanel, preset: figure.preset,
      });
      const archive = new root.JSZip();
      for (const file of entries)
        archive.file(file.name, file.data, {date: new Date(1980, 0, 1)});
      const blob = await archive.generateAsync({type: "blob", compression:"DEFLATE", compressionOptions:{level:6}});
      downloadBlob(blob, name);
      feedback("Saved five panel CSV files and their README.");
    } catch (error) {
      feedback("Source data could not be saved. " + error.message, true);
    } finally {
      dataBusy = false;
      refreshExportPreview();
    }
  }
  let zipBusy = false;
  async function exportPanelZIP() {
    if (zipBusy || !exportPanelsEnabled.size || !printWidthValid() || !resultsReady()) return;
    zipBusy = true;
    const button = $("exportPanelZip");
    button.disabled = true;
    // Capture one immutable scientific state before the first asynchronous raster.
    const p = { ...params },
      pre = preview,
      sample = mc,
      preset = $("preset").value,
      options = { ...exportOptions() },
      format = $("zipFormat").value,
      printWidth = Number($("printWidth").value) || 240,
      dpi = Number($("exportDpi").value),
      entries = [],
      savedSnapshot = snapshot(),
      manifest = [];
    async function raster(svg) {
      const dims = F.artworkDimensions(svg),
        scale = ((printWidth / 25.4) * dpi) / dims.width,
        canvas = document.createElement("canvas"),
        image = new Image(),
        url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      canvas.width = Math.round(dims.width * scale);
      canvas.height = Math.round(dims.height * scale);
      try {
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () =>
            reject(Error("Panel PNG could not be rendered"));
          image.src = url;
        });
        const ctx = canvas.getContext("2d");
        if (!options.transparent) {
          ctx.fillStyle = root.MFXScene.palette(p).surface;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/png"),
        );
        if (!blob) throw Error("Panel PNG encoding failed");
        const png = await F.pngWithResolution(blob, dpi);
        return new Uint8Array(await png.arrayBuffer());
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    try {
      if (document.fonts) await document.fonts.ready;
      for (const key of options.panels) {
        const label = F.labels(options)[key],
          stem = `panel_${label}`,
          opts = { ...options, selected: key },
          artwork = F.svg(p, pre, sample, preset, key, opts),
          dims = F.artworkDimensions(artwork);
        button.textContent = `Preparing panel ${label}…`;
        if (format !== "png")
          entries.push({ name: stem + ".svg", data: artwork });
        if (format !== "svg")
          entries.push({ name: stem + ".png", data: await raster(artwork) });
        const records = root.MFXSnapshot.describe(p, pre, sample, {
          preset, sciencePanel: key, content: options, printWidthMm: printWidth, dpi, zipFormat: format,
        });
        entries.push(
          {name: stem + ".caption.txt", data: records.caption},
          {name: stem + ".parameters.tsv", data: records.modelParameters},
          {name: stem + ".metadata.txt", data: records.metadata},
        );
        manifest.push({
          panel: label,
          sciencePanel: key,
          vectorDimensions: dims,
          printWidthMm: printWidth,
          dpi,
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      entries.push({
        name: "publication_parameters.tsv",
        data: F.parameterTable(p, pre, options),
      });
      entries.push({
        name: "configuration.json",
        data: JSON.stringify({...savedSnapshot, individualPanelFiles: manifest}, null, 2),
      });
      entries.push({
        name: "README.txt",
        data: "Selected panels from one captured app state, in table order. Export labels are consecutive; science-panel keys preserve source-panel identity. SVGs have embedded fonts; PNG size follows the selected print width and DPI. Each panel includes its caption, model parameters and metadata. configuration.json can be imported back into the app.\n",
      });
      downloadBlob(
        root.MFXZip.zip(entries),
        `minflux_${preset}_all_panels_seed${p.seed}.zip`,
      );
    } catch (err) {
      feedback("Panel ZIP export failed. " + err.message, true);
    } finally {
      zipBusy = false;
      button.textContent = "Panels · ZIP";
      refreshExportPreview();
    }
  }
  let importSequence = 0;
  async function importConfig(file) {
    const ticket = ++importSequence;
    try {
      const raw = await file.text();
      if (ticket !== importSequence) return;
      let parsed;
      try { parsed = JSON.parse(raw); }
      catch (error) { throw Error("Invalid JSON. " + error.message); }
      const restored = root.MFXSnapshot.read(parsed);
      const figure = restored.figure;
      params = restored.parameters;
      exportPanelOrder = [...figure.content.panelOrder];
      exportPanelsEnabled = new Set(figure.content.panels);
      renderPanelTable();
      $("preset").value = figure.preset;
      for (const el of document.querySelectorAll("[data-export]")) {
        const value = figure.content[el.dataset.export];
        if (el.type === "checkbox") el.checked = value;
        else el.value = value;
      }
      for (const option of $("panelChoice").options)
        option.disabled = option.value !== "full" && !exportPanelsEnabled.has(option.value);
      $("panelChoice").value = figure.sciencePanel;
      $("printWidth").value = figure.printWidthMm;
      $("exportDpi").value = figure.dpi;
      $("zipFormat").value = figure.zipFormat;
      runtimeWarnings.clear();
      applyControls();
      if (restored.workspace) root.MFXSnapshot.restoreWorkspace(document, restored.workspace);
      recompute();
      refreshExportPreview();
      feedback(restored.defaultsApplied ? "Snapshot loaded. Optional settings use their defaults."
        : "Snapshot loaded. The saved settings and seed have been restored.");
    } catch (error) {
      if (ticket === importSequence) feedback("Could not load this snapshot. " + error.message, true);
    }
  }
  // Fit both sticky rails in the remaining viewport below the document header.
  // Their height affects only their own grid tracks, never pointer coordinates.
  function fitRails() {
    const shell = document.querySelector(".shell");
    const available = Math.max(
      180,
      innerHeight - Math.max(12, shell.getBoundingClientRect().top) - 12,
    );
    const value = available + "px";
    if (shell.style.getPropertyValue("--rail-available") !== value)
      shell.style.setProperty("--rail-available", value);
    const compactHeight = Math.ceil($("compactStatus").getBoundingClientRect().height) + "px";
    if (document.documentElement.style.getPropertyValue("--compact-status-height") !== compactHeight)
      document.documentElement.style.setProperty("--compact-status-height", compactHeight);
  }
  const compactRail = root.matchMedia("(max-width: 1050px)");
  function placeStatusCard() {
    const parent = compactRail.matches ? $("compactStatus") : document.querySelector(".yield-rail");
    const card = $("modelStatus");
    if (card.parentElement !== parent) parent.prepend(card);
    fitRails();
  }
  let railObserver;
  function install() {
    const resetResultCards = () => {
      document.querySelectorAll(".result-card").forEach(card => card.open = true);
      $("moreWarnings").open = true;
    };
    $("opticalMode").addEventListener("change", event => {
      const value = event.target.value;
      if (value.startsWith("single:")) {
        params.exposureIndex = Number(value.slice(7));
        setParam("opticalMode", "single");
      } else setParam("opticalMode", value);
    });
    installPanelTable();
    document
      .querySelectorAll("[data-timing-mode]")
      .forEach((el) =>
        el.addEventListener("click", () =>
          setParam("timingMode", el.dataset.timingMode),
        ),
      );
    $("exportPanelZip").addEventListener("click", exportPanelZIP);
    document.querySelectorAll("[data-clock]").forEach((el) =>
      el.addEventListener("click", () => {
        const old = el.dataset.clock === "m2205";
        params.timingMode = "components";
        params.t_EOD = old ? 5.3 : 11;
        params.repositionOverhead = old ? 20 : 18;
        applyControls();
        recompute();
      }),
    );
    document.querySelectorAll("[data-reset-colors]").forEach((el) =>
      el.addEventListener("click", () => {
        const prefix = el.dataset.resetColors;
        for (const input of controlElements)
          if (input.dataset.key.startsWith(prefix))
            params[input.dataset.key] = "";
        applyControls();
        draw();
        refreshExportPreview();
      }),
    );
    document.querySelectorAll("[data-key]").forEach((el) =>
      el.addEventListener(
        el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input",
        () => {
          if (el.dataset.numeric === "decimal") {
            el.setCustomValidity(
              Number.isFinite(Number(el.value)) && el.value.trim() !== ""
                ? ""
                : "Enter a finite number using a period (.) as the decimal separator.",
            );
          }
          numericInputSource = el.dataset.numeric === "decimal" ? el : null;
          try {
            setParam(
              el.dataset.key,
              el.type === "checkbox" ? el.checked : el.value,
              el.type === "range",
            );
          } finally {
            numericInputSource = null;
          }
        },
      ),
    );
    document
      .querySelectorAll(".tab")
      .forEach((b) => b.addEventListener("click", () => {
        const key = b.dataset.tab;
        const hash = "#" + key;
        if (location.hash !== hash) {
          try { history.pushState(history.state, "", hash); } catch (_) { location.hash = hash; }
        }
        setTab(key);
      }));
    const modeTabs = [...document.querySelectorAll("[data-control-mode]")];
    const selectMode = (mode, focus = false) => {
      $("advancedOptions").hidden = mode !== "advanced";
      modeTabs.forEach((button) => {
        const selected = button.dataset.controlMode === mode;
        button.setAttribute("aria-selected", String(selected));
        button.tabIndex = selected ? 0 : -1;
        if (selected) {
          $("experimentOptions").setAttribute("aria-labelledby", button.id);
          if (focus) button.focus();
        }
      });
    };
    modeTabs.forEach((button) => {
      button.addEventListener("click", () =>
        selectMode(button.dataset.controlMode),
      );
      button.addEventListener("keydown", (event) => {
        if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          selectMode(
            event.key === "Home"
              ? "basic"
              : event.key === "End"
                ? "advanced"
                : button.dataset.controlMode === "basic"
                  ? "advanced"
                  : "basic",
            true,
          );
        }
      });
    });
    $("resetOpticalColors").addEventListener("click", () => {
      root.MFXScene.opticalColorKeys.forEach((key) => {
        params["aColor" + key] = "";
      });
      applyControls();
      requestAnimationFrame(draw);
      refreshExportPreview();
    });
    root.MFXReading.install(document);
    placeStatusCard();
    compactRail.addEventListener?.("change", placeStatusCard);
    root.addEventListener("scroll", fitRails, { passive: true });
    root.addEventListener("resize", fitRails, { passive: true });
    railObserver = new ResizeObserver(fitRails);
    railObserver.observe(document.querySelector("header.site"));
    railObserver.observe(document.querySelector(".tabs"));
    railObserver.observe($("compactStatus"));
    fitRails();
    $("preset").addEventListener("change", () => {
      const o = F.defaults($("preset").value);
      document
        .querySelectorAll("[data-export]")
        .forEach((el) =>
          el.type === "checkbox"
            ? (el.checked = o[el.dataset.export])
            : (el.value = o[el.dataset.export]),
        );
      refreshExportPreview();
    });
    for (const k of ["panelChoice", "exportDpi", "printWidth"])
      $(k).addEventListener("change", refreshExportPreview);
    document
      .querySelectorAll("[data-export]")
      .forEach((el) => el.addEventListener("change", refreshExportPreview));
    const records = [
      ["caption", "figureCaption", "copyCaption", "exportCaption", "copyCaptionStatus", "caption.txt"],
      ["modelParameters", "figureParameters", "copyParameters", "saveParameterTable", "copyParametersStatus", "parameters.tsv"],
      ["metadata", "figureMetadata", "copyMetadata", "saveMetadata", "copyMetadataStatus", "metadata.txt"],
    ];
    for (const [key, field, copy, save, status, extension] of records) {
      $(copy).addEventListener("click", async () => {
        refreshExportPreview();
        if (!proof || decodedProof !== proof) return;
        const text = proof[key];
        try {
          await navigator.clipboard.writeText(text);
          if (proof?.[key] === text) $(status).textContent = "Copied";
        } catch {
          if (proof?.[key] !== text) return;
          $(field).value = text;
          $(field).focus();
          $(field).select();
          $(status).textContent = "Selected - press Ctrl/Cmd+C";
        }
      });
      $(save).addEventListener("click", () => {
        refreshExportPreview();
        if (!proof || decodedProof !== proof) return;
        const type = key === "modelParameters" ? "text/tab-separated-values" : "text/plain";
        downloadBlob(new Blob([proof[key]], {type: type + ";charset=utf-8"}), figureFile(extension));
      });
    }
    $("exportSvg").addEventListener("click", exportSvg);
    $("exportPng").addEventListener("click", exportPNG);
    $("exportJson").addEventListener("click", exportJson);
    $("exportData").addEventListener("click", exportSourceData);
    $("refreshExport").addEventListener("click", () => {
      refreshExportPreview(true);
      feedback(proof ? "Figure, caption, model parameters and metadata refreshed." : $("proofMessage").textContent);
    });
    $("printWidth").addEventListener("input", refreshExportPreview);
    $("zipFormat").addEventListener("change", refreshExportPreview);
    $("loadConfig").addEventListener("click", () => $("configImport").click());
    $("configImport").addEventListener("change", (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (file) importConfig(file);
    });
    $("centerEmitter").addEventListener("click", () => {
      params.emitterX = 0;
      params.emitterY = 0;
      applyControls();
      recompute();
    });
    $("resetApplication").addEventListener("click", () => {
      ++importSequence;
      feedback("");
      $("zipFormat").value = "both";
      resetResultCards();
      exportPanelOrder = [...canonicalPanels];
      exportPanelsEnabled = new Set(canonicalPanels);
      renderPanelTable();
      params = { ...C.defaults };
      runtimeWarnings.clear();
      document.querySelector('[data-control-mode="basic"]').click();
      $("appearanceMenu").open = false;
      document
        .querySelectorAll(".panel-foot > details")
        .forEach((el) => (el.open = el.dataset.defaultOpen === "true"));
      document
        .querySelectorAll('.reading-search [data-search-action="clear"]')
        .forEach((el) => el.click());
      $("preset").value = "publication";
      $("panelChoice").value = "full";
      $("exportDpi").value = "300";
      $("printWidth").value = "240";
      $("controlTray").open = true;
      $("controlTray").querySelectorAll("details").forEach(el => { el.open = false; });
      document
        .querySelectorAll(
          ".equation details,.timing-explanation",
        )
        .forEach((el) => (el.open = false));
      document
        .querySelectorAll("[data-export]")
        .forEach((el) =>
          el.type === "checkbox"
            ? (el.checked = F.defaults()[el.dataset.export])
            : (el.value = F.defaults()[el.dataset.export]),
        );
      applyControls();
      setTab("explore");
      recompute();
    });
    $("seedAgain").addEventListener("click", () => {
      params.seed = (params.seed + 1) >>> 0;
      applyControls();
      recompute();
    });
    function fieldPoint(canvas, box, event) {
      if (!box) return null;
      const rect = canvas.getBoundingClientRect(), w = box.w ?? box.size, h = box.h ?? box.size;
      const sx = rect.width / canvas._chartWidth, sy = rect.height / canvas._chartHeight;
      if (!(w > 0 && h > 0 && sx > 0 && sy > 0)) return null;
      const u = ((event.clientX - rect.left) / sx - box.x) / w;
      const v = ((event.clientY - rect.top) / sy - box.y) / h;
      return {u, v, width: w * sx, height: h * sy, inside: u >= 0 && u <= 1 && v >= 0 && v <= 1};
    }
    function installFieldCursor(canvas, boxFor) {
      let pointer = null;
      function refresh() {
        const box = boxFor(), at = pointer && fieldPoint(canvas, box, pointer);
        const point = box?.point, inside = !!at?.inside;
        const over = inside && point && point.every(x => x >= 0 && x <= 1) &&
          Math.hypot((at.u - point[0]) * at.width, (at.v - point[1]) * at.height) <= 10;
        canvas.classList.toggle("in-field", inside);
        canvas.classList.toggle("over-marker", !!over);
      }
      canvas._refreshFieldCursor = refresh;
      for (const type of ["pointerenter", "pointermove", "pointerup"]) canvas.addEventListener(type, e => {
        if (e.pointerType === "touch") pointer = null;
        else pointer = {clientX: e.clientX, clientY: e.clientY};
        refresh();
      });
      for (const type of ["pointerleave", "pointercancel"]) canvas.addEventListener(type, () => {
        pointer = null;
        refresh();
      });
    }
    const a = $("plotA");
    installFieldCursor(a, () => a._map);
    function moveEmitter(e) {
      if (!opticalDrag || e.pointerId !== opticalDrag.id) return;
      const m = a._map, at = fieldPoint(a, m, e);
      if (!at || preview?.invalid) return;
      const x = (C.clamp(at.u, 0, 1) - 0.5) * m.span;
      const y = (0.5 - C.clamp(at.v, 0, 1)) * m.span;
      if (x === params.emitterX && y === params.emitterY) return;
      params.emitterX = x;
      params.emitterY = y;
      opticalDrag.moved = true;
      syncEmitterControls();
      recompute(true);
    }
    a.addEventListener("pointerdown", e => {
      if (opticalDrag || e.button !== 0 || !preview || preview.invalid || !fieldPoint(a, a._map, e)?.inside) return;
      opticalDrag = {id: e.pointerId};
      a.setPointerCapture(e.pointerId);
      a.classList.add("moving-point");
      moveEmitter(e);
    });
    a.addEventListener("pointermove", moveEmitter);
    function endEmitterDrag(e) {
      if (!opticalDrag || e.pointerId !== opticalDrag.id) return;
      if (e.type === "pointerup") moveEmitter(e);
      const moved = opticalDrag.moved;
      opticalDrag = null;
      a.classList.remove("moving-point");
      if (a.hasPointerCapture(e.pointerId)) a.releasePointerCapture(e.pointerId);
      if (moved) recompute();
    }
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) a.addEventListener(type, endEmitterDrag);
    const d = $("plotD");
    d.addEventListener("click", (e) => {
      if (!preview || preview.invalid || preview.pending) return;
      const x = e.clientX - d.getBoundingClientRect().left,
        boxX = d._selection.x,
        boxW = d._selection.w;
      params.selectedD = Number(
        (
          d._selection.min +
          C.clamp((x - boxX) / boxW, 0, 1) *
            (d._selection.max - d._selection.min)
        ).toFixed(3),
      );
      applyControls();
      recompute();
    });
    const c = $("plotC");
    installFieldCursor(c, () => c._selection);
    const pointControls = [...controlElements, ...displayElements].filter(el =>
      ["selectedD", "psi"].includes(el.dataset.key || el.dataset.display));
    function moveOperatingPoint(event, start = false) {
      if (!fieldDrag || event.pointerId !== fieldDrag.pointerId) return false;
      const box = fieldDrag.box, at = fieldPoint(c, box, event);
      if (!at || (start && !at.inside)) return false;
      const atD = box.minD + C.clamp(at.u, 0, 1) * (box.maxD - box.minD);
      const atRate = box.minPsi + (1 - C.clamp(at.v, 0, 1)) * (box.maxPsi - box.minPsi);
      const D = C.clamp(Number(atD.toFixed(3)), box.minD, box.maxD);
      const rate = C.clamp(Math.round(atRate), box.minPsi, box.maxPsi);
      if (D === params.selectedD && rate === params.psi) return true;
      params.selectedD = D;
      params.psi = rate;
      fieldDrag.moved = true;
      for (const el of pointControls) {
        if (el.dataset.display) writeText(el, displayFormatter.format(params[el.dataset.display]));
        else if (el.value !== String(params[el.dataset.key])) el.value = params[el.dataset.key];
      }
      root.MFInterface?.syncRanges();
      recompute(true);
      return true;
    }
    c.addEventListener("pointerdown", event => {
      if (fieldDrag || event.button !== 0 || !c._selection || !preview?.heat || preview.invalid) return;
      fieldDrag = {pointerId: event.pointerId, box: {...c._selection}};
      if (!moveOperatingPoint(event, true)) { fieldDrag = null; return; }
      c.setPointerCapture(event.pointerId);
      c.classList.add("moving-point");
    });
    c.addEventListener("pointermove", event => moveOperatingPoint(event));
    function endOperatingDrag(event) {
      if (!fieldDrag || event.pointerId !== fieldDrag.pointerId) return;
      if (event.type === "pointerup") moveOperatingPoint(event);
      const changed = fieldDrag.moved;
      fieldDrag = null;
      c.classList.remove("moving-point");
      if (c.hasPointerCapture(event.pointerId)) c.releasePointerCapture(event.pointerId);
      if (changed) recompute();
    }
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) c.addEventListener(type, endOperatingDrag);
    for (const id of ["plotC", "plotD"])
      $(id).addEventListener("keydown", (e) => {
        if (
          !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)
        )
          return;
        e.preventDefault();
        const scale = e.shiftKey ? 10 : 1;
        if (e.key === "ArrowLeft" || e.key === "ArrowRight")
          setParam(
            "selectedD",
            Math.max(
              0,
              params.selectedD +
                (e.key === "ArrowLeft" ? -1 : 1) * 0.01 * scale,
            ),
          );
        else if (id === "plotC")
          setParam(
            "psi",
            Math.max(0, params.psi + (e.key === "ArrowDown" ? -1 : 1) * scale),
          );
      });
    const resize = new ResizeObserver(() => {
      if (!$("tab-explore").hidden) {
        if (frame) cancelAnimationFrame(frame);
        frame = requestAnimationFrame(draw);
      }
    });
    document
      .querySelectorAll("canvas.graph")
      .forEach((el) => resize.observe(el));
    function watchPixelRatio() {
      const media = root.matchMedia(`(resolution: ${root.devicePixelRatio || 1}dppx)`);
      media.addEventListener("change", () => {
        if (!$("tab-explore").hidden) scheduleDraw();
        watchPixelRatio();
      }, {once: true});
    }
    watchPixelRatio();
    document.querySelectorAll(".science-content pre").forEach((pre) => {
      const b = document.createElement("button");
      b.className = "copy-code";
      b.textContent = "Copy Python";
      b.addEventListener("click", () => {
        const code = pre.querySelector("code");
        navigator.clipboard
          .writeText(code.textContent)
          .then(() => {
            b.textContent = "Copied";
          })
          .catch(() => {
            b.textContent = "Select code to copy";
          });
      });
      pre.append(b);
    });
    document.querySelectorAll(".equation [data-copy-latex]").forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(
            b.closest(".equation").querySelector("code").textContent,
          );
          b.textContent = "Copied";
        } catch {
          b.textContent = "Select LaTeX to copy";
        }
      }),
    );
    if (document.fonts)
      document.fonts.ready.then(() => {
        if (!$("tab-explore").hidden) scheduleDraw();
      });
    document.fonts?.addEventListener?.("loadingdone", () => {
      root.MFXScene.clearTextMetrics();
      if (!$("tab-explore").hidden) scheduleDraw();
      if (!$("tab-export").hidden) refreshExportPreview();
    });
    const plot = $("plotA");
    plot.tabIndex = 0;
    plot.addEventListener("keydown", (ev) => {
      const moves = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, 1],
        ArrowDown: [0, -1],
      };
      if (moves[ev.key]) {
        ev.preventDefault();
        params.emitterX += moves[ev.key][0] * (ev.shiftKey ? 10 : 1);
        params.emitterY += moves[ev.key][1] * (ev.shiftKey ? 10 : 1);
        syncEmitterControls();
        recompute(true);
      }
    });
    for (const el of controlElements) {
      if (!el.hasAttribute("aria-label") && !el.labels?.length) {
        const label = el.closest(".control")?.querySelector("label");
        if (label) el.setAttribute("aria-label", label.textContent.trim());
      }
    }
    function changeAxis(action, center = null) {
      if (action === "reset") {
        const invalid = preview?.invalid;
        params.viewDMin = 0;
        params.viewDMax = 0;
        params.viewRateMin = 20;
        params.viewRateMax = 1000;
        params.densityMax = 0;
        applyControls();
        if (invalid) recompute();
        else requestPreview();
        return;
      }
      if (!preview || preview.invalid) return;
      let lo = preview.displayDMin,
        hi = preview.displayDMax,
        span = hi - lo,
        mid = center ?? (lo + hi) / 2;
      if (action === "reset") {
        params.viewDMin = 0;
        params.viewDMax = 0;
        params.viewRateMin = 20;
        params.viewRateMax = 1000;
        params.densityMax = 0;
      } else if (action === "left" || action === "right") {
        const shift = (action === "left" ? -1 : 1) * span * 0.2;
        lo = Math.max(0, lo + shift);
        hi = lo + span;
        params.viewDMin = lo;
        params.viewDMax = hi;
      } else {
        const factor = action === "in" ? 0.8 : 1.25;
        const a = (mid - lo) / span;
        params.viewDMin = Math.max(0, mid - a * span * factor);
        params.viewDMax = params.viewDMin + span * factor;
      }
      applyControls();
      requestPreview();
    }
    document
      .querySelectorAll("[data-axis]")
      .forEach((el) =>
        el.addEventListener("click", () => changeAxis(el.dataset.axis)),
      );
    for (const id of ["plotC", "plotD"])
      $(id).addEventListener(
        "wheel",
        (ev) => {
          if (!ev.ctrlKey && !ev.altKey) return;
          ev.preventDefault();
          if (ev.altKey && id === "plotC") {
            const lo = params.viewRateMin,
              span = params.viewRateMax - lo,
              f = ev.deltaY < 0 ? 0.8 : 1.25;
            params.viewRateMax = lo + span * f;
            applyControls();
            requestPreview();
          } else if (ev.altKey && id === "plotD") {
            const ymax =
              params.densityMax > 0
                ? params.densityMax
                : Math.max(
                    0.001,
                    ...(preview.trueY || []),
                    ...(preview.observed || []),
                  ) * 1.1;
            setParam("densityMax", ymax * (ev.deltaY < 0 ? 0.8 : 1.25));
          } else changeAxis(ev.deltaY < 0 ? "in" : "out");
        },
        { passive: false },
      );
    applyControls();
    recompute();
    root.addEventListener("hashchange", openFragment);
    openFragment();
  }
  function dispose() {
    railObserver?.disconnect();
    compactRail.removeEventListener?.("change", placeStatusCard);
    if (previewFrame) cancelAnimationFrame(previewFrame);
    releaseProof();
    root.removeEventListener("hashchange", openFragment);
    root.removeEventListener("scroll", fitRails);
    root.removeEventListener("resize", fitRails);
    ++sequence;
    stopCalculations();
    if (sharedWorkerURL) URL.revokeObjectURL(sharedWorkerURL);
    sharedWorkerURL = null;
    if (frame) cancelAnimationFrame(frame);
  }
  root.addEventListener("pagehide", dispose);
  install();
  root.MFXApp = {
    getParams: () => ({ ...params }),
    getMC: () => resultsReady() ? mc : null,
    getPreview: () => preview && !preview.invalid && !resultsReady() ? {...preview, pending: true} : preview,
    selectTab: setTab,
    setParam,
    run: () => recompute(),
    dispose,
  };
})(globalThis);
