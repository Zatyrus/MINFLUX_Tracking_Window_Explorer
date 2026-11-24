/* Scientific artwork includes the embedded font license. Experiment provenance is exported separately. */
(function (root) {
  "use strict";
  const S = root.MFXScene,
    esc = S.esc;
  function metricName(p) {
    return p.metric === "survival"
      ? "P(full-path survival | photon limit reached)"
      : p.metric === "local"
        ? "P(scout + first photon-qualified update)"
        : `P(scout + ${p.updates} retained updates)`;
  }
  const names = {
    A: "Optical field · 2D",
    B: "Brownian paths · first exit and return",
    S: "Analytical path probabilities",
    C: "Acquisition and retention probability",
    D: "Diffusion selection",
  };
  function defaults(preset = "publication") {
    return {
      panelTitles: true,
      panelIndices: true,
      panelLabelCase: "upper",
      reference: true,
      transparent: false,
      tightLayout: preset === "presentation",
      alignPanels: false,
    };
  }
  function panelLabels(reference = true) {
    return reference
      ? { A: "A", B: "B", S: "C", C: "D", D: "E" }
      : { A: "A", B: "B", C: "C", D: "D" };
  }
  const canonicalPanels = ["A", "B", "S", "C", "D"];
  function selectedPanels(options = {}) {
    if (options.panels === undefined)
      return options.reference === false
        ? ["A", "B", "C", "D"]
        : [...canonicalPanels];
    if (
      !Array.isArray(options.panels) ||
      new Set(options.panels).size !== options.panels.length ||
      options.panels.some((k) => !canonicalPanels.includes(k))
    )
      throw Error("Invalid export panel selection");
    return [...options.panels];
  }
  function labels(options = {}) {
    return Object.fromEntries(
      selectedPanels(options).map((key, i) => [
        key,
        String.fromCharCode((options.panelLabelCase === "lower" ? 97 : 65) + i),
      ]),
    );
  }
  function scopedPanels(options) {
    return options.selected && options.selected !== "full" ? [options.selected] : selectedPanels(options);
  }
  function parameterRows(p, pre, options = {}) {
    const core = root.MFXCore;
    const geometry = {
      triangle: "Triangle", triangle_center: "Triangle with center",
      square: "Square", hexagon: "Hexagon", hexagon_center: "Hexagon with center",
    };
    const population = {
      uniform: "Uniform", loguniform: "Log-uniform", lognormal: "Lognormal",
      truncnormal: "Truncated normal",
    };
    const format = value => typeof value === "number" && Number.isFinite(value)
      ? String(Number(value.toPrecision(12))) : String(value);
    const rows = [
      ["TCP geometry", geometry[p.geometry] || p.geometry, ""],
      ["Geometric boundary", p.boundary === "polygon" ? "TCP polygon" : "TCP circumdisk", ""],
      ["TCP diameter L", p.L, "nm"],
      ["Excitation FWHM ν (Gaussian envelope)", p.fwhm, "nm"],
      ["Optical field", p.opticalMode === "single" ? "Single exposure" : p.opticalMode === "mean" ? "Mean excitation" : "Collection-weighted mean", ""],
      ...(p.opticalMode === "single" ? [["Exposure index (zero-based)", Math.min(p.exposureIndex, core.vertices(p).length - 1), ""]] : []),
      ...(p.opticalMode === "weighted" || p.detectionWeighted || p.showDetection ? [["Collection FWHM", p.detectionFwhm, "nm"]] : []),
      ["Safety fraction of TCP circumradius", p.safety, ""],
      ["Centered working radius", pre.g.radius, "nm"],
      ["Initial emitter r₀ (x, y)", "(" + p.emitterX + ", " + p.emitterY + ")", "nm"],
      ["Centering guard", p.guard, "nm"],
      ["Effective radius R_eff", pre.g.effectiveRadius, "nm"],
      ["Photon rate model", p.detectionWeighted ? "Frozen at the initial emitter" : "Fixed", ""],
      [p.detectionWeighted ? "Nominal on-axis rate ψ₀" : "Input rate ψ", p.psi, "kHz"],
      ["Effective rate ψ_eff", pre.effectiveRate, "kHz"],
      ["Photon threshold PL per update", p.photons, "photons"],
      ["Dwell time per cycle", p.dwell, "µs"],
      ["Timing input", p.timingMode === "components" ? "Parameterized" : "Flat rate", ""],
      ...(p.timingMode === "components" ? [
        ["TCP repetitions per cycle", p.N_TCP, ""],
        ["CFR check", p.delta_CFR ? "On" : "Off", ""],
        ...(p.delta_CFR ? [["CFR extra dwell fraction γ", p.gamma_CFR, ""]] : []),
        ["EOD switching time per visit", p.t_EOD, "µs"],
      ] : []),
      ["Overhead per cycle", core.cycleOverhead(p), "µs"],
      ["Repositioning overhead per update", p.repositionOverhead, "µs"],
      ["Cycle limit K per attempted update", p.maxCycles, "cycles"],
      ["Required updates m after scouting", p.updates, "updates"],
      ["Population", population[p.popMode === "range" ? p.popLaw : p.popMode], ""],
    ];
    if (p.popMode === "range") {
      rows.push(["Minimum D", p.dmin, "µm²/s"], ["Maximum D", p.dmax, "µm²/s"]);
    } else {
      const who = p.popMode === "truncnormal" ? "Parent" : "Population";
      rows.push([who + " mean D", p.mean, "µm²/s"], [who + " SD", p.sd, "µm²/s"]);
      if (p.popMode === "truncnormal") {
        const bounds = core.truncationBounds(p), moments = core.actualMoments(p);
        rows.push(
          ["Truncation lower bound", bounds.lower, "µm²/s"],
          ["Truncation upper bound", Number.isFinite(bounds.upper) ? bounds.upper : "∞", "µm²/s"],
          ["Mean after truncation", moments.mean, "µm²/s"], ["SD after truncation", moments.sd, "µm²/s"],
        );
      }
    }
    rows.push(
      ["Selected diffusion coefficient", p.selectedD, "µm²/s"],
      ["Realized sample size", p.particles, "particles"],
      ["Illustrative Brownian paths", p.trajectoryCount, "paths"],
      ["Displayed Brownian paths", p.showTrajectories ? Math.min(p.trajectoryCount, p.pathsShown) : 0, "paths"],
      ["Analytical reference", p.reference3D || p.referenceMode === "both" ? "2D disk and 3D ball" : "2D disk", ""],
      ["Acquisition map metric", metricName(p), ""],
      ["Contour level q", p.q, ""], ["Random seed", p.seed, ""],
    );
    const panelMap = labels(options);
    for (const key of scopedPanels(options)) rows.push(
      ["Figure panel" + (options.panelIndices === false ? "" : " " + panelMap[key]), names[key] + " (app panel " + panelLabels(true)[key] + ")", ""],
    );
    return rows.map(row => row.map(value => format(value).trim() || "-"));
  }
  function parameterTable(p, pre, options = {}) {
    return (
      [
        ["Parameter", "Value", "Unit"],
        ...parameterRows(p, pre, options),
      ]
        .map((row) => row.join("\t"))
        .join("\n") + "\n"
    );
  }
  function dimensions(preset = "publication", panel = "full", options = {}) {
    if (preset === "presentation") {
      const count = panel === "full" ? selectedPanels(options).length : 1;
      const width = count <= 1 ? 960 : count === 2 ? 1440 : 1728;
      return {width, height: width * 9 / 16};
    }
    return panel === "full"
      ? {width: 1650, height: 1400 + (options.reference === false ? 0 : 510)}
      : {width: 960, height: panel === "S" ? 480 : 800};
  }
  function makeCaption(p, pre, mc, preset, options = {}) {
    const keys = scopedPanels(options), panelMap = labels(options);
    if (!keys.length) return "Select at least one panel to compose a figure.";
    const descriptions = {
      A: (p.opticalMode === "single" ? "The selected exposure" : p.opticalMode === "mean" ? "Mean excitation across the TCP" : "Collection-weighted mean excitation across the TCP") +
        " is mapped in the focal plane." + (p.showDetection ? " The collection half-height contour marks a soft optical response." : ""),
      B: p.showTrajectories
        ? "Sampled Brownian paths distinguish no observed exit, exit followed by return, and an endpoint outside the disk. Between-step exits can go undetected."
        : "The working disk and initial-position cross define the path experiment. Path traces are hidden.",
      S: "Centered-disk first-exit survival and endpoint occupancy are plotted against DT/R². Endpoint occupancy includes returning paths." +
        (p.reference3D || p.referenceMode === "both" ? " The 3D ball provides a geometric first-exit reference." : ""),
      C: metricName(p) + " is mapped against diffusion coefficient and photon rate, averaging over photon-completion times and including cycle and repositioning overhead.",
      D: (pre.idealAbsolute > 0 ? "Ground-truth and retained diffusion densities are normalized separately." : "Ground-truth density is shown. The model predicts zero retention, so a retained density is undefined.") +
        " Probability curves track scouting, the first qualified update and all required updates.",
    };
    const lead = keys.length === 1 ? names[keys[0]] + " in a MINFLUX tracking window."
      : "Brownian motion and photon-limited selection in a MINFLUX tracking window.";
    const lines = [lead, ...keys.map(key =>
      (options.panelIndices === false ? names[key] + ". " : "(" + (panelMap[key] || panelLabels(true)[key]) + ") ") + descriptions[key]
    )];
    if (keys.includes("D") && mc) {
      const interval = mc.confidence.retained.map(x => (100 * x).toFixed(2));
      lines.push("With " + p.updates + " required updates and a threshold of " + p.photons +
        " photons per update, " + mc.retained + " of " + mc.N + " particles were retained (" +
        (100 * mc.retained / mc.N).toFixed(2) + "%, 95% Wilson interval " + interval.join(" to ") + "%).");
    } else if (keys.includes("B") && mc && p.showTrajectories) {
      lines.push("The path illustration uses D = " + p.selectedD + " µm²/s over " +
        Number(mc.trajectories.T.toPrecision(4)) + " µs, sampled in " + mc.trajectories.steps + " time steps.");
    } else if (keys.includes("C")) {
      lines.push("The selected operating point uses D = " + p.selectedD + " µm²/s and an effective rate of " +
        Number(pre.effectiveRate.toPrecision(5)) + " kHz.");
    } else if (keys.includes("A")) {
      lines.push("The TCP spans " + p.L + " nm and the Gaussian excitation envelope has a FWHM of " + p.fwhm + " nm.");
    }
    return lines.join("\n\n");
  }
  function embeddedFontNotice(key) {
    const source = key === "sans" || key === "serif" ? "liberation" : "dejavu";
    const notice = root.MFXFonts?.licenses?.[source];
    return notice ? `<metadata id="embedded-font-license">${esc(notice)}</metadata>` : "";
  }
  function makeMetadata(p, pre, mc, preset, options = {}) {
    return (
      `MINFLUX Tracking Window Explorer - Version 0.1.1\nModel: Brownian–Poisson geometric qualification 1.1\nPreset: ${preset === "presentation" ? "Presentation figure (16:9, no legend)" : "Publication figure"}; scope: ${labels(options)[options.selected] || options.selected || "full"} (science key ${options.selected || "full"})\nSeed: ${p.seed}\nUnits: nm; µs; kHz; µm²/s; density s/µm²\nPanel indices: ${options.panelIndices === false ? "hidden" : options.panelLabelCase === "lower" ? "lowercase" : "uppercase"}\n` +
      `Time per k-cycle update: T_k = k(dwell + cycle overhead) + repositioning overhead\nSelection: w(D) = d(D) g(D)^m; f_obs = w f_true / integral(w f_true)\n` +
      `Histogram overflow (generated / scout / first / retained): ${mc?.histogramOverflow ? JSON.stringify(mc.histogramOverflow) : "unavailable"}\nPopulation quadrature coarse/fine difference (absolute probability): ${pre.quadratureError}\nDisplayed density areas (full model support, not renormalized to the visible window): ${JSON.stringify(pre.displayNormalization)}\nQualification is d(D), d(D)g(D), d(D)g(D)^m; it is not estimator accuracy.\n\n` +
      `Active population: ${JSON.stringify(root.MFXCore.populationDescription(p))}\nThe saved popLaw parameter is active only in range mode; it is not a second distribution mixed into truncated normal or lognormal.\n\n` +
      (mc
        ? `95% Wilson CI (fraction): ${mc.confidence.retained.join(" to ")}\n\n`
        : "") +
      JSON.stringify(
        {
          activePopulation: root.MFXCore.populationDescription(p),
          inactiveSettingsNote:
            p.popMode !== "range"
              ? "Saved popLaw is inactive; it only applies when popMode = range."
              : null,
          parameters: p,
          export: { preset, ...options },
          sample: mc
            ? {
                generated: mc.N,
                detected: mc.detected,
                firstUpdate: mc.localized,
                retained: mc.retained,
                retained95CI: mc.confidence.retained,
              }
            : null,
          analytical: {
            retention: pre.idealAbsolute,
            retainedMeanD: pre.meanRetained,
            effectiveRateKHz: pre.effectiveRate,
          },
        },
        null,
        2,
      )
    );
  }
  function artworkDimensions(artwork) {
    const match = artwork.match(
      /<svg[^>]*\bwidth="([\d.]+)"[^>]*\bheight="([\d.]+)"/,
    );
    if (!match) throw Error("Artwork has no finite dimensions");
    return { width: Number(match[1]), height: Number(match[2]) };
  }
  async function pngWithResolution(blob, dpi) {
    const source = new DataView(await blob.arrayBuffer());
    const density = new Uint8Array(21), view = new DataView(density.buffer);
    const perMetre = Math.round(dpi / 0.0254);
    view.setUint32(0, 9);
    view.setUint32(4, 0x70485973); // pHYs
    view.setUint32(8, perMetre);
    view.setUint32(12, perMetre);
    density[16] = 1; // unit is the metre
    view.setUint32(17, root.MFXZip.crc32(density.subarray(4, 17)));
    const parts = [blob.slice(0, 8)];
    for (let offset = 8; offset < source.byteLength;) {
      const end = offset + source.getUint32(offset) + 12;
      const type = source.getUint32(offset + 4);
      if (end > source.byteLength) throw Error("Incomplete PNG chunk");
      if (type !== 0x70485973) parts.push(blob.slice(offset, end));
      if (type === 0x49484452) parts.push(density); // directly after IHDR
      offset = end;
    }
    return new Blob(parts, {type: "image/png"});
  }
  function legendWidth(width) {
    // Leave space to bring a native key underneath the left edge of the axes.
    return width - Math.min(128, 0.18 * width);
  }
  function nativeLegend(key, rows, p, width, top, color, framed = false) {
    const referencePair = !framed && key === "S" && rows.length === 2;
    const columns = !framed && key === "S" ? Math.min(rows.length, 2) || 1 : undefined;
    const measure = (entries, style = p) => root.MFXLegends.layout(entries, style, width - (framed ? 2 : 0), framed, columns);
    let L = measure(rows);
    // Keep the two disk probabilities on the same baseline, even at large
    // legend sizes. Full scientific names stay available to assistive readers.
    if (referencePair && L.items.some(item => item.lines.length > 1)) {
      for (const shorter of [["First-exit survival", "Endpoint occupancy"], ["No exit", "End inside"]]) {
        L = measure(rows.map((entry, i) => ({...entry, label: shorter[i], fullLabel: entry.label})));
        if (L.items.every(item => item.lines.length === 1)) break;
      }
      if (L.items.some(item => item.lines.length > 1)) {
        const entries = L.items.map(item => item.entry);
        const unwrapped = root.MFXLegends.layout(entries, p, 10000, false, columns).width;
        L = measure(entries, {...p, legendFontSize: Math.floor(L.fs * (width - 2) / unwrapped)});
      }
    }
    const family = S.fontFamily(p);
    const placement = p.legendPlacement || "auto";
    const fraction = placement.endsWith("right") ? 1 :
      (placement === "center" || placement.endsWith("center")) ? 0.5 : 0;
    const x = framed ? 1 + fraction * Math.max(0, width - L.width - 2) : 0;
    let svg = `<g data-native-legend-width="${width}" data-columns="${L.columns}" transform="translate(${x},0)">`;
    if (framed && rows.length) {
      const palette = S.palette(p);
      svg += `<rect x="0" y="${top + 1}" width="${L.width}" height="${L.height}" rx="${p.legendRounded ? L.fs * .45 : 0}" fill="${palette.surface}" fill-opacity=".92" stroke="${palette.grid}"/>`;
    }
    for (const item of L.items) {
      const { entry: r } = item;
      svg += '<g>';
      if (r.fullLabel) svg += '<title>' + esc(r.fullLabel) + '</title>';
      svg += root.MFXLegends.keySVG(r, item.x, top + item.keyY);
      item.lines.forEach(
        (text, j) =>
          (svg += `<text x="${item.textX}" y="${top + item.baseline + j * L.lineHeight}" font-family="${esc(family)}" font-size="${L.fs}" font-weight="${L.weight}" fill="${color}">${esc(text)}</text>`),
      );
      svg += "</g>";
    }
    const widestWord = p.exportBounds && rows.length ? Math.max(...rows.flatMap(entry =>
      entry.label.split(/\s+/).map(word => S.textWidth(word, L.fs, p, L.weight)))) : 0;
    const minWidth = rows.length ? L.columns * (widestWord + L.keyWidth + L.keyGap + 2) +
      (L.columns - 1) * L.columnGap + 2 * L.padding + (framed ? 2 : 0) : 0;
    return { svg: svg + "</g>", width: L.width, minWidth, height: rows.length ? L.height + (framed ? 2 : 12) : 0 };
  }
  // Compact packing measures only visible scene primitives (respecting clips),
  // then lays out titles and complete, wrapped native legends outside the plot.
  function compactSVG(p, pre, mc, preset, selected, options) {
    const slide = preset === "presentation";
    const o = { ...defaults(preset), ...options },
      P = S.palette(p),
      panelMap = labels({ ...o, reference: o.reference || selected === "S" }),
      fs = Math.max(
        16,
        (p.fontSize || 13) * (preset === "presentation" ? 1.65 : 1.45),
      ),
      pp = {
        ...p,
        fontSize: fs,
        legendFontSize:
          (p.legendFontSize || 11) * (preset === "presentation" ? 1.65 : 1.45),
        bLineWidth: (p.bLineWidth ?? Math.max(1, p.lineWidth * 0.65)) * 1.45,
        lineWidth: p.lineWidth * 1.45,
        gridWidth: p.gridWidth * 1.45,
        gridWidthA: p.gridWidthA * 1.45,
        gridWidthB: p.gridWidthB * 1.45,
        transparentBackground: o.transparent,
        exportBounds: true,
        showStatistics: slide ? p.showStatistics !== false : true,
      },
      family = S.fontFamily(p),
      pad = o.tightLayout ? 5 : 24,
      gap = o.tightLayout ? 10 : 30,
      sectionGap = o.tightLayout ? 5 : 10,
      inset = o.tightLayout ? 3 : 6,
      baseWidth = selected === "full" ? 740 : 860,
      keys = selected === "full" ? selectedPanels(o) : [selected],
      placements = [];
    if (!keys.length || keys.some(key => !names[key])) throw Error("Select a valid scientific panel");
    const txt = (value, x, y, size, weight) =>
      `<text x="${x}" y="${y}" font-family="${esc(family)}" font-size="${size}" fill="${P.ink}" font-weight="${weight}">${esc(value)}</text>`;
    const framedLegend = !slide && o.alignPanels && p.legendMode === "matplotlib";
    const legendAbove = framedLegend && (p.legendPlacement || "").startsWith("upper");
    const sceneParameters = framedLegend || slide ? {...pp, legendMode: "none"} : pp;
    function bands(key, width) {
      const w = width - 2 * inset, titleX = o.panelIndices ? 40 : 0;
      const titleSize = slide ? 25 : 22, lineHeight = slide ? 30 : 26;
      const titleSpace = (slide ? w : legendWidth(w)) - titleX;
      const slideNames = {A: "Optical field", B: "Brownian paths", S: "Path probabilities", C: "Acquisition probability", D: "Diffusion selection"};
      const title = slide && S.textWidth(names[key], titleSize, p, 600) > titleSpace
        ? slideNames[key] : names[key];
      const lines = o.panelTitles ? S.wrapText(title, titleSpace, titleSize, p, 600) : [];
      let header = o.panelIndices
        ? `<g data-panel-index="true">${txt(panelMap[key] || panelLabels(true)[key], 0, 25, 27, 700)}</g>` : "";
      if (o.panelTitles && title !== names[key]) header += "<title>" + esc(names[key]) + "</title>";
      lines.forEach((line, i) => { header += txt(line, titleX, 24 + i * lineHeight, titleSize, 600); });
      const headerWidth = titleX + Math.max(0, ...lines.map(line => S.textWidth(line, titleSize, p, 600)));
      const entries = !slide && (p.legendMode === "native" || framedLegend) ? root.MFXLegends.entries(key, p, pre) : [];
      const legend = nativeLegend(key, entries, pp, framedLegend ? w : legendWidth(w), 0, P.ink, framedLegend);
      return {
        key, width, header, headerWidth, titleX, headerH: header ? Math.max(31, lines.length * lineHeight + 3) : 0,
        legend: entries.length ? legend.svg : "", legendWidth: legend.width, legendMinW: legend.minWidth + 2 * inset,
        legendH: entries.length ? legend.height - (framedLegend ? 0 : 10) : 0,
      };
    }
    function tile(band, headerH, footerH, slideHeight = 0) {
      const {key, width, header, legend} = band;
      const innerW = width - 2 * inset;
      const headerEnd = inset + headerH + (headerH ? sectionGap : 0);
      const legendGap = footerH ? sectionGap : 0;
      const top = headerEnd + (legendAbove ? footerH + legendGap : 0);
      const fitHeight = slide || o.alignPanels;
      const availableH = Math.max(40, (slide ? slideHeight : width) - headerEnd - inset - footerH - legendGap);
      let sceneW = innerW, sceneH = fitHeight ? availableH + 28 :
        key === "S" ? (width > 900 ? 330 : 395) : selected === "full" ? 535 : 625;
      if (slide) {
        // Give the scientific renderer enough room for all tick labels at the
        // selected font size. Fit that complete scene uniformly into the slide.
        const frame = S.plotFrame(key, sceneParameters, sceneW, sceneH);
        if (key === "A" || key === "B") {
          const growth = Math.max(0, 14 * fs - frame.w);
          sceneW += growth;
          sceneH += growth;
        } else {
          sceneW += Math.max(0, (key === "S" ? 11 : 15) * fs - frame.w);
          if (key === "D") sceneH += Math.max(0, 5 * fs - frame.bottom.h) / 0.38;
        }
      }
      const scene = S.render(key, sceneParameters, pre, mc, sceneW, sceneH, null, "compact" + key);
      const b = scene.bounds || {x:0, y:0, w:innerW, h:sceneH};
      const scale = Math.min(innerW / b.w, fitHeight ? availableH / b.h : 1);
      const plotH = fitHeight ? availableH : Math.ceil(b.h * scale);
      const x = inset + (innerW - b.w * scale) / 2 - b.x * scale;
      const y = top + (plotH - b.h * scale) / 2 - b.y * scale;
      const legendY = legendAbove ? headerEnd : top + plotH + legendGap;
      const h = slide ? slideHeight : o.alignPanels ? width : Math.ceil(legendY + band.legendH + inset);
      const axisX = x + scene.map.x * scale;
      const headerX = Math.max(inset, Math.min(axisX - band.titleX, width - inset - band.headerWidth));
      const legendX = framedLegend ? inset : Math.max(inset, Math.min(axisX, width - inset - band.legendWidth));
      let out = header
        ? `<g data-export-header="" transform="translate(${headerX},${inset})">${header}</g>` : "";
      out += `<g data-plot-bounds="${inset} ${top} ${innerW} ${plotH}" transform="translate(${x},${y}) scale(${scale})">${scene.svg}</g>`;
      if (legend) out += `<g data-export-legend="" transform="translate(${legendX},${legendY})">${legend}</g>`;
      return {key, w:width, h, out};
    }
    let W, H;
    if (slide) {
      ({width: W, height: H} = dimensions(preset, selected, o));
      // Match the plot shapes to a 16:9 slide. Adjacent source panels stay in
      // reading order; width and row height are allocated to the actual shapes.
      const aspect = {A: 1.18, B: 1.13, S: 2.15, C: 1.65, D: 1.55};
      const weight = row => row.reduce((sum, key) => sum + aspect[key], 0);
      const candidates = [keys.length <= 3 ? [keys] : null];
      for (let split = 1; keys.length >= 3 && split < keys.length; split++) {
        if (split <= 3 && keys.length - split <= 3) candidates.push([keys.slice(0, split), keys.slice(split)]);
      }
      const bodyW = W - 2 * pad, bodyH = H - 2 * pad;
      const fitCost = rows => Math.abs(Math.log(
        rows.reduce((height, row) => height + (bodyW - gap * (row.length - 1)) / weight(row), gap * (rows.length - 1)) / bodyH
      ));
      const rows = candidates.filter(Boolean).sort((a,b) => fitCost(a) - fitCost(b))[0];
      const heights = rows.map(row => (bodyW - gap * (row.length - 1)) / weight(row));
      const total = heights.reduce((a,b) => a+b, 0);
      let y = pad;
      rows.forEach((row, i) => {
        const rowH = heights[i] / total * (bodyH - gap * (rows.length - 1));
        const available = bodyW - gap * (row.length - 1);
        const rowBands = row.map(key => bands(key, available * aspect[key] / weight(row)));
        const commonHeader = Math.max(...rowBands.map(b => b.headerH));
        let x = pad;
        for (const band of rowBands) {
          const t = tile(band, o.alignPanels ? commonHeader : band.headerH, 0, rowH);
          placements.push([t, x, y]);
          x += t.w + gap;
        }
        y += rowH + gap;
      });
    } else {
      // Each row fills the physical figure width. The 2 + 3 square arrangement
      // has no empty sixth cell. Every row uses common title and legend baselines.
      let rows;
      if (o.alignPanels) {
        rows = keys.length === 5 ? [keys.slice(0, 2), keys.slice(2)]
          : keys.length === 4 ? [keys.slice(0, 2), keys.slice(2)] : [keys];
      } else {
        rows = [];
        for (let i = 0; i < keys.length;) {
          const spanReference = keys[i] === "S" && (keys.length - i) % 2 === 1;
          const n = spanReference ? 1 : Math.min(2, keys.length - i);
          rows.push(keys.slice(i, i + n));
          i += n;
        }
      }
      const maxCols = Math.max(...rows.map(row => row.length));
      const rowWidth = o.alignPanels && maxCols === 3
        ? Math.max(2 * baseWidth + gap, 3 * 540 + 2 * gap)
        : Math.min(2, keys.length) * baseWidth + (Math.min(2, keys.length) - 1) * gap;
      W = Math.ceil(rowWidth + 2 * pad);
      function measureRow(row) {
        const width = (W - 2 * pad - gap * (row.length - 1)) / row.length;
        const rowBands = row.map(key => bands(key, width));
        return {width, rowBands, headerH: Math.max(...rowBands.map(b => b.headerH)),
          footerH: Math.max(...rowBands.map(b => b.legendH))};
      }
      let measuredRows = rows.map(measureRow);
      if (o.alignPanels) {
        // Keep the physical font sizes stable across normal settings. Only expand
        // a composition when its actual wrapped legend would displace the axes.
        function extraWidth(plans) {
          return Math.max(0, ...plans.map(({width, headerH, footerH, rowBands}) => {
            // The population panel has two stacked axes; its shorter axis still
            // needs five distinct tick labels at the selected annotation size.
            const minimum = Math.max(...rowBands.map(b => {
              if (b.key === "D") return 102 + Math.max(46, fs * 3.3) + fs * 3.65 / .38;
              if (b.key === "A" || b.key === "B") return 8 + 3.35 * fs + Math.max(245, 12 * fs);
              return Math.max(215, 9 * fs);
            }));
            const required = Math.max(2 * inset + headerH + footerH + 2 * sectionGap + minimum,
              ...rowBands.map(b => b.legendMinW));
            return rowBands.length * (required - width);
          }));
        }
        let extra = extraWidth(measuredRows);
        if (keys.length === 5 && extra > W * .075) {
          const alternative = [keys.slice(0, 3), keys.slice(3)];
          const plans = alternative.map(measureRow), alternativeExtra = extraWidth(plans);
          if (alternativeExtra < extra) {
            rows = alternative;
            measuredRows = plans;
            extra = alternativeExtra;
          }
        }
        if (extra > 0) {
          W += Math.ceil(extra);
          measuredRows = rows.map(measureRow);
        }
      }
      let nextY = pad;
      for (const {width, rowBands, headerH, footerH} of measuredRows) {
        const tiles = rowBands.map(b => tile(b, headerH, o.alignPanels ? footerH : b.legendH));
        tiles.forEach((t,i) => placements.push([t, pad + i * (width + gap), nextY]));
        nextY += Math.max(...tiles.map(t => t.h)) + gap;
      }
      H = Math.ceil(nextY - gap + pad);
    }
    const fontCSS = (root.MFXFonts?.css || "")
      .split(/(?=@font-face)/)
      .filter((rule) =>
        rule.includes("font-family:" + family.split(",")[0] + ";"),
      )
      .join("");
    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="MINFLUX scientific artwork"><title>MINFLUX scientific artwork</title>${embeddedFontNotice(p.fontFamily)}<style>${fontCSS}</style>${o.transparent ? "" : `<rect width="${W}" height="${H}" fill="${P.surface}"/>`}` +
      placements
        .map(
          ([t, x, y]) =>
            `<g data-panel="${panelMap[t.key] || "C"}" data-science-panel="${t.key}" data-panel-width="${t.w}" data-panel-height="${t.h}" transform="translate(${x},${y})">${t.out}</g>`,
        )
        .join("") +
      "</svg>"
    );
  }
  function svg(
    p,
    pre,
    mc,
    preset = "publication",
    selected = "full",
    options = {},
  ) {
    if (pre.invalid || pre.pending || pre.provisional || mc?.provisional)
      throw Error("Cannot export an invalid or pending scientific state");
    if (options.panels && options.panels.length === 0)
      throw Error("Select at least one panel");
    const custom =
      options.panels &&
      JSON.stringify(options.panels) !== JSON.stringify(canonicalPanels);
    if (preset === "presentation" || options.tightLayout || options.alignPanels || custom)
      return compactSVG(p, pre, mc, preset, selected, options);
    const o = { ...defaults(), ...options },
      { width: W, height: H } = dimensions(preset, selected, o),
      P = S.palette(p),
      labels = root.MFXExport.labels({
        ...o,
        reference: o.reference || selected === "S",
      }),
      fs = Math.max(16, (p.fontSize || 13) * 1.45),
      family = S.fontFamily(p);
    const pp = {
      ...p,
      fontSize: fs,
      legendFontSize: (p.legendFontSize || 11) * 1.45,
      bLineWidth: (p.bLineWidth ?? Math.max(1, p.lineWidth * 0.65)) * 1.45,
      lineWidth: p.lineWidth * 1.45,
      gridWidth: p.gridWidth * 1.45,
      gridWidthA: p.gridWidthA * 1.45,
      gridWidthB: p.gridWidthB * 1.45,
      showStatistics: true,
      transparentBackground: o.transparent,
    };
    const probeW = selected === "full" ? (W - 124) / 2 : W - 80,
      probeH =
        selected === "full"
          ? (H - 80 - (o.reference ? 466 : 0) - (o.reference ? 88 : 44)) / 2
          : H - 80;
    if (
      selectedPanels(o).some((key) => {
        const rows =
            p.legendMode === "native"
              ? root.MFXLegends.entries(key, p, pre)
              : [],
          foot = rows.length
            ? nativeLegend(key, rows, pp, legendWidth(probeW), 0, P.ink).height + 12
            : 12,
          plotH =
            probeH -
            (o.panelTitles ? 58 : o.panelIndices ? 40 : 0) -
            (key === "C" ? 32 : 0) -
            foot;
        return plotH < 220 || S.layout(key, pp, pre, probeW, plotH).band > 0;
      })
    )
      return compactSVG(p, pre, mc, preset, selected, o);
    const fontCSS = (root.MFXFonts?.css || "")
      .split(/(?=@font-face)/)
      .filter((rule) =>
        rule.includes("font-family:" + family.split(",")[0] + ";"),
      )
      .join("");
    const txt = (
      s,
      x,
      y,
      size = fs,
      color = P.ink,
      weight = p.annotationFontWeight || 400,
    ) =>
      `<text x="${x}" y="${y}" font-family="${esc(family)}" font-size="${size}" fill="${color}" font-weight="${weight}">${esc(s)}</text>`;
    let a = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="MINFLUX scientific artwork"><title>MINFLUX scientific artwork</title>${embeddedFontNotice(p.fontFamily)}<style>${fontCSS}</style>${o.transparent ? "" : `<rect width="${W}" height="${H}" fill="${P.surface}"/>`}`;
    function panel(key, x, y, w, h) {
      const top = o.panelTitles ? 58 : o.panelIndices ? 40 : 0;
      const rows = p.legendMode === "native" ? root.MFXLegends.entries(key, p, pre) : [];
      const legend = nativeLegend(key, rows, pp, legendWidth(w), 0, P.ink);
      const foot = rows.length ? legend.height + 12 : 12;
      const scene = S.render(key, pp, pre, mc, w, h - top - foot, null, "export" + key);
      const axisX = scene.map.x, titleX = o.panelIndices ? 45 : 0, size = key === "S" ? 25 : 22;
      const headingWidth = titleX + (o.panelTitles ? S.textWidth(names[key], size, pp, 600) : 0);
      const headerX = Math.max(0, Math.min(axisX - titleX, w - headingWidth));
      let out = `<g data-export-header="" transform="translate(${headerX},0)">`;
      if (o.panelIndices) out += `<g data-panel-index="true">${txt(labels[key] || "C", 0, 28, 30, P.ink, 700)}</g>`;
      if (o.panelTitles) out += txt(names[key], titleX, 28, size, P.ink, 600);
      out += `</g><g transform="translate(0,${top})">${scene.svg}</g>`;
      if (rows.length) {
        const legendX = Math.max(0, Math.min(axisX, w - legend.width));
        out += `<g data-export-legend="" transform="translate(${legendX},${h - foot + 8})">${legend.svg}</g>`;
      }
      a += `<g data-panel="${labels[key] || "C"}" data-science-panel="${key}" transform="translate(${x},${y})">${out}</g>`;
    }
    const pad = 40,
      gap = 44;
    if (selected === "full") {
      const pw = (W - 2 * pad - gap) / 2,
        sh = o.reference ? 466 : 0,
        ph = (H - 2 * pad - sh - (o.reference ? 2 : 1) * gap) / 2;
      panel("A", pad, pad, pw, ph);
      panel("B", pad + pw + gap, pad, pw, ph);
      if (o.reference) panel("S", pad, pad + ph + gap, W - 2 * pad, sh);
      const row = pad + ph + gap + (o.reference ? sh + gap : 0);
      panel("C", pad, row, pw, ph);
      panel("D", pad + pw + gap, row, pw, ph);
    } else {
      if (!["A", "B", "S", "C", "D"].includes(selected))
        throw Error("Unknown panel");
      panel(selected, pad, pad, W - 2 * pad, H - 2 * pad);
    }
    return a + "</svg>";
  }
  root.MFXExport = {
    selectedPanels,
    labels,
    parameterRows,
    parameterTable,
    svg,
    defaults,
    dimensions,
    artworkDimensions,
    pngWithResolution,
    makeCaption,
    makeMetadata,
    metricName,
    panelLabels,
    names,
  };
})(globalThis);
