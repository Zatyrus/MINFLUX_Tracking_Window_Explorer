function installTrackingWorker() {
// Both passes use the same scientific kernels. A request carries its revision
// across the worker boundary so a superseded answer cannot replace the display.
self.onmessage = function (event) {
  const { id, params, kind = "simulation", analysis, sample, prefix, field } = event.data;
  try {
    const start = performance.now();
    const engine = self.MFXEngine;
    let data;
    if (kind === "field") data = {field: engine.finishRows(engine.fieldRows(params, field.lo, field.hi))};
    else if (kind === "coarse" || kind === "refining" || kind === "complete")
      data = engine.calculate(params, analysis, sample, kind === "coarse", prefix, kind === "refining");
    else data = kind === "preview" ? engine.preview(params) : engine.simulate(params);
    self.postMessage({ id, kind, data, durationMs: performance.now() - start });
  } catch (err) {
    self.postMessage({ id, kind, error: String((err && err.stack) || err) });
  }
};
}
