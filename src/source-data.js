/* Publication source data for a single immutable run. Browser and Node entry point. */
(function (root) {
  "use strict";

  const panels = [
    {
      key: "A", file: "panel_A_optical_field.csv", title: "Optical field",
      columns: ["record_type", "series", "point_index", "row_index", "column_index", "x_nm", "y_nm", "radius_nm", "relative_intensity", "masked"],
      write: opticalRows,
    },
    {
      key: "B", file: "panel_B_brownian_paths.csv", title: "Brownian paths",
      columns: ["record_type", "path_index", "vertex_index", "integration_step", "time_us", "x_nm", "y_nm", "radius_nm", "category", "sampled_exit", "endpoint_inside", "path_drawn"],
      write: trajectoryRows,
    },
    {
      key: "S", file: "panel_C_analytical_probabilities.csv", title: "Analytical path probabilities",
      columns: ["point_index", "u", "p_disk_survival", "p_disk_endpoint", "p_ball_survival"],
      write: referenceRows,
    },
    {
      key: "C", file: "panel_D_acquisition_probability.csv", title: "Acquisition and retention probability",
      columns: ["record_type", "row_index", "column_index", "d_um2_s", "rate_khz", "d_right_um2_s", "rate_top_khz", "probability", "masked", "target_probability", "bracket_width_um2_s", "residual_probability", "within_axes"],
      write: acquisitionRows,
    },
    {
      key: "D", file: "panel_E_diffusion_selection.csv", title: "Diffusion selection",
      columns: ["record_type", "index", "d_um2_s", "d_left_um2_s", "d_right_um2_s", "truth_density_s_per_um2", "observed_density_s_per_um2", "p_scout", "p_first", "p_retained", "n_generated", "n_scout", "n_first", "n_retained", "p_retained_empirical", "wilson95_low", "wilson95_high", "interval_visible_workspace", "interval_visible_figure"],
      write: selectionRows,
    },
  ];

  function csvValue(value) {
    if (value == null || (typeof value === "number" && !Number.isFinite(value))) return "";
    if (typeof value === "boolean") return value ? "1" : "0";
    const raw = String(value);
    return /[",\r\n]/.test(raw) ? '"' + raw.replace(/"/g, '""') + '"' : raw;
  }

  function opticalRows({ p, pre }, add) {
    if (!pre.g) return "Optical geometry is unavailable.";
    const core = root.MFXCore;
    const grid = root.MFXScene.opticalField(p);
    const { values, xCenters, yCenters } = grid;
    yCenters.forEach((y, j) => xCenters.forEach((x, i) => {
      const intensity = values[j * xCenters.length + i];
      add({ record_type: "cell", series: p.opticalMode, row_index: j, column_index: i,
        x_nm: x, y_nm: y, relative_intensity: intensity, masked: !Number.isFinite(intensity) });
    }));
    const vertices = core.vertices(p);
    function point(record_type, series, point_index, xy, radius_nm) {
      add({ record_type, series, point_index, x_nm: xy[0], y_nm: xy[1], radius_nm });
    }
    function originCircle(series, radius) { point("circle", series, 0, [0, 0], radius); }
    if (p.showMono || p.showIncFill) {
      core.monotoneBoundary(p).forEach((xy, i) => point("polyline", "increasing_branch_overlap", i, xy));
    }
    if (p.showExposureCircles) vertices.forEach((xy, i) => point("circle", "exposure_rising_branch", i, xy, pre.g.rho));
    if (p.showTCP && p.boundary === "polygon") {
      const polygon = vertices.filter(([x, y]) => Math.hypot(x, y) > 1e-9);
      if (polygon.length) [...polygon, polygon[0]].forEach((xy, i) => point("polyline", "tcp_polygon", i, xy));
    } else if (p.showTCP) {
      originCircle("tcp_circumcircle", pre.g.circum);
    }
    if (p.showDisk && pre.g.radius > 0) originCircle("safe_disk", pre.g.radius);
    if (p.showGuard && pre.g.effectiveRadius > 0 && pre.g.effectiveRadius < pre.g.radius - 0.1) {
      originCircle("guarded_disk", pre.g.effectiveRadius);
    }
    if (p.showDetection) originCircle("collection_half_height", p.detectionFwhm / 2);
    if (p.showMinima) vertices.forEach((xy, i) => point("marker", "scouting_minimum", i, xy));
    if (p.showEmitter) point("marker", "initial_emitter", 0, [p.emitterX, p.emitterY]);
    return `${xCenters.length} × ${yCenters.length} cells. View width ${grid.span} nm. Active geometric overlays follow the cells.`;
  }

  function trajectoryRows({ p, pre, mc }, add) {
    const t = mc?.trajectories;
    if (!t?.paths?.length) return "No realized trajectories are available.";
    add({ record_type: "working_disk", x_nm: 0, y_nm: 0, radius_nm: pre.g.radius });
    add({ record_type: "initial_position", x_nm: p.emitterX, y_nm: p.emitterY });
    const shown = p.showTrajectories ? Math.min(t.paths.length, p.pathsShown || 24) : 0;
    t.paths.forEach((path, index) => {
      path.points.forEach(([x, y], vertex) => {
        // The engine keeps the initial point, every second step, and the final point.
        const step = Math.min(2 * vertex, t.steps);
        add({ record_type: "trajectory", path_index: index, vertex_index: vertex, integration_step: step,
          time_us: step === t.steps ? t.T : step * t.dt, x_nm: x, y_nm: y,
          category: path.category, sampled_exit: path.escaped, endpoint_inside: path.endpointInside,
          path_drawn: index < shown });
      });
    });
    return `${t.paths.length} realized paths, ${shown} drawn. Duration ${t.T} µs, integration step ${t.dt} µs, ${t.steps} steps. Classification uses every integration step.`;
  }

  function referenceRows({ p }, add) {
    const { u, disk, endpoint, ball } = root.MFXScene.referenceProbabilities(p);
    u.forEach((v, i) => add({ point_index: i, u: v, p_disk_survival: disk[i],
      p_disk_endpoint: endpoint[i], p_ball_survival: ball?.[i] }));
    return `${u.length} dimensionless times. 3D ball reference ${ball ? "enabled" : "disabled"}.`;
  }

  function acquisitionRows({ p, pre }, add) {
    if (!pre.heat?.length || !pre.gridD?.length || !pre.gridPsi?.length) return "No acquisition grid is available.";
    const ds = pre.gridD, rates = pre.gridPsi;
    let cells = 0, masked = 0;
    rates.forEach((rate, j) => ds.forEach((d, i) => {
      const isCell = j < rates.length - 1 && i < ds.length - 1;
      const value = pre.heat[j][i];
      if (isCell) { cells++; if (!Number.isFinite(value)) masked++; }
      add({ record_type: isCell ? "cell" : "edge_node", row_index: j, column_index: i,
        d_um2_s: d, rate_khz: rate, d_right_um2_s: isCell ? ds[i + 1] : null,
        rate_top_khz: isCell ? rates[j + 1] : null, probability: value, masked: !Number.isFinite(value) });
    }));
    for (const [j, row] of root.MFXScene.acquisitionContour(p, pre).entries()) {
      add({ record_type: "contour", row_index: j, d_um2_s: row.D, rate_khz: row.psi,
        target_probability: p.q, bracket_width_um2_s: row.bracketWidth, residual_probability: row.residual,
        within_axes: Number.isFinite(row.D) });
    }
    for (const [j, point] of (pre.contourPath || []).entries()) {
      add({ record_type: "contour_vertex", row_index: j, d_um2_s: point.D, rate_khz: point.psi,
        target_probability: p.q, bracket_width_um2_s: point.bracketWidth, residual_probability: point.residual,
        within_axes: true });
    }
    const d = p.selectedD, rate = p.psi;
    const metric = p.metric === "survival" ? "conditionalSurvival" : p.metric === "local" ? "local" : "retained";
    const value = pre.selected?.[metric];
    add({ record_type: "operating_point", d_um2_s: d, rate_khz: rate, probability: value,
      masked: !Number.isFinite(value), within_axes: d >= ds[0] && d <= ds.at(-1) && rate >= rates[0] && rate <= rates.at(-1) });
    return `${cells} painted cells, ${masked} masked. Grid ${ds.length} diffusion nodes × ${rates.length} rate nodes. Metric ${root.MFXExport.metricName(p)}. Contour level ${p.q}.`;
  }

  function selectionRows({ p, pre, mc, composition, presentation }, add) {
    if (!pre.xs?.length) return "No density or selection points are available.";
    const bins = pre.densityDrawing, observed = pre.idealAbsolute > 0;
    if (bins) {
      bins.truth.forEach((v, i) => add({ record_type: "density_bin", index: i,
        d_left_um2_s: bins.edges[i], d_right_um2_s: bins.edges[i + 1],
        truth_density_s_per_um2: v, observed_density_s_per_um2: observed ? bins.observed[i] : null }));
    }
    pre.xs.forEach((d, i) => {
      const row = { record_type: "curve_point", index: i, d_um2_s: d,
        p_scout: pre.stats[i][0], p_first: pre.stats[i][1], p_retained: pre.weights[i] };
      if (!bins) {
        row.truth_density_s_per_um2 = pre.trueY[i];
        row.observed_density_s_per_um2 = observed ? pre.observed[i] : null;
      }
      add(row);
    });
    if (mc?.binCenters?.length) {
      const count = mc.binCenters.length;
      mc.binCenters.forEach((d, i) => {
        const generated = mc.trueHist[i], retained = mc.retHist[i];
        const visible = generated >= 10 && d >= (pre.displayDMin ?? 0) && d <= (pre.displayDMax ?? pre.xs.at(-1));
        add({ record_type: "mc_bin", index: i, d_um2_s: d,
          d_left_um2_s: (i * mc.xmax) / count, d_right_um2_s: ((i + 1) * mc.xmax) / count,
          n_generated: generated, n_scout: mc.detHist[i], n_first: mc.locHist[i], n_retained: retained,
          p_retained_empirical: generated ? retained / generated : null,
          wilson95_low: generated ? mc.binBounds[i][0] : null, wilson95_high: generated ? mc.binBounds[i][1] : null,
          interval_visible_workspace: visible && p.showStatistics !== false,
          interval_visible_figure: visible && composition.includes("D") && (!presentation || p.showStatistics !== false) });
      });
      const over = mc.histogramOverflow;
      if (over) add({ record_type: "mc_outside_bins", n_generated: over.truth, n_scout: over.detected,
        n_first: over.localized, n_retained: over.retained });
    }
    return [
      bins ? `Density drawn as ${bins.truth.length} interval-mass bins (${bins.substeps} substeps per bin).` : "Density drawn as connected curve points.",
      observed ? `Analytical absolute retention ${pre.idealAbsolute}.` : "Absolute retention is zero. Retained mobility density is undefined and its column is empty.",
      mc?.binCenters?.length ? `${mc.binCenters.length} Monte Carlo bins.` : "No Monte Carlo bin results are available.",
    ].join(" ");
  }

  function runSettings(p, pre, mc, o) {
    const c = root.MFXCore;
    if (!pre || pre.invalid || !pre.g) return `Seed ${p.seed}. No validated result geometry.`;
    const unit = (v) => Number.isFinite(v) ? String(v) : "undefined";
    return [
      `Seed ${p.seed}. Generated population ${mc?.N ?? "unavailable"}. Path sample requested ${p.trajectoryCount}. Selected D ${p.selectedD} µm²/s.`,
      `Scan geometry ${p.geometry}, boundary ${p.boundary}, diameter L ${p.L} nm, excitation Gaussian-envelope FWHM ${p.fwhm} nm, detection FWHM ${p.detectionFwhm} nm. Emitter (${p.emitterX}, ${p.emitterY}) nm, safety factor ${p.safety}, guard ${p.guard} nm. Working radius ${pre.g.radius} nm, effective radius ${pre.g.effectiveRadius} nm.`,
      `Photon-rate mode ${p.detectionWeighted ? "fixed based on r₀ (ψ₀ h_det(r₀) frozen at initial position)" : "fixed detected rate"}. Input rate ${p.psi} kHz. Effective rate ${unit(pre.effectiveRate)} kHz. Photon limit ${p.photons}, dwell ${p.dwell} µs, cycle overhead ${c.cycleOverhead(p)} µs, repositioning ${p.repositionOverhead} µs, maximum cycles ${p.maxCycles}, required updates ${p.updates}.`,
      p.timingMode === "components" ? `Parametrized timing uses N_TCP ${p.N_TCP}, CFR check ${p.delta_CFR ? "on" : "off"}, CFR dwell fraction ${p.gamma_CFR}, visit time ${p.t_EOD} µs.` : "Flat-rate timing uses the entered cycle overhead.",
      `Active population (diffusion quantities in µm²/s) ${JSON.stringify(c.populationDescription(p))}.`,
      `Optical mode ${p.opticalMode}, exposure index ${p.exposureIndex}, spatial magnification ${p.spatialScale || 1}. Heatmap palette ${p.colorBlind ? "cividis" : p.color}, color transform ${p.heatmapNorm}.`,
      `Diffusion axes ${unit(pre.displayDMin)} to ${unit(pre.displayDMax)} µm²/s. Density maximum ${p.densityMax > 0 ? p.densityMax + " s/µm²" : "automatic"}. Legend ${o.preset === "presentation" ? "none (presentation)" : p.legendMode}, placement ${p.legendPlacement}. Figure preset ${o.preset === "presentation" ? "Presentation figure" : "Publication figure"}, tight layout ${!!o.tightLayout}, aligned panels ${!!o.alignPanels}, transparent background ${!!o.transparent}.`,
      pre.warnings?.length ? "Model warnings\n" + pre.warnings.map(s => "  " + s).join("\n") : "",
    ].filter(Boolean).join("\n");
  }

  const dictionary = `Reading the tables
All files use UTF-8, comma-separated fields and a header. Indices start at zero. Numeric text round-trips to the underlying double-precision values. Probabilities are fractions between zero and one. An empty field means undefined, unavailable or inapplicable for that row. Numeric zero is a measured count or a defined model value. Flags use 1 for true and 0 for false. A header-only file contains no available observations. View limits can crop exported coordinates.

A  Optical field
The 64 × 64 source grid gives cell-center x_nm and y_nm and untransformed relative_intensity. The continuous optical field is sampled separately for display. The square field spans the view width listed above. Divide that width by the number of columns for the cell width. Columns increase to the right and rows increase downward. The single exposure is peak-normalized. The mean is the equal-exposure average. The weighted mode multiplies the mean by Gaussian collection efficiency. A nonfinite cell is marked masked=1 and its value is empty. Circle rows give a center and radius_nm. For each polyline series connect points in point_index order. Markers give positions of the initial emitter and enabled scouting minima. A minimum's point_index is its scan index. The optical mode and active overlay series are recorded in series.

B  Brownian paths
Each trajectory row gives a saved vertex for one path in nanometers. Group by path_index, sort by vertex_index and draw paths with path_drawn=1. integration_step counts integration steps, time_us is elapsed microseconds. The first and final positions are included. Intermediate vertices are stored every two steps. The sampled_exit and endpoint_inside flags repeat the path classification. The survived category has no sampled exit, returned has a sampled exit followed by an inside endpoint, and escaped ends outside. Between-step exits can be missed. Path classes and stored samples include the entire path-statistics cohort. The working_disk row gives the circle center and radius. The initial_position row locates the cross. Path duration is the conditional mean completion time where available, otherwise the model uses one cycle.

C  Analytical path probabilities
Each point_index gives one value of the dimensionless time u=DT/R². p_disk_survival is centered 2D first-exit survival, p_disk_endpoint is centered 2D endpoint occupancy, and p_ball_survival is the optional centered 3D ball first-exit reference. An empty ball column means that reference was disabled. Connect points in index order. These deterministic curves have no sampling intervals.

D  Acquisition and retention probability
The rate axis is in kHz. It is the nominal rate ψ₀ in fixed-based-on-r₀ mode and the detected rate ψ in fixed mode. Each cell record is evaluated at its lower-left node (d_um2_s, rate_khz) and fills the rectangle up to (d_right_um2_s, rate_top_khz). Diffusion units are µm²/s. The last row and column of evaluated nodes are edge_node records with zero painted area. Grid row_index increases with rate and column_index increases with D. Use probability for the raw cell value. A masked=1 cell has an undefined probability and a separate gray display color. A finite zero has masked=0. For both heatmaps only the color mapping clamps values to [0,1] and applies the selected linear, square-root or log1p(99v)/ln(100) transform.
Each contour row locates the target_probability crossing at a heatmap grid rate. A blank d_um2_s indicates an unbracketed or undefined crossing. To reproduce the plotted line, connect contour_vertex rows in their listed order. These vertices include the intersections with the axis limits and additional model crossings along curved sections. bracket_width_um2_s and residual_probability describe the root precision. Vertices solved at a fixed D on an axis edge have a blank diffusion bracket width. The operating_point record gives the selected diffusion, rate and metric, with within_axes indicating whether the marker lies inside the displayed bounds.

E  Diffusion selection
For curve_point rows, connect in index order. p_scout, p_first and p_retained are absolute probabilities of the scouting stage, scout plus first update, and scout plus all required updates. truth_density_s_per_um2 is the ground-truth density. observed_density_s_per_um2 is the retained density conditional on retention and normalized on the full model support. Densities have units s/µm² and are independent of the displayed diffusion limits. When the point grid under-resolves the density, the plotted heights are in separate density_bin rows. Draw each constant height from d_left_um2_s to d_right_um2_s. Blank observed heights at zero retention indicate an undefined conditional density.
Each mc_bin is a left-closed, right-open diffusion bin. d_um2_s is its center. n_generated, n_scout, n_first and n_retained are integer particle counts. p_retained_empirical is n_retained / n_generated. wilson95_low and wilson95_high are the 95% Wilson bounds on this fraction. Empty bins have blank empirical estimates and bounds. At least ten generated particles are needed for a visible interval. interval_visible_workspace and interval_visible_figure account for axis clipping, active display and figure inclusion. The plotted bars connect the lower and upper bounds. The empirical estimate is supplied for interpretation. mc_outside_bins records stage counts outside the finite histogram. Together with those counts the bin totals recover the entire simulated population.`;

  function entries(p, pre, mc, options = {}) {
    if (pre?.pending || pre?.provisional || mc?.provisional) throw Error("Wait for the complete calculation before exporting source data.");
    const o = { ...root.MFXExport.defaults(), ...options };
    const active = root.MFXExport.selectedPanels(o);
    const composition = o.selected && o.selected !== "full" ? active.filter(k => k === o.selected) : active;
    const letters = root.MFXExport.labels(o);
    const ctx = { p, pre, mc, composition, presentation: o.preset === "presentation" };
    const files = [], listing = [], states = [];
    for (const [i, panel] of panels.entries()) {
      const rows = [panel.columns.join(",")];
      const add = obj => rows.push(panel.columns.map(key => csvValue(obj[key])).join(","));
      const state = !pre || pre.invalid
        ? (pre?.invalid ? "Invalid input. No panel observations." : "No calculated results are available.")
        : panel.write(ctx, add);
      const position = composition.indexOf(panel.key);
      const scope = position === -1 ? "omitted" : `${position + 1} | ${o.panelIndices === false ? "hidden" : letters[panel.key]}`;
      const label = String.fromCharCode(65 + i);
      listing.push(`${panel.file} | ${label} · ${panel.title} | ${panel.key} | ${scope === "omitted" ? "omitted | -" : scope} | ${rows.length - 1}`);
      states.push(label + "  " + state);
      files.push({ name: panel.file, data: rows.join("\r\n") + "\r\n" });
    }
    const readme = [
      "MINFLUX Tracking Window Explorer v0.1.1\nPublication source data • format 1",
      "Each stable filename refers to the corresponding workspace panel. Figure positions are one-based and follow the current export scope. The printed letter follows the current panel selection and letter settings, including for a single-panel scope.",
      ["CSV file | Workspace panel | Science key | Figure position | Printed letter | Data rows", ...listing].join("\n"),
      "Results in this export\n" + states.join("\n"),
      "Effective model and figure settings\n" + runSettings(p, pre, mc, o),
      dictionary,
    ].join("\n\n") + "\n";
    return [{ name: "README.txt", data: readme }, ...files];
  }

  const api = { entries };
  root.MFXSourceData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
