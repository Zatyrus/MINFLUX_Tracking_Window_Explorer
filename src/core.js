function installTrackingCore() {
/* MINFLUX Brownian–Poisson model 1.1, with no external dependencies.
 * Units: nm, microseconds, kHz, um^2/s. No estimated positions or optical photon rates.
 * Optical monotone disk, Brownian first exit, Poisson cycle threshold, selection probabilities.
 */
(function (root) {
  "use strict";
  const LN2 = Math.log(2),
    TAU = 2 * Math.PI;
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const range = (a, b, n) =>
    Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
  const nm2PerS = (D) => D * 1e6;
  const sec = (us) => us * 1e-6;
  const countsPerCycle = (psiKHz, dwellUs) => psiKHz * dwellUs * 1e-3;
  const peakRadius = (fwhm) => fwhm / (2 * Math.sqrt(LN2));
  function doughnut(r, fwhm) {
    const x = 4 * LN2 * (r / fwhm) ** 2;
    return x * Math.exp(1 - x); // unit-peak normalization of Balzarotti S17
  }
  function vertices(p) {
    const n =
      p.geometry === "square"
        ? 4
        : p.geometry === "triangle" || p.geometry === "triangle_center"
          ? 3
          : 6;
    const out = Array.from({ length: n }, (_, i) => [
      (p.L / 2) * Math.cos((TAU * i) / n + ((n === 6 ? -1 : 1) * Math.PI) / 2),
      (p.L / 2) * Math.sin((TAU * i) / n + ((n === 6 ? -1 : 1) * Math.PI) / 2),
    ]);
    if (["triangle_center", "hexagon_center"].includes(p.geometry))
      out.push([0, 0]);
    return out;
  }
  // Prepare immutable optical geometry once per map; algebraically identical
  // to doughnut(hypot(...)), avoiding a square root for each exposure/pixel.
  function prepareOptics(p) {
    const vs = vertices(p),
      a = (4 * LN2) / p.fwhm ** 2,
      h = (4 * LN2) / p.detectionFwhm ** 2,
      index = Math.max(
        0,
        Math.min(vs.length - 1, Math.floor(p.exposureIndex || 0)),
      ),
      mode = p.opticalMode;
    return (x, y) => {
      let total = 0;
      if (mode === "single") {
        const q = vs[index],
          z = a * ((x - q[0]) ** 2 + (y - q[1]) ** 2);
        return z * Math.exp(1 - z);
      }
      for (const q of vs) {
        const z = a * ((x - q[0]) ** 2 + (y - q[1]) ** 2);
        total += z * Math.exp(1 - z);
      }
      return (
        (total / vs.length) *
        (mode === "mean" ? 1 : Math.exp(-h * (x * x + y * y)))
      );
    };
  }
  function opticalSum(x, y, p) {
    const pts = vertices(p);
    let a = 0;
    for (const [cx, cy] of pts)
      a += doughnut(Math.hypot(x - cx, y - cy), p.fwhm);
    return a / pts.length; // equal-exposure average of unit-peak radial patterns, not count-rate calibration
  }
  // Illustrative confocal collection PSF, not an experimental pinhole calibration.
  function detectionEfficiency(x, y, p) {
    return Math.exp(
      (-4 * LN2 * (x * x + y * y)) / (p.detectionFwhm || 150) ** 2,
    );
  }
  function compositeIntensity(x, y, p) {
    return (
      opticalSum(x, y, p) * (p.useDetection ? detectionEfficiency(x, y, p) : 1)
    );
  }
  // Exact radial boundary of the all-beam overlap when the origin is inside it.
  function monotoneBoundary(p, n = 160) {
    const rho = peakRadius(p.fwhm),
      vs = vertices(p);
    if (vs.some((q) => Math.hypot(...q) >= rho)) return [];
    return Array.from({ length: n + 1 }, (_, i) => {
      const a = (TAU * i) / n,
        u = [Math.cos(a), Math.sin(a)];
      const r = Math.min(
        ...vs.map((q) => {
          const b = q[0] * u[0] + q[1] * u[1];
          return b + Math.sqrt(b * b + rho * rho - q[0] ** 2 - q[1] ** 2);
        }),
      );
      return [r * u[0], r * u[1]];
    });
  }
  function monotoneInside(x, y, p) {
    const peak = peakRadius(p.fwhm);
    return vertices(p).every(([cx, cy]) => Math.hypot(x - cx, y - cy) < peak);
  }
  function geometry(p) {
    const rho = peakRadius(p.fwhm);
    const circum = p.L / 2;
    const monoRadius = Math.max(0, rho - circum);
    const n = ["hexagon", "hexagon_center"].includes(p.geometry)
      ? 6
      : p.geometry === "square"
        ? 4
        : 3;
    const polygonRadius = circum * Math.cos(Math.PI / n);
    const radius = Math.max(
      0,
      Math.min(
        circum * p.safety,
        monoRadius,
        p.boundary === "polygon" ? polygonRadius : Infinity,
      ),
    );
    const offset = Math.hypot(p.emitterX || 0, p.emitterY || 0);
    const guard = p.guard || 0;
    const effectiveRadius = Math.max(0, radius - offset - guard);
    return {
      rho,
      circum,
      monoRadius,
      polygonRadius,
      radius,
      effectiveRadius,
      offset,
      guard,
      empty: radius <= 0,
      guardEmpty: effectiveRadius <= 0,
    };
  }
  // Precomputed J0 roots / 2/(j_n J1(j_n)); generated independently using scipy.special.
  const spectral = root.MFXSpectral || { zeros: [], coefficients: [] };
  let survivalTable = null;
  function spectralDirect(u) {
    // The finite 150-root series is not converged as u approaches zero.
    // A coordinate reflection bound gives exit <= 8 Phi(-1/(2 sqrt(u)));
    // at u <= 1e-4 this is far below double precision. Avoid the spurious
    // 0.6% survival dip produced by truncating the series at u = 1e-5.
    if (u <= 1e-4) return 1;
    if (u >= 120) return 0;
    let s = 0;
    for (let n = 0; n < spectral.zeros.length; n++) {
      let x = spectral.zeros[n];
      s += spectral.coefficients[n] * Math.exp(-x * x * u);
    }
    return clamp(s, 0, 1);
  }
  function initTable() {
    if (survivalTable) return;
    const min = -5,
      max = 2,
      n = 1201,
      values = new Float64Array(n);
    for (let i = 0; i < n; i++)
      values[i] = spectralDirect(10 ** (min + ((max - min) * i) / (n - 1)));
    survivalTable = { min, max, n, values };
  }
  function survivalU(u) {
    if (u <= 0) return 1;
    if (u <= 1e-4) return 1; // reflection bound; finite-series cutoff audited independently
    if (u >= 100) return 0;
    initTable();
    const t = clamp(
      ((Math.log10(u) - survivalTable.min) /
        (survivalTable.max - survivalTable.min)) *
        (survivalTable.n - 1),
      0,
      survivalTable.n - 1,
    );
    const i = Math.floor(t);
    if (i >= survivalTable.n - 1) return survivalTable.values[i];
    return clamp(
      survivalTable.values[i] * (1 - (t - i)) +
        survivalTable.values[i + 1] * (t - i),
      0,
      1,
    );
  }
  function survival(D, tUs, rNm) {
    if (rNm <= 0) return 0; // empty open disk, including immobile point
    if (tUs <= 0 || D <= 0) return 1;
    return survivalU((nm2PerS(D) * sec(tUs)) / (rNm * rNm));
  }
  function endpoint(D, tUs, rNm) {
    if (rNm <= 0) return 0;
    if (D <= 0 || tUs <= 0) return 1;
    return -Math.expm1(-(rNm * rNm) / (4 * nm2PerS(D) * sec(tUs)));
  }
  // Center-start absorbing 3D ball. This is geometry, not spherical doughnut optics.
  function survivalBallU(u) {
    if (u <= 0) return 1;
    if (u < 0.002) return 1; // exit correction below 1e-50
    let sum = 0;
    for (let n = 1; n <= 150; n++)
      sum += 2 * (n % 2 ? 1 : -1) * Math.exp(-n * n * Math.PI * Math.PI * u);
    return clamp(sum, 0, 1);
  }
  function survivalBall(D, tUs, rNm) {
    if (rNm <= 0) return 0;
    if (tUs <= 0 || D <= 0) return 1;
    return survivalBallU((D * tUs) / (rNm * rNm));
  }
  function sustainableD(q, tUs, rNm, dimension = 2) {
    if (!(q > 0 && q < 1) || tUs <= 0 || rNm <= 0) return NaN;
    const fn = dimension === 3 ? survivalBallU : survivalU;
    let lo = 0,
      hi = 100;
    for (let j = 0; j < 70; j++) {
      const mid = (lo + hi) / 2;
      if (fn(mid) >= q) lo = mid;
      else hi = mid;
    }
    return (lo * rNm * rNm) / tUs; // nm² / µs = µm²/s numerically
  }
  const logFactorials = [0];
  function logFactorial(n) {
    for (let i = logFactorials.length; i <= n; i++)
      logFactorials.push(logFactorials[i - 1] + Math.log(i));
    return logFactorials[n];
  }
  // Log probabilities of reaching the threshold and remaining below it.
  // Sum from the largest term of the relevant tail using relative weights.
  // logMean can represent a positive mean too small to store as a Number.
  function poissonLogTails(n, mean, logMean = Math.log(mean)) {
    if (logMean === -Infinity) return { complete: -Infinity, below: 0 };
    if (mean === Infinity) return { complete: 0, below: -Infinity };
    if (n === 1) {
      const complete = mean < Number.EPSILON ? logMean
        : mean < Math.LN2 ? Math.log(-Math.expm1(-mean))
        : Math.log1p(-Math.exp(-mean));
      return {
        complete,
        below: -mean,
      };
    }
    let relative = 1, sum = 1;
    if (mean < n) {
      for (let j = n + 1; ; j++) {
        relative *= mean / j;
        sum += relative;
        if (relative <= Number.EPSILON * sum) break;
      }
      const complete = n * logMean - mean - logFactorial(n) + Math.log(sum);
      return { complete, below: Math.log1p(-Math.exp(complete)) };
    }
    for (let j = n - 1; j > 0; j--) {
      relative *= j / mean;
      sum += relative;
      if (relative <= Number.EPSILON * sum) break;
    }
    const below = (n - 1) * logMean - mean - logFactorial(n - 1) + Math.log(sum);
    return { complete: Math.log1p(-Math.exp(below)), below };
  }
  function poissonBelow(n, lambda) {
    if (n <= 0) return 0;
    if (lambda <= 0) return 1;
    return Math.exp(poissonLogTails(n, lambda).below);
  }
  // log(exp(larger) - exp(smaller)), including coincident rounded tails.
  function logDifference(larger, smaller) {
    if (larger <= smaller) return -Infinity;
    return larger + Math.log(-Math.expm1(smaller - larger));
  }
  // Frozen-position collection weighting preserves the independence needed by the analytic model.
  // This is not a motion-dependent photon process.
  function effectiveRate(p, psi = p.psi) {
    return (
      psi *
      (p.detectionWeighted ? detectionEfficiency(p.emitterX, p.emitterY, p) : 1)
    );
  }
  // Elapsed time for the visit sequence. All durations are in µs.
  // This decomposes a specified scanner sequence; it is not an optical/feedback model.
  function componentTiming({
    dwell,
    vertices,
    repetitions = 1,
    eod,
    reposition,
    cycles = 1,
    cfr = 0,
    cfrFraction = 0,
    dm = 0,
    dmVertices = 0,
  }) {
    if (
      ![
        dwell,
        vertices,
        repetitions,
        eod,
        reposition,
        cycles,
        cfr,
        cfrFraction,
        dm,
        dmVertices,
      ].every(Number.isFinite) ||
      dwell <= 0 ||
      eod < 0 ||
      reposition < 0 ||
      dm < 0 ||
      ![0, 1].includes(cfr) ||
      cfrFraction < 0 ||
      cfrFraction > 1 ||
      ![vertices, repetitions, cycles].every(
        (v) => Number.isInteger(v) && v >= 1,
      ) ||
      !Number.isInteger(dmVertices) ||
      dmVertices < 0
    )
      throw Error("Invalid acquisition-clock inputs");
    const cycleOverheadUs =
      dwell * cfr * cfrFraction +
      repetitions * (eod * (vertices + cfr) + dm * dmVertices);
    return {
      integrationUs: cycles * dwell,
      cycleOverheadUs,
      repositionUs: reposition,
      totalUs: cycles * (dwell + cycleOverheadUs) + reposition,
    };
  }
  // Manual mode accepts measured cycle totals from custom hardware.
  function cycleOverhead(p) {
    if (p.timingMode !== "components") return p.overhead;
    return (
      p.dwell * Number(p.delta_CFR) * p.gamma_CFR +
      p.N_TCP * p.t_EOD * (vertices(p).length + Number(p.delta_CFR))
    );
  }
  function cycleTime(p, k = 1) {
    return k * (p.dwell + cycleOverhead(p)) + (p.repositionOverhead || 0);
  }
  function opticalView(x, y, p) {
    if (p.opticalMode === "single") {
      const vs = vertices(p),
        q =
          vs[
            Math.max(
              0,
              Math.min(vs.length - 1, Math.floor(p.exposureIndex || 0)),
            )
          ];
      return doughnut(Math.hypot(x - q[0], y - q[1]), p.fwhm);
    }
    return (
      opticalSum(x, y, p) *
      (p.opticalMode === "mean" ? 1 : detectionEfficiency(x, y, p))
    );
  }
  function photonTiming(p, psi = p.psi) {
    const mu = countsPerCycle(effectiveRate(p, psi), p.dwell);
    const max = Math.floor(p.maxCycles);
    const hasCompletion = psi > 0 && p.dwell > 0 && max >= 1;
    let logMu = Math.log(mu);
    // Multiplication may round a positive mean to a subnormal or zero.
    const normalMu = mu >= 2 ** -1022 && Number.isFinite(mu);
    if (!normalMu && psi > 0) {
      logMu = Math.log(psi) + Math.log(p.dwell) - Math.log(1000);
      if (p.detectionWeighted) {
        const radius = Math.hypot(p.emitterX, p.emitterY) / (p.detectionFwhm || 150);
        logMu -= 4 * LN2 * radius * radius;
      }
    }
    function tailsAfter(k) {
      if (normalMu) return poissonLogTails(p.photons, k * mu);
      const logMean = logMu + Math.log(k);
      return poissonLogTails(p.photons, Math.exp(logMean), logMean);
    }
    let incrementTails;
    function logCrossingMass(k) {
      // If two cumulative tails are almost equal, sum positive joint terms
      // instead. With j photons before the cycle, it needs at least n-j more.
      if (!incrementTails) {
        incrementTails = Array.from({ length: p.photons }, (_, j) =>
          poissonLogTails(p.photons - j, mu, logMu).complete);
      }
      const before = (k - 1) * mu, logBefore = Math.log(before);
      let largest = -Infinity, scaledSum = 0;
      for (let j = 0; j < p.photons; j++) {
        const term = j * logBefore - before - logFactorial(j) + incrementTails[j];
        if (term === -Infinity) continue;
        if (term > largest) {
          scaledSum *= Math.exp(largest - term);
          largest = term;
        }
        scaledSum += Math.exp(term - largest);
      }
      return largest + Math.log(scaledSum);
    }
    const final = tailsAfter(max);
    const completion = Math.exp(final.complete), timeout = Math.exp(final.below);
    const tinyBudget = hasCompletion && logMu + Math.log(max) < Math.log(Number.EPSILON);
    const entries = [];
    let previous = { complete: -Infinity, below: 0 };
    let totalWeight = 0, weightedCycles = 0;
    for (let k = 1; k <= max; k++) {
      const current = k === max ? final : tailsAfter(k);
      let logMass, conditionalMass;
      if (tinyBudget) {
        // Below one epsilon of expected counts in the entire budget, the
        // relative cumulative probability is (k/max)^n to machine precision.
        // Use that ratio directly even if the absolute logarithm overflows.
        const logCumulative = p.photons * Math.log(k / max);
        const interval = -Math.expm1(p.photons * Math.log1p(-1 / k));
        const logWeight = logCumulative + Math.log(interval);
        conditionalMass = Math.exp(logWeight);
        logMass = final.complete + logWeight;
      } else {
        // Difference the small upper tails early and the small lower tails late.
        const early = previous.complete === -Infinity || current.complete < -Math.LN2;
        const larger = early ? current.complete : previous.below;
        const smaller = early ? previous.complete : current.below;
        logMass = k > 1 && normalMu && Number.isFinite(larger) && larger - smaller < 0.01
          ? logCrossingMass(k) : logDifference(larger, smaller);
        conditionalMass = hasCompletion ? Math.exp(logMass - final.complete) : 0;
      }
      entries.push({ k, timeUs: cycleTime(p, k), mass: Math.exp(logMass), conditionalMass });
      totalWeight += conditionalMass;
      weightedCycles += k * conditionalMass;
      previous = current;
      // Extend beyond 1,000 cycles while this clock still has representable
      // remaining mass. The requested budget still determines the timeout.
      if (max > 1000 && (!hasCompletion || Math.exp(current.below) === 0)) break;
    }
    if (totalWeight > 0)
      for (const entry of entries) entry.conditionalMass /= totalWeight;
    const meanCycles = totalWeight > 0 ? weightedCycles / totalWeight : NaN;
    const meanUs = cycleTime(p, meanCycles);
    const spentCycles = (totalWeight > 0 ? completion * meanCycles : 0) + timeout * max;
    return {
      mu,
      entries,
      completion,
      hasCompletion,
      logCompletion: final.complete,
      meanUs,
      timeout,
      spentCycles,
      spentUs: cycleTime(p, spentCycles),
      meanCycles,
    };
  }
  function residenceGivenCompletion(D, r, entries, hasCompletion, grid = null, column = 0) {
    if (!hasCompletion) return null;
    if (r <= 0) return 0;
    if (D <= 0) return 1;
    let probability = 0;
    if (grid) {
      for (let i = 0; i < entries.length; i++) probability += entries[i].conditionalMass * grid[i][column];
    } else {
      for (const e of entries)
        if (e.conditionalMass > 0) probability += e.conditionalMass * survival(D, e.timeUs, r);
    }
    return clamp(probability, 0, 1);
  }
  function jointResidence(timing, conditional) {
    if (!conditional) return 0;
    return Math.exp(timing.logCompletion + Math.log(conditional));
  }
  function stepProbability(
    D,
    p,
    r = geometry(p).effectiveRadius,
    timing = photonTiming(p),
  ) {
    // An interval record can supply an absolute rather than a logarithmic mass.
    if (timing.logCompletion === undefined) {
      let probability = 0;
      for (const e of timing.entries) probability += e.mass * survival(D, e.timeUs, r);
      return clamp(probability, 0, 1);
    }
    const conditional = residenceGivenCompletion(D, r, timing.entries, timing.hasCompletion);
    return jointResidence(timing, conditional);
  }
  function initialProbability(
    D,
    p,
    r = geometry(p).effectiveRadius,
    psi = p.psi,
  ) {
    // independent scouting stage: >=1 photon during dwell AND full path survival through dwell+overhead
    const photonHit = -Math.expm1(
      -countsPerCycle(effectiveRate(p, psi), p.dwell),
    );
    return photonHit * survival(D, cycleTime(p), r);
  }
  function stages(D, p, psi = p.psi) {
    return prepareStages(p, psi)(D);
  }
  // Prepared closure avoids recomputing identical Poisson masses for every D.
  function prepareStages(p, psi = p.psi, survivalGrid = null) {
    const r = geometry(p).effectiveRadius,
      tim = photonTiming(p, psi),
      scoutTime = cycleTime(p),
      photonHit = -Math.expm1(-countsPerCycle(effectiveRate(p, psi), p.dwell)),
      entries = tim.entries.filter((e) => e.conditionalMass > 0),
      updates = Math.floor(p.updates);
    // Residence depends on elapsed time and D; photon rate changes only the cycle weights.
    const scoutGrid = survivalGrid?.(scoutTime);
    const clocks = survivalGrid ? entries.map(e => survivalGrid(e.timeUs)) : null;
    return (D, column) => {
      const useGrid = !!clocks && Number.isInteger(column);
      const initial = photonHit * (useGrid ? scoutGrid[column] : survival(D, scoutTime, r));
      const conditionalSurvival = residenceGivenCompletion(D, r, entries, tim.hasCompletion, useGrid ? clocks : null, column);
      const step = jointResidence(tim, conditionalSurvival);
      return {
        initial,
        step,
        local: initial * step,
        retained: initial * step ** updates,
        conditionalSurvival,
        completion: tim.completion,
        meanUs: tim.meanUs,
      };
    };
  }
  function validInputs(p) {
    if (
      p.timingMode !== undefined &&
      !["manual", "components"].includes(p.timingMode)
    )
      return false;
    if (
      p.timingMode === "components" &&
      (!Number.isSafeInteger(p.N_TCP) ||
        p.N_TCP < 1 ||
        !Number.isFinite(p.gamma_CFR) ||
        p.gamma_CFR < 0 ||
        p.gamma_CFR > 1 ||
        ![true, false, 0, 1].includes(p.delta_CFR) ||
        !Number.isFinite(p.t_EOD) ||
        p.t_EOD < 0)
    )
      return false;
    if (p.popMode === "truncnormal") {
      const b = truncationBounds(p);
      if (!Number.isFinite(b.lower) || b.lower < 0 || !(b.upper > b.lower))
        return false;
      if (
        p.truncUpper !== undefined &&
        (!Number.isFinite(p.truncUpper) || p.truncUpper < 0)
      )
        return false;
    }
    const choices = {
      popMode: ["range", "truncnormal", "lognormal"],
      popLaw: ["uniform", "loguniform"],
      boundary: ["circumdisk", "polygon"],
      metric: ["retained", "local", "survival"],
    };
    for (const [k, values] of Object.entries(choices))
      if (!values.includes(p[k])) return false;
    if (
      p.repositionOverhead !== undefined &&
      (!Number.isFinite(p.repositionOverhead) || p.repositionOverhead < 0)
    )
      return false;
    if (p.viewDMax > 0 && !(p.viewDMax > p.viewDMin)) return false;
    if (
      p.viewDMin !== undefined &&
      (!Number.isFinite(p.viewDMin) || p.viewDMin < 0)
    )
      return false;
    if (
      p.viewRateMin !== undefined &&
      (!Number.isFinite(p.viewRateMin) || p.viewRateMin < 0)
    )
      return false;
    if (
      p.viewRateMax !== undefined &&
      (!Number.isFinite(p.viewRateMax) || p.viewRateMax <= p.viewRateMin)
    )
      return false;
    for (const key of ["legendFontWeight", "annotationFontWeight"])
      if (p[key] !== undefined && ![400, 700].includes(p[key])) return false;
    if (p.legendRounded !== undefined && typeof p.legendRounded !== "boolean")
      return false;
    if (
      p.legendPlacement !== undefined &&
      ![
        "auto",
        "upper-left",
        "upper-center",
        "upper-right",
        "center-left",
        "center",
        "center-right",
        "lower-left",
        "lower-center",
        "lower-right",
      ].includes(p.legendPlacement)
    )
      return false;
    const bounds = {
      fontSize: [11, 19],
      legendFontSize: [8, 20],
      bLineWidth: [0.2, 6],
      lineWidth: [1, 5],
      gridWidth: [0.2, 4],
      gridWidthA: [0.2, 4],
      gridWidthB: [0.2, 4],
      spatialScale: [0.5, 4],
      viewDMax: [0, 1e6],
      densityMax: [0, 1e9],
      referenceMax: [0.01, 100],
      trajectoryCount: [24, 2000],
      pathsShown: [1, 2000],
    };
    for (const [k, [lo, hi]] of Object.entries(bounds))
      if (
        p[k] !== undefined &&
        (!Number.isFinite(p[k]) || p[k] < lo || p[k] > hi)
      )
        return false;
    if (p.pathsShown > p.trajectoryCount) return false;
    for (const key of ["pathsShown", "trajectoryCount"])
      if (p[key] !== undefined && !Number.isInteger(p[key])) return false;
    if (
      ![
        "triangle",
        "triangle_center",
        "square",
        "hexagon",
        "hexagon_center",
      ].includes(p.geometry)
    )
      return false;
    return (
      [
        p.L,
        p.fwhm,
        p.safety,
        p.dmin,
        p.dmax,
        p.mean,
        p.sd,
        p.psi,
        p.dwell,
        p.overhead,
        p.photons,
        p.maxCycles,
        p.updates,
        p.particles,
        p.selectedD,
        p.guard,
        p.q,
        p.emitterX,
        p.emitterY,
        p.seed,
      ].every(Number.isFinite) &&
      p.L >= 5 &&
      p.L <= 300 &&
      p.fwhm >= 50 &&
      p.fwhm <= 1000 &&
      p.safety > 0 &&
      p.safety <= 1 &&
      p.dmin >= 0 &&
      p.dmax > p.dmin &&
      !(p.popMode === "range" && p.popLaw === "loguniform" && p.dmin <= 0) &&
      p.mean >= 0 &&
      p.sd > 0 &&
      !(p.popMode === "lognormal" && p.mean <= 0) &&
      p.psi >= 0 &&
      p.dwell > 0 &&
      p.overhead >= 0 &&
      p.guard >= 0 &&
      p.selectedD >= 0 &&
      p.q > 0 &&
      p.q < 1 &&
      p.photons >= 1 &&
      p.photons <= 300 &&
      p.maxCycles >= 1 &&
      Number.isSafeInteger(p.maxCycles) &&
      p.updates >= 1 &&
      Number.isSafeInteger(p.updates) &&
      p.particles >= 100 &&
      p.particles <= 50000 &&
      ["photons", "maxCycles", "updates", "particles", "seed"].every((k) =>
        Number.isInteger(p[k]),
      ) &&
      Number.isFinite(p.detectionFwhm) &&
      p.detectionFwhm > 0
    );
  }
  function metric(D, p, psi = p.psi) {
    if (D === 0) {
      if (p.metric === "survival" && psi === 0) return null;
      if (geometry(p).effectiveRadius <= 0) return 0;
      if (p.metric === "survival") return 1;
      // An immobile particle stays inside for every completion time. Only the
      // scout's first photon and the whole-budget Poisson tail remain.
      const mu = countsPerCycle(effectiveRate(p, psi), p.dwell);
      const completion = Math.exp(poissonLogTails(p.photons, p.maxCycles * mu).complete);
      return -Math.expm1(-mu) * completion ** (p.metric === "local" ? 1 : p.updates);
    }
    const s = stages(D, p, psi);
    return p.metric === "survival"
      ? s.conditionalSurvival
      : p.metric === "local"
        ? s.local
        : s.retained;
  }
  function normCDF(x) {
    // erf Abramowitz-Stegun 7.1.26: |error| <1.5e-7
    const sign = Math.sign(x),
      z = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * z);
    const erf =
      1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
        t +
        0.254829592) *
        t *
        Math.exp(-z * z);
    return 0.5 * (1 + sign * erf);
  }
  function normalPDF(z) {
    return Math.exp(-0.5 * z * z) / Math.sqrt(TAU);
  }
  const truncatedCache = new Map();
  function truncationBounds(p) {
    return {
      lower: p.truncLower ?? 0,
      upper: (p.truncUpper ?? 0) > 0 ? p.truncUpper : Infinity,
    };
  }
  // Scaled Gaussian quadrature avoids subtracting nearly equal normal CDFs.
  // A reflected tail uses u=(|z|-anchor)/scale, with an exponentially decaying
  // integrand and <3e-16 omitted relative tail mass at u=36.
  function truncatedNormal(p) {
    const { lower, upper } = truncationBounds(p),
      key = [p.mean, p.sd, lower, upper].join(":");
    if (truncatedCache.has(key)) return truncatedCache.get(key);
    const a = (lower - p.mean) / p.sd,
      b = (upper - p.mean) / p.sd;
    let sign = 1,
      anchor = 0,
      scale = 1,
      lo = a,
      hi = b;
    if (a > 0) {
      anchor = a;
      scale = 1 / (a + 1);
      lo = 0;
      hi = Math.min(36, (b - a) / scale);
    } else if (b < 0) {
      sign = -1;
      anchor = -b;
      scale = 1 / (anchor + 1);
      lo = 0;
      hi = Math.min(36, (b - a) / scale);
    } else {
      lo = Math.max(-10, a);
      hi = Math.min(10, b);
    }
    const z = (u) => sign * (anchor + scale * u),
      D = (u) => p.mean + p.sd * z(u),
      weight = (u) => Math.exp(-anchor * scale * u - 0.5 * (scale * u) ** 2),
      n = 4096,
      h = (hi - lo) / n;
    let norm = 0,
      moment = 0,
      second = 0;
    const center = Math.min(upper, Math.max(lower, p.mean));
    for (let i = 0; i <= n; i++) {
      const u = lo + i * h,
        v = weight(u) * (i === 0 || i === n ? 1 : i % 2 ? 4 : 2),
        delta = D(u) - center;
      norm += v;
      moment += v * delta;
      second += v * delta * delta;
    }
    norm *= h / 3;
    moment *= h / 3;
    second *= h / 3;
    const mean = center + moment / norm,
      sd = Math.sqrt(Math.max(0, second / norm - (moment / norm) ** 2));
    // A cumulative table is only for plotting/CDF lookup, not PDF normalization.
    const prefix = new Float64Array(n + 1);
    let previous = weight(lo);
    for (let i = 1; i <= n; i++) {
      const next = weight(lo + i * h);
      prefix[i] = prefix[i - 1] + (h * (previous + next)) / 2;
      previous = next;
    }
    const cumulative = (Dvalue) => {
      if (Dvalue <= lower) return 0;
      if (Dvalue >= upper) return 1;
      const u = ((sign * (Dvalue - p.mean)) / p.sd - anchor) / scale,
        t = Math.min(n, Math.max(0, (u - lo) / h)),
        i = Math.min(n - 1, Math.floor(t)),
        v = (prefix[i] + (prefix[i + 1] - prefix[i]) * (t - i)) / prefix[n];
      return sign === 1 ? v : 1 - v;
    };
    const result = {
      lower,
      upper,
      a,
      b,
      sign,
      anchor,
      scale,
      lo,
      hi,
      D,
      weight,
      norm,
      mean,
      sd,
      cdf: cumulative,
      pdf: (d) =>
        d < lower || d > upper
          ? 0
          : weight(((sign * (d - p.mean)) / p.sd - anchor) / scale) /
            (p.sd * scale * norm),
      grid(count = 1400) {
        count += count % 2;
        const du = (hi - lo) / count;
        return Array.from({ length: count + 1 }, (_, i) => {
          const u = lo + i * du;
          return {
            D: D(u),
            weight:
              (weight(u) * (i === 0 || i === count ? 1 : i % 2 ? 4 : 2) * du) /
              (3 * norm),
          };
        });
      },
    };
    if (truncatedCache.size > 32) truncatedCache.clear();
    truncatedCache.set(key, result);
    return result;
  }
  function populationDescription(p) {
    if (p.popMode === "range")
      return {
        family: p.popLaw === "loguniform" ? "log-uniform" : "uniform",
        lower: p.dmin,
        upper: p.dmax,
      };
    if (p.popMode === "lognormal")
      return {
        family: "lognormal",
        mean: p.mean,
        sd: p.sd,
        lower: 0,
        upper: null,
      };
    const { lower, upper } = truncationBounds(p);
    return {
      family: "truncated normal",
      parentMean: p.mean,
      parentSD: p.sd,
      lower,
      upper: Number.isFinite(upper) ? upper : null,
      upperUnbounded: !Number.isFinite(upper),
      actualMoments: actualMoments(p),
      inactiveRangeLaw: p.popLaw,
    };
  }
  function populationPDF(D, p) {
    if (D < 0 || !Number.isFinite(D)) return 0;
    if (p.popMode === "range") {
      const a = p.dmin,
        b = p.dmax;
      if (b <= a || D < a || D > b) return 0;
      return p.popLaw === "loguniform"
        ? a > 0 && D > 0
          ? 1 / (D * Math.log(b / a))
          : 0
        : 1 / (b - a);
    }
    const m = p.mean,
      sd = p.sd;
    if (!(sd > 0)) return 0;
    if (p.popMode === "lognormal") {
      if (D <= 0 || m <= 0) return 0;
      const sigma = Math.sqrt(Math.log1p((sd / m) ** 2));
      const mu = Math.log(m) - (sigma * sigma) / 2;
      return (
        Math.exp(-0.5 * ((Math.log(D) - mu) / sigma) ** 2) /
        (D * sigma * Math.sqrt(TAU))
      );
    }
    const bound = truncationBounds(p);
    if (D < bound.lower || D > bound.upper) return 0;
    if (bound.lower !== 0 || Number.isFinite(bound.upper))
      return truncatedNormal(p).pdf(D);
    return normalPDF((D - m) / sd) / (sd * normCDF(m / sd));
  }
  function actualMoments(p) {
    if (p.popMode !== "truncnormal") return { mean: p.mean, sd: p.sd };
    const bound = truncationBounds(p);
    if (bound.lower !== 0 || Number.isFinite(bound.upper)) {
      const t = truncatedNormal(p);
      return { mean: t.mean, sd: t.sd };
    }
    const a = p.mean / p.sd,
      lam = normalPDF(a) / normCDF(a);
    return {
      mean: p.mean + p.sd * lam,
      sd: p.sd * Math.sqrt(Math.max(0, 1 - a * lam - lam * lam)),
    };
  }
  function populationBounds(p) {
    if (p.popMode === "range") return [p.dmin, p.dmax];
    if (p.popMode === "lognormal") {
      const sig = Math.sqrt(Math.log1p((p.sd / p.mean) ** 2));
      const mu = Math.log(p.mean) - (sig * sig) / 2;
      return [Math.max(0, Math.exp(mu - 3.7 * sig)), Math.exp(mu + 3.7 * sig)];
    }
    const bound = truncationBounds(p);
    if (bound.lower !== 0 || Number.isFinite(bound.upper)) {
      const t = truncatedNormal(p),
        a = t.D(t.lo),
        b = t.D(t.hi);
      return [
        bound.lower,
        Number.isFinite(bound.upper) ? bound.upper : Math.max(a, b),
      ];
    }
    return [0, Math.max(0.1, p.mean + 4 * p.sd)];
  }
  function validate(p) {
    const problems = [];
    if (
      ![
        "triangle",
        "triangle_center",
        "square",
        "hexagon",
        "hexagon_center",
      ].includes(p.geometry)
    )
      problems.push(
        "Choose a supported scan pattern: 3, 3+1, 4, 6 or 6+1 positions.",
      );
    if (p.pathsShown > p.trajectoryCount)
      problems.push(
        "Displayed trajectories cannot exceed the number of generated illustration paths.",
      );
    if (p.popMode === "truncnormal") {
      const bound = truncationBounds(p);
      if (
        !(
          Number.isFinite(bound.lower) &&
          bound.lower >= 0 &&
          bound.upper > bound.lower
        )
      )
        problems.push(
          "Truncated-normal bounds require 0 ≤ lower < upper; upper = 0 means no upper bound.",
        );
    }
    if (!validInputs(p))
      problems.push(
        "Invalid inputs: finite values, ordered population support, positive timing/widths and integer count budgets are required.",
      );
    if (p.L < 5 || p.L > 300)
      problems.push("TCP diameter must be within 5–300 nm.");
    if (p.fwhm < 50 || p.fwhm > 1000)
      problems.push("FWHM parameter must be within 50–1000 nm.");
    if (!Number.isFinite(p.safety) || p.safety <= 0 || p.safety > 1)
      problems.push("Safety fraction must be in (0,1].");
    if (p.dmin < 0 || p.dmax <= p.dmin)
      problems.push("Range requires 0 ≤ D_min < D_max.");
    if (p.popLaw === "loguniform" && p.popMode === "range" && p.dmin <= 0)
      problems.push("Log-uniform distribution requires D_min > 0.");
    if (
      !Number.isFinite(p.mean) ||
      !Number.isFinite(p.sd) ||
      p.mean < 0 ||
      p.sd <= 0
    )
      problems.push("Parent mean must be nonnegative and SD must be positive.");
    if (
      ![
        p.dwell,
        p.psi,
        p.photons,
        p.maxCycles,
        p.updates,
        p.overhead,
        p.particles,
        p.selectedD,
        p.guard,
      ].every(Number.isFinite) ||
      p.dwell <= 0 ||
      p.psi < 0 ||
      p.photons < 1 ||
      p.photons > 300 ||
      p.maxCycles < 1 ||
      !Number.isSafeInteger(p.maxCycles) ||
      p.updates < 1 ||
      !Number.isSafeInteger(p.updates) ||
      p.overhead < 0 ||
      p.guard < 0 ||
      p.selectedD < 0 ||
      p.particles < 100 ||
      p.particles > 50000
    )
      problems.push(
        "Acquisition settings require a positive dwell time, photon limit and cycle/update budget, with nonnegative rate, overhead and guard.",
      );
    if (!validInputs(p)) return problems;
    if (p.L > p.fwhm / 2)
      problems.push(
        "L > ν/2: the conservative scan-spacing guideline is exceeded. The donut formula remains valid; this is not a universal fluorescence cutoff. Interpret the working-region approximation with care.",
      );
    if (p.detectionWeighted)
      problems.push(
        "Collection-weighted photon rate enabled: ψ_eff = ψ₀ h_det(r₀), frozen for every cycle/update. Moving-emitter photon coupling and true feedback remain unmodeled.",
      );
    const g = geometry(p);
    if (g.empty)
      problems.push(
        "Guaranteed centered monotonic working disk is empty; this does NOT imply zero possible fluorescence localization.",
      );
    else if (g.guardEmpty)
      problems.push(
        "Conservative emitter-offset / error guard exhausts the working disk; modeled success is zero.",
      );
    const tim = photonTiming(p);
    if (!tim.hasCompletion)
      problems.push(
        "No qualifying photons can arrive at this rate. Completion-conditioned quantities are undefined.",
      );
    else if (tim.completion === 0)
      problems.push(
        "Photon-limit completion is positive and below the floating-point range. Conditional results use the relative probabilities of the completion cycles.",
      );
    if (tim.timeout > 0.1)
      problems.push(
        `Photon budget frequently expires (${(100 * tim.timeout).toFixed(1)}% at selected rate); failures are included.`,
      );
    return problems;
  }
  const parameterDefaults = {
    timingMode: "manual",
    N_TCP: 1,
    gamma_CFR: 0,
    delta_CFR: false,
    t_EOD: 5.3,
    repositionOverhead: 0,
    detectionWeighted: false,
    opticalMode: "weighted",
    exposureIndex: 0,
    darkMode: false,
    colorBlind: false,
    layoutStyle: "native",
    fontFamily: "dejavuSans",
    fontSize: 13,
    legendFontSize: 11,
    legendFontWeight: 400,
    annotationFontWeight: 400,
    legendRounded: false,
    legendPlacement: "auto",
    bLineWidth: 1.43,
    lineWidth: 2.2,
    heatmapNorm: "linear",
    gridA: true,
    gridB: true,
    gridColor: "#bac7d2",
    gridWidth: 0.7,
    gridColorA: "#bac7d2",
    aColorTCP: "", // empty follows the automatic theme/color-blind palette
    aColorInc: "", // empty follows the automatic theme/color-blind palette
    aColorExposure: "", // empty follows the automatic theme/color-blind palette
    aColorSafe: "", // empty follows the automatic theme/color-blind palette
    aColorGuard: "", // empty follows the automatic theme/color-blind palette
    aColorDetection: "", // empty follows the automatic theme/color-blind palette
    aColorMinima: "", // empty follows the automatic theme/color-blind palette
    aColorEmitter: "", // empty follows the automatic theme/color-blind palette
    aColorFrame: "", // empty follows the automatic theme/color-blind palette

    bColorSurvive: "",
    bColorReturned: "",
    bColorEscaped: "",
    bColorBoundary: "",
    bColorInitial: "",
    bColorFrame: "",
    sColorSurvival: "",
    sColorEndpoint: "",
    sColorBall: "",
    sColorFrame: "",
    sColorGrid: "",
    cColorPoint: "",
    cColorContour: "",
    cColorFrame: "",
    eColorTruth: "",
    eColorObserved: "",
    eColorScout: "",
    eColorFirst: "",
    eColorRetained: "",
    eColorInterval: "",
    eColorFrame: "",
    eColorGrid: "",
    gridColorB: "#bac7d2",
    gridWidthA: 0.7,
    gridWidthB: 0.7,
    showIncFill: false,
    showExposureCircles: false,
    showIndices: true,
    spatialScale: 1,
    viewDMin: 0,
    viewDMax: 0,
    viewRateMin: 20,
    viewRateMax: 1000,
    densityMax: 0,
    referenceMax: 1,
    referenceMode: "disk",
    reference3D: false,
    trajectoryCount: 256,
    pathsShown: 24,
    L: 150,
    fwhm: 300,
    safety: 0.8,
    geometry: "hexagon",
    emitterX: 0,
    emitterY: 0,
    guard: 0,
    dmin: 0.2,
    dmax: 5,
    popMode: "range",
    popLaw: "uniform",
    mean: 2.5,
    truncLower: 0,
    truncUpper: 0,
    sd: 0.75,
    selectedD: 1.6,
    photons: 20,
    psi: 200,
    dwell: 100,
    overhead: 50,
    maxCycles: 12,
    updates: 5,
    q: 0.9,
    metric: "retained",
    seed: 20261016,
    particles: 5000,
    showMono: true,
    showPolygon: true,
    showDisk: true,
    showTrajectories: true,
    color: "ocean",
    boundary: "circumdisk",
    useDetection: true,
    detectionFwhm: 180,
    showDetection: true,
    showMinima: true,
    showGuard: true,
    showEmitter: true,
    showTCP: true,
  };
  // Vogler-inspired acquisition values; population shape, safety and update
  // count remain illustrative model choices. The 2.6 mean is user specified.
  const defaults = {
    ...parameterDefaults,
    color: "viridis",
    fontSize: 14,
    legendFontSize: 12,
    selectedD: 2.6,
    mean: 2.6,
    photons: 10,
    psi: 213,
    dwell: 100,
    overhead: 6 * 5.3,
    timingMode: "components",
    repositionOverhead: 20,
    legendMode: "native",
    layoutStyle: "native",
  };
  const api = {
    clamp,
    range,
    countsPerCycle,
    peakRadius,
    doughnut,
    vertices,
    opticalSum,
    prepareOptics,
    monotoneInside,
    geometry,
    spectralDirect,
    survivalU,
    survival,
    endpoint,
    poissonBelow,
    photonTiming,
    stepProbability,
    initialProbability,
    stages,
    metric,
    normCDF,
    populationPDF,
    truncationBounds,
    truncatedNormal,
    populationDescription,
    populationBounds,
    actualMoments,
    validate,
    validInputs,
    defaults,
    parameterDefaults,
    detectionEfficiency,
    compositeIntensity,
    monotoneBoundary,
    survivalBallU,
    survivalBall,
    sustainableD,
    prepareStages,
    effectiveRate,
    cycleTime,
    cycleOverhead,
    componentTiming,
    opticalView,
  };
  root.MFXCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
}
installTrackingCore();
