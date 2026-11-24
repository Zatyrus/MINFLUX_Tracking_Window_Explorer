function installTrackingEngine() {
/* Seeded, independent-population acquisition model and finite-step Brownian illustrations. */
(function (root) {
  "use strict";
  const C = root.MFXCore;
  function rng(seed) {
    let s = Math.floor(seed) >>> 0 || 0x9e3779b9;
    const next = function () {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
    next.state = () => s >>> 0;
    return next;
  }
  function gaussian(rand) {
    return (
      Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-15))) *
      Math.cos(2 * Math.PI * rand())
    );
  }
  function sampleD(p, rand) {
    if (p.popMode === "range") {
      const u = rand();
      return p.popLaw === "loguniform"
        ? p.dmin * (p.dmax / p.dmin) ** u
        : p.dmin + (p.dmax - p.dmin) * u;
    }
    if (p.popMode === "lognormal") {
      const s = Math.sqrt(Math.log1p((p.sd / p.mean) ** 2));
      return Math.exp(Math.log(p.mean) - (s * s) / 2 + s * gaussian(rand));
    }
    const bound = C.truncationBounds(p);
    if (bound.lower !== 0 || Number.isFinite(bound.upper)) {
      const a = (bound.lower - p.mean) / p.sd,
        b = (bound.upper - p.mean) / p.sd;
      let z;
      if (b - a < 1) {
        const mode = Math.min(b, Math.max(a, 0));
        do {
          z = a + (b - a) * rand();
        } while (rand() > Math.exp(-0.5 * (z - mode) * (z + mode)));
      } else if (a > 0 || b < 0) {
        const sign = a > 0 ? 1 : -1,
          low = sign === 1 ? a : -b,
          high = sign === 1 ? b : -a,
          alpha = (low + Math.sqrt(low * low + 4)) / 2;
        do {
          z =
            low -
            Math.log1p(-rand() * -Math.expm1(-alpha * (high - low))) / alpha;
        } while (rand() > Math.exp(-0.5 * (z - alpha) ** 2));
        z *= sign;
      } else {
        do {
          z = gaussian(rand);
        } while (z < a || z > b);
      }
      return Math.min(bound.upper, Math.max(bound.lower, p.mean + p.sd * z));
    }
    let x;
    do {
      x = p.mean + p.sd * gaussian(rand);
    } while (x < 0);
    return x;
  }
  function wilson(k, n) {
    if (n === 0) return [0, 1];
    const z = 1.95996398454,
      p = k / n,
      a = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / a,
      d = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / a;
    return [Math.max(0, c - d), Math.min(1, c + d)];
  }
  function selectionSummary(p, n = 1400) {
    // One support-adapted quadrature accumulates stage yields and the first D
    // moment together, avoiding repeated survival evaluations for the live HUD.
    const stage = C.prepareStages(p),
      out = { initial: 0, local: 0, retained: 0, moment: 0 };
    const bound = C.truncationBounds(p);
    if (
      p.popMode === "truncnormal" &&
      (bound.lower !== 0 || Number.isFinite(bound.upper))
    ) {
      for (const node of C.truncatedNormal(p).grid(n)) {
        const v = stage(node.D);
        out.initial += node.weight * v.initial;
        out.local += node.weight * v.local;
        out.retained += node.weight * v.retained;
        out.moment += node.weight * v.retained * node.D;
      }
      for (const key of ["initial", "local", "retained"])
        out[key] = C.clamp(out[key], 0, 1);
      return out;
    }
    for (let i = 0; i < n; i++) {
      let D, weight;
      if (p.popMode === "range") {
        if (p.dmax <= p.dmin || (p.popLaw === "loguniform" && p.dmin <= 0))
          return out;
        const u = (i + 0.5) / n;
        D =
          p.popLaw === "loguniform"
            ? Math.exp(Math.log(p.dmin) + u * Math.log(p.dmax / p.dmin))
            : p.dmin + u * (p.dmax - p.dmin);
        weight = 1 / n;
      } else if (p.popMode === "lognormal") {
        const sig = Math.sqrt(Math.log1p((p.sd / p.mean) ** 2)),
          mu = Math.log(p.mean) - (sig * sig) / 2,
          z = -8 + ((i + 0.5) * 16) / n;
        D = Math.exp(mu + sig * z);
        weight = ((Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * 16) / n;
      } else {
        // Integrate in standardized coordinates so a narrow distribution far
        // from zero cannot fall between every D-grid point. The omitted normal
        // tails beyond +/-9 have probability below 3e-19 after truncation.
        const lo = Math.max(-9, -p.mean / p.sd),
          dz = (9 - lo) / n,
          z = lo + (i + 0.5) * dz;
        D = Math.max(0, p.mean + p.sd * z);
        weight =
          (Math.exp(-0.5 * z * z) * dz) /
          (Math.sqrt(2 * Math.PI) * C.normCDF(p.mean / p.sd));
      }
      const v = stage(D);
      out.initial += weight * v.initial;
      out.local += weight * v.local;
      out.retained += weight * v.retained;
      out.moment += weight * v.retained * D;
    }
    for (const k of ["initial", "local", "retained"])
      out[k] = C.clamp(out[k], 0, 1);
    return out;
  }
  function selectionIntegral(
    p,
    n = 1400,
    moment = false,
    stageName = "retained",
  ) {
    const v = selectionSummary(p, n);
    return moment ? v.moment : v[stageName];
  }
  function chartMax(p) {
    const bounds = C.populationBounds(p);
    return Math.max(0.001, bounds[1] * 1.07, p.selectedD * 1.2);
  }
  function metricValue(stages, metric) {
    return metric === "survival" ? stages.conditionalSurvival : metric === "local" ? stages.local : stages.retained;
  }
  function contourAtRate(p, psi, lo, hi, stage, tolerance = 1e-6) {
    const value = D => metricValue(stage(D), p.metric);
    let a = lo, b = hi;
    const fa = value(a), fb = value(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb) || fa < p.q || fb > p.q)
      return { psi, D: null, bracketWidth: null };
    if (fa === p.q) return { psi, D: a, bracketWidth: 0 };
    for (let i = 0; i < 70 && b - a > tolerance; i++) {
      const m = (a + b) / 2;
      if (value(m) >= p.q) a = m;
      else b = m;
    }
    const D = (a + b) / 2;
    return {psi, D, bracketWidth: b - a, residual: Math.abs(value(D) - p.q)};
  }
  function refinedContour(p, rates, lo, hi, tolerance = 1e-6) {
    return rates.map(psi => contourAtRate(p, psi, lo, hi, C.prepareStages(p, psi), tolerance));
  }
  function previewCrossing(p, psi, lo, hi, stage, row) {
    let a = lo, b = hi, left = row?.[0] ?? metricValue(stage(a), p.metric);
    let right = row?.at(-1) ?? metricValue(stage(b), p.metric);
    if (!Number.isFinite(left) || !Number.isFinite(right) || left < p.q || right > p.q)
      return {psi, D: null};
    if (left === p.q) return {psi, D: lo, bracketWidth: 0, residual: 0};
    if (right === p.q) return {psi, D: hi, bracketWidth: 0, residual: 0};
    if (row) {
      const i = Math.max(1, row.findIndex(v => v <= p.q));
      const cell = (hi - lo) / (row.length - 1);
      a = lo + (i - 1) * cell; b = lo + i * cell;
      left = row[i - 1]; right = row[i];
    }
    // Start inside the already sampled bracket. Safeguard linear interpolation
    // on flat plateaus; these roots are used only for the temporary display.
    let d, f;
    for (let i = 0; i < 15; i++) {
      d = a + (b - a) * (left === right ? 0.5 : C.clamp((left - p.q) / (left - right), 0.08, 0.92));
      f = metricValue(stage(d), p.metric);
      if (Math.abs(f - p.q) < 1e-7 || b - a < (hi - lo) / 8192) break;
      if (f >= p.q) { a = d; left = f; } else { b = d; right = f; }
    }
    return {psi, D: d, bracketWidth: b - a, residual: Math.abs(f - p.q)};
  }
  // For each displayed metric, increasing D lowers the probability and a faster
  // photon clock raises it. Its level enters through the left or bottom edge
  // and leaves through the right or top. Find those intersections in the model
  // itself, including when both lie between two heatmap rows.
  let contourCache;
  function reusableContour(key, lo, hi, requirePrecise) {
    if (contourCache?.key !== key || (requirePrecise && !contourCache.precise)) return null;
    const {points, left, right} = contourCache;
    if (lo === left && hi === right) return points;
    // A completed figure must use the same vertices for its final bounds,
    // irrespective of which viewport the user visited on the way there.
    if (requirePrecise) return null;
    // The automatic D axis can expand on each slider event. A curve that
    // already reaches the rate limits needs no new roots on the extended side.
    if (points.length && (lo === left || (points[0].D > left && points[0].D >= lo)) &&
        (hi === right || (points.at(-1).D < right && points.at(-1).D <= hi)) &&
        hi - lo >= 0.9 * (right - left)) return points;
    return null;
  }
  function visibleContour(p, lo, hi, bottom, top, modelKey, previewStages = null) {
    const key = modelKey + "|" + p.q, retained = reusableContour(key, lo, hi, !previewStages);
    if (retained) return retained;
    const result = [];
    const spanD = hi - lo, spanPsi = top - bottom;
    // Conditioning on photon acquisition at exactly zero rate is undefined.
    // Start just inside the model domain in that one case.
    const lowRate = bottom === 0 && p.metric === "survival" ? top * 1e-12 : bottom;
    const stageAt = psi => previewStages?.get(psi)?.stage || C.prepareStages(p, psi);
    const atLow = stageAt(lowRate), atHigh = stageAt(top);
    const value = (stage, d) => metricValue(stage(d), p.metric);
    const atRate = (psi, stage = stageAt(psi)) => previewStages
      ? previewCrossing(p, psi, lo, hi, stage, previewStages.get(psi)?.row)
      : contourAtRate(p, psi, lo, hi, stage, Math.min(1e-6, spanD * 1e-7));
    function atSide(d) {
      let a = lowRate, b = top;
      // Reuse the preview's prepared photon clocks to bracket an edge, then
      // bisect to a small fraction of a screen pixel. Exports use tighter roots.
      if (previewStages) for (const [psi, {row}] of previewStages) {
        if (psi <= a || psi >= b) continue;
        if (row[d === lo ? 0 : row.length - 1] < p.q) a = psi;
        else b = psi;
      }
      const rateTolerance = spanPsi * (previewStages && d > 0 ? 0.00005 : 1e-11);
      for (let i = 0; i < 42 && b - a > rateTolerance; i++) {
        const mid = (a + b) / 2;
        if (C.metric(d, p, mid) < p.q) a = mid;
        else b = mid;
      }
      const psi = (a + b) / 2;
      return {psi, D: d, bracketWidth: null, residual: Math.abs(C.metric(d, p, psi) - p.q)};
    }
    const upperLeft = value(atHigh, lo), lowerRight = value(atLow, hi);
    if (Number.isFinite(upperLeft) && Number.isFinite(lowerRight) && upperLeft >= p.q && lowerRight <= p.q) {
      const start = value(atLow, lo) >= p.q ? atRate(lowRate, atLow) : atSide(lo);
      const end = value(atHigh, hi) <= p.q ? atRate(top, atHigh) : atSide(hi);
      result.push(start);
      function trace(a, b, depth) {
        const psi = (a.psi + b.psi) / 2;
        const dx = (b.D - a.D) / spanD, dy = (b.psi - a.psi) / spanPsi;
        const tolerance = previewStages ? 0.002 : 0.00025;
        if (psi > a.psi && psi < b.psi && Math.min(Math.abs(dx), dy) > tolerance) {
          const mid = atRate(psi);
          // Bound the perpendicular chord error in units of the plot dimensions.
          // This keeps the low-rate bend and the high-rate vertical asymptote
          // accurate without evaluating a full probability grid while dragging.
          const error = Math.abs(dy * (mid.D - (a.D + b.D) / 2) / spanD);
          const split = (!previewStages && depth < 3) || error > tolerance * Math.hypot(dx, dy);
          if (mid.D !== null && depth < (previewStages ? 2 : 12) && split) {
            trace(a, mid, depth + 1);
            trace(mid, b, depth + 1);
            return;
          }
        }
        result.push(b);
      }
      if (previewStages) {
        // The regular clocks are already available from the scalar grid. Split
        // the first interval near the entry, where the contour bends sharply.
        const rates = (previewStages.size ? [...previewStages.keys()] : C.range(bottom, top, 11))
          .filter(psi => psi > start.psi && psi < end.psi);
        const firstSpan = (rates[0] ?? end.psi) - start.psi;
        for (const f of [1/64, 1/8, 0.4, 0.7]) rates.push(start.psi + firstSpan * f);
        for (const psi of rates.sort((a,b) => a-b)) {
          const point = atRate(psi);
          if (point.D !== null) trace(result.at(-1), point, 0);
        }
        trace(result.at(-1), end, 0);
      } else trace(start, end, 0);
    }
    contourCache = {key, points: result, left: lo, right: hi, precise: !previewStages};
    return result;
  }
  // Full-support interval masses for plotting only. Selection integrals and
  // the random-time acquisition law remain unchanged. No visible-window normalization.
  function densityBins(p, retention, n = 512, substeps = 8) {
    const bound = C.truncationBounds(p),
      custom =
        p.popMode === "truncnormal" &&
        (bound.lower !== 0 || Number.isFinite(bound.upper))
          ? C.truncatedNormal(p)
          : null;
    const transform = custom
      ? custom.sign === 1
        ? (u) => custom.D(u)
        : (u) => custom.D(custom.lo + custom.hi - u)
      : p.popMode === "truncnormal"
        ? (z) => Math.max(0, p.mean + p.sd * z)
        : p.popMode === "lognormal"
          ? (() => {
              const sig = Math.sqrt(Math.log1p((p.sd / p.mean) ** 2)),
                mu = Math.log(p.mean) - (sig * sig) / 2;
              return (z) => Math.exp(mu + sig * z);
            })()
          : p.popLaw === "loguniform"
            ? (z) => Math.exp(z)
            : (z) => z;
    const lo = custom
      ? custom.lo
      : p.popMode === "truncnormal"
        ? Math.max(-9, -p.mean / p.sd)
        : p.popMode === "lognormal"
          ? -9
          : p.popLaw === "loguniform"
            ? Math.log(p.dmin)
            : p.dmin;
    const hi = custom
      ? custom.hi
      : ["truncnormal", "lognormal"].includes(p.popMode)
        ? 9
        : p.popLaw === "loguniform"
          ? Math.log(p.dmax)
          : p.dmax;
    const cdf = (x) =>
      custom
        ? custom.cdf(x)
        : p.popMode === "truncnormal"
          ? (C.normCDF((x - p.mean) / p.sd) - C.normCDF(-p.mean / p.sd)) /
            C.normCDF(p.mean / p.sd)
          : p.popMode === "lognormal"
            ? C.normCDF(
                (Math.log(x) -
                  Math.log(p.mean) +
                  Math.log1p((p.sd / p.mean) ** 2) / 2) /
                  Math.sqrt(Math.log1p((p.sd / p.mean) ** 2)),
              )
            : p.popLaw === "loguniform"
              ? Math.log(x / p.dmin) / Math.log(p.dmax / p.dmin)
              : (x - p.dmin) / (p.dmax - p.dmin);
    const edges = C.range(lo, hi, n + 1).map(transform),
      truth = [],
      observed = [],
      stage = C.prepareStages(p);
    let truthArea = 0,
      observedArea = 0;
    for (let i = 0; i < n; i++) {
      const a = edges[i],
        b = edges[i + 1],
        width = b - a;
      if (!(width > 0)) return null;
      const mass = Math.max(0, cdf(b) - cdf(a));
      let weighted = 0;
      // Exact subinterval probability masses, with selection at each subinterval midpoint.
      for (let j = 0; j < substeps; j++) {
        const za = lo + ((hi - lo) * (i + j / substeps)) / n,
          zb = lo + ((hi - lo) * (i + (j + 1) / substeps)) / n;
        const da = transform(za),
          db = transform(zb),
          dm = transform((za + zb) / 2);
        weighted += Math.max(0, cdf(db) - cdf(da)) * stage(dm).retained;
      }
      truth.push(mass / width);
      observed.push(retention > 0 ? weighted / (retention * width) : 0);
      truthArea += mass;
      observedArea += retention > 0 ? weighted / retention : 0;
    }
    return {
      edges,
      truth,
      observed,
      truthArea,
      observedArea: retention > 0 ? observedArea : null,
      method:
        `full-support interval masses; midpoint selection on ${n * substeps} probability subintervals`,
      substeps,
      n,
    };
  }
  // The operating point samples this field. Moving that point does not change
  // the field at fixed axes, including in position-weighted rate mode.
  // Six subdivisions of each former full-resolution cell keep its nodes in the final mesh.
  const fieldNodes = {preview: [15, 11], refining: [51, 36], fine: [301, 211]};
  const fieldCache = {};
  function fieldModelKey(p) {
    return [p.viewRateMin ?? Math.min(20,p.psi), p.viewRateMax ?? Math.max(1000,p.psi),
      C.geometry(p).effectiveRadius, p.dwell, C.cycleOverhead(p), p.repositionOverhead || 0,
      p.maxCycles, p.photons, p.updates, p.metric, !!p.detectionWeighted,
      p.detectionWeighted ? [p.emitterX,p.emitterY,p.detectionFwhm].join(",") : ""].join("|");
  }
  function previousFineField(p) {
    return fieldCache.fine?.model === fieldModelKey(p) ? fieldCache.fine.data : null;
  }
  function rememberField(p, pre) {
    const {gridD, gridPsi, heat, contour} = pre;
    if (gridD.length !== fieldNodes.fine[0] || gridPsi.length !== fieldNodes.fine[1]) return;
    const model = fieldModelKey(p), left = pre.displayDMin, right = pre.displayDMax;
    const contourPath = pre.contourPath ?? visibleContour(p, left, right, gridPsi[0], gridPsi.at(-1), model);
    fieldCache.fine = {key: [model,left,right].join("|"), model, q: p.q, precise: true, data: {gridD, gridPsi, heat, contour, contourPath}};
    contourCache = {key: model + "|" + p.q, points: contourPath, left, right, precise: true};
  }
  function* fieldRows(p, loD, hiD, level = "fine") {
    const minRate = p.viewRateMin ?? Math.min(20, p.psi);
    const maxRate = p.viewRateMax ?? Math.max(1000, p.psi);
    const model = fieldModelKey(p), key = [model,loD,hiD].join("|");
    const cached = fieldCache.fine?.key === key ? fieldCache.fine : fieldCache[level];
    if (cached?.key === key && cached.q === p.q) {
      if (!cached.precise && contourCache?.precise) {
        const refined = reusableContour(model + "|" + p.q, loD, hiD, false);
        if (refined) {
          cached.data = {...cached.data, contourPath: refined};
          cached.precise = contourCache.left === loD && contourCache.right === hiD;
          return cached.data;
        }
      }
      contourCache = {key: model + "|" + p.q, points: cached.data.contourPath, left: loD, right: hiD, precise: cached.precise};
      return cached.data;
    }
    const previewStages = level === "preview" ? new Map() : null;
    if (cached?.key === key) {
      // A new contour level leaves the entire color field intact.
      const contourPath = visibleContour(p, loD, hiD, minRate, maxRate, model, previewStages);
      const data = {...cached.data, contour: null, contourPath};
      if (level === "preview") return data;
      data.contour = [];
      for (const psi of data.gridPsi) {
        data.contour.push(contourAtRate(p, psi, loD, hiD, C.prepareStages(p, psi)));
        yield;
      }
      cached.q = p.q;
      cached.precise = true;
      cached.data = data;
      return data;
    }
    const [nx, ny] = fieldNodes[level];
    const gridD = C.range(loD, hiD, nx);
    const gridPsi = C.range(minRate, maxRate, ny);
    const intermediateCache = level === "fine" && fieldCache.refining?.key === key ? fieldCache.refining : null;
    const intermediate = intermediateCache?.data, sameThreshold = intermediateCache?.q === p.q;
    if (level === "fine") {
      // Use the same shared coordinates even on a cold export cache.
      const baseD = intermediate?.gridD || C.range(loD, hiD, fieldNodes.refining[0]);
      const basePsi = intermediate?.gridPsi || C.range(minRate, maxRate, fieldNodes.refining[1]);
      baseD.forEach((d, i) => { gridD[i * 6] = d; });
      basePsi.forEach((psi, j) => { gridPsi[j * 6] = psi; });
    }
    const heat = [], contour = level === "preview" ? null : [];
    const byTime = new Map(), radius = C.geometry(p).effectiveRadius;
    // Keep the cache bounded even when an imported timing budget spans many thousands of cycles.
    const survivalGrid = p.maxCycles <= 2048 ? time => {
      if (!byTime.has(time)) byTime.set(time, Float64Array.from(gridD, d => C.survival(d, time, radius)));
      return byTime.get(time);
    } : null;
    for (let j = 0; j < ny; j++) {
      const psi = gridPsi[j], stage = C.prepareStages(p, psi, survivalGrid);
      const common = intermediate && j % 6 === 0 ? intermediate.heat[j / 6] : null;
      heat.push(gridD.map((d, i) => common && i % 6 === 0 ? common[i / 6] : metricValue(stage(d, i), p.metric)));
      if (previewStages) previewStages.set(psi, {stage, row: heat[j]});
      if (contour) contour.push(common && sameThreshold
        ? intermediate.contour[j / 6] : contourAtRate(p, psi, gridD[0], gridD.at(-1), stage));
      yield;
    }
    const contourPath = visibleContour(p, loD, hiD, minRate, maxRate, model, previewStages);
    const data = {gridD, gridPsi, heat, contour, contourPath};
    const precise = contourCache.precise && contourCache.left === loD && contourCache.right === hiD;
    fieldCache[level] = {key, model, q: p.q, precise, data};
    return data;
  }
  function finishRows(rows) {
    let step;
    do { step = rows.next(); } while (!step.done);
    return step.value;
  }
  function preview(p, coarse = false, intermediate = false) {
    if (!C.validInputs(p)) return { invalid: true, warnings: C.validate(p) };
    const stage = C.prepareStages(p);
    const g = C.geometry(p),
      tim = C.photonTiming(p),
      bounds = C.populationBounds(p);
    const xmax = chartMax(p),
      xmin = 0;
    const xs = C.range(xmin, xmax, coarse ? 37 : 180);
    if (p.popMode === "range") {
      // Include exact density discontinuities in the curve as the display support is sampled.
      for (const d of [p.dmin, p.dmax])
        if (d >= xmin && d <= xmax) xs.push(d, Math.max(0, d - 1e-8), d + 1e-8);
      xs.sort((a, b) => a - b);
    }
    // Add support-adapted samples; a linear grid alone can miss narrow / log tails.
    if (
      p.popMode === "lognormal" ||
      (p.popMode === "range" && p.popLaw === "loguniform")
    ) {
      const sig =
        p.popMode === "lognormal"
          ? Math.sqrt(Math.log1p((p.sd / p.mean) ** 2))
          : 0;
      const lo = sig
        ? Math.log(p.mean) - (sig * sig) / 2 - 8 * sig
        : Math.log(p.dmin);
      const hi = sig
        ? Math.min(Math.log(xmax), Math.log(p.mean) - (sig * sig) / 2 + 8 * sig)
        : Math.log(p.dmax);
      C.range(lo, hi, coarse ? 55 : 300).forEach((z) => {
        const x = Math.exp(z);
        if (Number.isFinite(x) && x > 0 && x <= xmax) xs.push(x);
      });
    } else if (p.popMode === "truncnormal") {
      const bound = C.truncationBounds(p);
      if (bound.lower !== 0 || Number.isFinite(bound.upper)) {
        C.truncatedNormal(p)
          .grid(coarse ? 48 : 240)
          .forEach((node) => xs.push(node.D));
        for (const edge of [bound.lower, bound.upper])
          if (Number.isFinite(edge)) {
            const eps = Math.max(1e-12, Math.abs(edge) * 1e-12);
            xs.push(edge, Math.max(0, edge - eps), edge + eps);
          }
      } else {
        C.range(
          Math.max(0, p.mean - 8 * p.sd),
          Math.min(xmax, p.mean + 8 * p.sd),
          coarse ? 44 : 220,
        ).forEach((x) => xs.push(x));
      }
    }
    xs.sort((a, b) => a - b);
    const trueY = xs.map((x) => C.populationPDF(x, p));
    const stats = xs.map(stage);
    const w = stats.map((x) => x.retained);
    const integral = selectionSummary(p, coarse ? 96 : 1400),
      area = integral.retained;
    const observed = xs.map((x, i) =>
      area > 0 ? (trueY[i] * w[i]) / area : 0,
    );
    const displayDMin = p.viewDMin || 0,
      displayDMax =
        p.viewDMax > displayDMin
          ? p.viewDMax
          : Math.max(displayDMin + 0.05, xmax * 1.1);
    const level = coarse ? "preview" : intermediate ? "refining" : "fine";
    const {gridD, gridPsi, heat, contour, contourPath} = finishRows(fieldRows(p, displayDMin, displayDMax, level));
    const selected = stage(p.selectedD);
    const quadratureError = coarse ? null : Math.abs(area - selectionIntegral(p, 700));
    const warnings = C.validate(p);
    const plottedArea = (ys) =>
      ys
        .slice(1)
        .reduce((a, v, i) => a + ((xs[i + 1] - xs[i]) * (v + ys[i])) / 2, 0);
    const displayNormalization = {
      truth: plottedArea(trueY),
      observed: area > 0 ? plottedArea(observed) : null,
    };
    const densityDrawing =
      Math.abs(displayNormalization.truth - 1) > 0.001 ||
      (area > 0 && Math.abs(displayNormalization.observed - 1) > 0.001)
        ? densityBins(p, area, coarse ? 64 : 512, coarse ? 2 : 8)
        : null;
    if (densityDrawing) {
      displayNormalization.truth = densityDrawing.truthArea;
      displayNormalization.observed = densityDrawing.observedArea;
    }
    if (!coarse && (
      Math.abs(displayNormalization.truth - 1) > 0.01 ||
      (area > 0 && Math.abs(displayNormalization.observed - 1) > 0.01)
    ))
      warnings.push(
        "Displayed population curves are under-resolved or omit non-negligible tails. Use the exported data and refine the D range before quantitative interpretation.",
      );
    if (quadratureError > 1e-4)
      warnings.push(
        `Population quadrature uncertainty ≈ ${quadratureError.toExponential(2)} absolute; refine before quantitative use.`,
      );
    if (
      p.selectedD < displayDMin ||
      p.selectedD > displayDMax ||
      p.psi < gridPsi[0] ||
      p.psi > gridPsi.at(-1)
    )
      warnings.push(
        "The selected operating point is outside the displayed C/D axis range. Reset axes to restore the default view.",
      );
    if (displayDMin > bounds[0] || displayDMax < bounds[1])
      warnings.push(
        "The visible diffusion window crops part of the population. Densities remain normalized over their full support; zooming does not renormalize them.",
      );
    if (area === 0)
      warnings.push(
        "Absolute retention is zero at numerical precision. The retained mobility density is unavailable.",
      );
    return {
      g,
      timing: {
        mu: tim.mu,
        completion: tim.completion,
        meanUs: tim.meanUs,
        timeout: tim.timeout,
        spentCycles: tim.spentCycles,
        spentUs: tim.spentUs,
        meanCycles: tim.meanCycles,
      },
      xs,
      trueY,
      observed,
      weights: w,
      stats: stats.map((z) => [z.initial, z.local, z.retained]),
      gridD,
      gridPsi,
      heat,
      selected,
      idealAbsolute: area,
      quadratureError,
      displayDMin,
      displayDMax,
      meanRetained: area > 0 ? integral.moment / area : null,
      effectiveRate: C.effectiveRate(p),
      expectedStages: {
        detected: integral.initial,
        localized: integral.local,
        retained: area,
      },
      displayNormalization,
      densityDrawing,
      contour,
      contourPath,
      ...(coarse || gridD.length < fieldNodes.fine[0] ? {provisional: true} : {}),
      popBounds: bounds,
      warnings,
    };
  }
  // Current geometry and selected-particle quantities are cheap enough for the
  // first frame. Population integrals and the C heatmap are computed in a worker.
  function quickPreview(p) {
    if (!C.validInputs(p)) return { invalid: true, warnings: C.validate(p) };
    const t = C.photonTiming(p),
      lo = p.viewDMin || 0;
    return {
      pending: true,
      g: C.geometry(p),
      timing: {
        mu: t.mu,
        completion: t.completion,
        meanUs: t.meanUs,
        timeout: t.timeout,
        spentCycles: t.spentCycles,
        spentUs: t.spentUs,
        meanCycles: t.meanCycles,
      },
      selected: C.stages(p.selectedD, p),
      effectiveRate: C.effectiveRate(p),
      warnings: C.validate(p),
      displayDMin: lo,
      displayDMax:
        p.viewDMax > lo ? p.viewDMax : Math.max(lo + 0.05, chartMax(p) * 1.1),
    };
  }
  let pathCache = { key: "", count: 0, walks: [] };
  function unitWalks(seed, count, steps) {
    const key = seed + ":" + steps;
    if (pathCache.key === key && pathCache.count >= count)
      return pathCache.walks;
    const n = Math.max(32, count),
      rand = rng((seed + 124097) >>> 0),
      walks = [];
    for (let j = 0; j < n; j++) {
      let x = 0,
        y = 0;
      const pts = new Float64Array((steps + 1) * 2);
      for (let i = 1; i <= steps; i++) {
        x += gaussian(rand);
        y += gaussian(rand);
        pts[2 * i] = x;
        pts[2 * i + 1] = y;
      }
      walks.push(pts);
    }
    pathCache = { key, count: n, walks };
    return walks;
  }
  function trajectories(p, count = p.trajectoryCount || 256, steps = 260) {
    const g = C.geometry(p),
      paths = [],
      tim = C.photonTiming(p),
      T = Number.isFinite(tim.meanUs) ? tim.meanUs : C.cycleTime(p),
      dt = T / steps,
      D = p.selectedD,
      sd = Math.sqrt(2 * D * dt),
      walks = unitWalks(p.seed, count, steps);
    for (let j = 0; j < count; j++) {
      let x = p.emitterX,
        y = p.emitterY,
        escaped = Math.hypot(x, y) >= g.radius;
      const points = [[x, y]],
        walk = walks[j];
      for (let i = 1; i <= steps; i++) {
        x = p.emitterX + sd * walk[2 * i];
        y = p.emitterY + sd * walk[2 * i + 1];
        if (Math.hypot(x, y) >= g.radius) escaped = true;
        if (i % 2 === 0 || i === steps) points.push([x, y]);
      }
      const endpointInside = Math.hypot(x, y) < g.radius;
      paths.push({
        points,
        escaped,
        endpointInside,
        category: !escaped
          ? "survived"
          : endpointInside
            ? "returned"
            : "escaped",
      });
    }
    return {
      paths,
      T,
      dt,
      steps,
      counts: {
        survived: paths.filter((z) => z.category === "survived").length,
        returned: paths.filter((z) => z.category === "returned").length,
        escaped: paths.filter((z) => z.category === "escaped").length,
      },
      analyticLower: C.survival(p.selectedD, T, g.effectiveRadius),
      endpointCentered: C.endpoint(p.selectedD, T, g.radius),
    };
  }
  function simulate(p, prefix = null, checkpoint = null) {
    const t0 =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    const rand = rng(prefix?.randomState ?? p.seed),
      g = C.geometry(p),
      tim = C.photonTiming(p);
    const cdf = [],
      entries = tim.entries;
    let acc = 0;
    for (const e of entries) {
      acc += e.mass;
      cdf.push(acc);
    }
    const N = Math.floor(p.particles),
      bins = 28,
      xmax = chartMax(p);
    const trueHist = prefix ? prefix.trueHist.slice() : Array(bins).fill(0),
      detHist = prefix ? prefix.detHist.slice() : Array(bins).fill(0),
      locHist = prefix ? prefix.locHist.slice() : Array(bins).fill(0),
      retHist = prefix ? prefix.retHist.slice() : Array(bins).fill(0);
    const histogramOverflow = prefix ? {...prefix.histogramOverflow}
      : {truth: 0, detected: 0, localized: 0, retained: 0};
    function countBin(hist, key, b) {
      if (b >= 0 && b < bins) hist[b]++;
      else histogramOverflow[key]++;
    }
    let detected = prefix?.detected ?? 0,
      localized = prefix?.localized ?? 0,
      retained = prefix?.retained ?? 0,
      retainedDSum = prefix?.retainedDSum ?? 0;
    // Exact marginal simulation of stochastic threshold cycles and path survival.
    // For each independent step, draw a discrete photon-completion time; the Bernoulli
    // event uses the exact continuum Brownian first-exit probability (no time stepping bias).
    function sampleQualifiedStep(D) {
      const u = rand();
      if (u >= tim.completion) return false;
      let k = 0;
      while (k < cdf.length - 1 && cdf[k] <= u) k++;
      return rand() < C.survival(D, entries[k].timeUs, g.effectiveRadius);
    }
    const hitPhoton = -Math.expm1(
      -C.countsPerCycle(C.effectiveRate(p), p.dwell),
    );
    const initialT = C.cycleTime(p);
    for (let i = prefix?.count ?? 0; i < N; i++) {
      const D = sampleD(p, rand);
      // A finite plotting window must not fold tail observations into its last
      // bin. Global stage totals keep every generated particle as before.
      const b = Math.floor((D / xmax) * bins);
      countBin(trueHist, "truth", b);
      if (
        rand() >= hitPhoton ||
        rand() >= C.survival(D, initialT, g.effectiveRadius)
      )
        continue;
      detected++;
      countBin(detHist, "detected", b);
      let accepted = true;
      for (let j = 0; j < p.updates; j++) {
        if (!sampleQualifiedStep(D)) {
          accepted = false;
          break;
        }
        if (j === 0) {
          localized++;
          countBin(locHist, "localized", b);
          if (p.updates > 1000) {
            // Exact independent-update marginal, no finite-step cap.
            accepted =
              rand() <
              C.stepProbability(D, p, g.effectiveRadius, tim) **
                (p.updates - 1);
            break;
          }
        }
      }
      if (accepted) {
        retained++;
        retainedDSum += D;
        countBin(retHist, "retained", b);
      }
    }
    if (checkpoint) Object.assign(checkpoint, {count: N, randomState: rand.state(), retainedDSum,
      detected, localized, retained, trueHist, detHist, locHist, retHist, histogramOverflow});
    const binCenters = Array.from(
      { length: bins },
      (_, i) => ((i + 0.5) * xmax) / bins,
    );
    const bounds = retHist.map((k, i) => wilson(k, trueHist[i]));
    const stageRatios = {
      detected: detected / N,
      localized: localized / N,
      retained: retained / N,
    };
    const confidence = {
      detected: wilson(detected, N),
      localized: wilson(localized, N),
      retained: wilson(retained, N),
    };
    const t1 =
      typeof performance !== "undefined" ? performance.now() : Date.now();
    return {
      N,
      detected,
      localized,
      retained,
      retainedMeanD: retained > 0 ? retainedDSum / retained : null,
      binCenters,
      trueHist,
      detHist,
      locHist,
      retHist,
      histogramOverflow,
      binBounds: bounds,
      stageRatios,
      confidence,
      xmax,
      durationMs: t1 - t0,
      seed: p.seed,
      trajectories: trajectories(p),
    };
  }
  // A provisional sample consumes the same random stream and Brownian time
  // steps as the full run. The smaller arrays contain its first particles and paths.
  function calculate(p, needsAnalysis, needsSample, coarse, prefix = null, intermediate = false) {
    const result = {};
    if (needsAnalysis) result.preview = preview(p, coarse, intermediate);
    if (needsSample) {
      const settings = coarse ? {...p, particles: Math.min(256, p.particles),
        trajectoryCount: Math.min(24, p.trajectoryCount)} : p;
      if (coarse) result.continuation = {};
      result.sample = simulate(settings, prefix, result.continuation);
      if (coarse) result.sample.provisional = true;
    }
    return result;
  }
  const api = {
    calculate,
    fieldRows,
    finishRows,
    rememberField,
    previousFineField,
    rng,
    gaussian,
    sampleD,
    wilson,
    selectionIntegral,
    chartMax,
    preview,
    densityBins,
    refinedContour,
    quickPreview,
    trajectories,
    simulate,
  };
  root.MFXEngine = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
}
installTrackingEngine();
