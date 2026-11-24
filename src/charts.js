/* Native interactive canvases consume the shared plot scene. */
(function (root) {
  "use strict";
  const S = root.MFXScene;
  const referenceCache = new WeakMap();
  const labelLayers = new WeakMap();
  function updateLabels(canvas, labels, w, h) {
    let layer = labelLayers.get(canvas);
    if (!layer) {
      layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      layer.classList.add("plot-axis-labels");
      layer.setAttribute("aria-hidden", "true");
      layer.setAttribute("focusable", "false");
      layer.setAttribute("preserveAspectRatio", "none");
      canvas.after(layer);
      labelLayers.set(canvas, layer);
    }
    const bounds = `0 0 ${w} ${h}`;
    if (layer.getAttribute("viewBox") !== bounds) {
      layer.setAttribute("viewBox", bounds);
      layer.style.width = w + "px";
      layer.style.height = h + "px";
    }
    const left = canvas.offsetLeft + "px", top = canvas.offsetTop + "px";
    if (layer.style.left !== left) layer.style.left = left;
    if (layer.style.top !== top) layer.style.top = top;
    const markup = labels.join("");
    if (layer._axisText !== markup) {
      layer.innerHTML = markup;
      layer._axisText = markup;
    }
  }
  function draw(letter, canvas, p, pre, mc) {
    if (letter === "A" || letter === "B") p = { ...p, workspaceSpatial: true };
    canvas.style.minHeight = "";
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const w = r.width,
      baseH = Math.max(280, r.height),
      h = S.layout(letter, p, pre, w, baseH).height,
      dpr = Math.min(3, root.devicePixelRatio || 1, Math.sqrt(3000000 / (w * h)));
    if (h > baseH) canvas.style.minHeight = h + "px";
    if (canvas.width !== Math.round(w * dpr))
      canvas.width = Math.round(w * dpr);
    if (canvas.height !== Math.round(h * dpr))
      canvas.height = Math.round(h * dpr);
    if (letter === "S") {
      const key = JSON.stringify([
        w,
        h,
        dpr,
        ...Object.keys(S.panelColorDefaults.S).map((k) => p["sColor" + k]),
        p.referenceMax,
        p.referenceMode,
        p.reference3D,
        p.darkMode,
        p.colorBlind,
        p.layoutStyle,
        p.legendMode,
        p.fontSize,
        p.annotationFontWeight,
        p.legendFontSize,
        p.legendFontWeight,
        p.legendRounded,
        p.legendPlacement,
        p.fontFamily,
        p.lineWidth,
        !!pre.invalid,
      ]);
      if (referenceCache.get(canvas) === key) return { cached: true };
      referenceCache.set(canvas, key);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    const labels = [];
    const result = S.render(letter, p, pre, mc, w, baseH, ctx, letter, labels);
    updateLabels(canvas, labels, w, h);
    if (letter === "A") canvas._map = result.map;
    if (letter === "C" || letter === "D") canvas._selection = result.map;
    if (letter === "A" || letter === "C") {
      canvas._chartWidth = w;
      canvas._chartHeight = h;
      canvas._refreshFieldCursor?.();
    }
    return result;
  }
  function drawAll(p, pre, mc) {
    const t = performance.now();
    for (const k of ["A", "B", "S", "C", "D"]) {
      const c = document.getElementById("plot" + k);
      if (c) draw(k, c, p, pre, mc);
    }
    return performance.now() - t;
  }
  root.MFXCharts = {
    drawAll,
    drawA: (c, p, v, m) => draw("A", c, p, v, m),
    drawB: (c, p, v, m) => draw("B", c, p, v, m),
    drawC: (c, p, v, m) => draw("C", c, p, v, m),
    drawD: (c, p, v, m) => draw("D", c, p, v, m),
    heatColor: S.heatColor,
    P: S.palette(root.MFXCore.defaults),
  };
})(globalThis);
