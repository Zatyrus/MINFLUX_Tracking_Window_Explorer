/* Shared scientific plot primitives for interactive Canvas and independent SVG export.
 * Drawing only: probabilities, populations and timing always come from core/engine. */
(function (root) {
  "use strict";
  const C = root.MFXCore,
    E = root.MFXEngine;
  const esc = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const fmt = (x) =>
    !Number.isFinite(x)
      ? "-"
      : x !== 0 && (Math.abs(x) < 0.01 || Math.abs(x) >= 1e4)
        ? x.toExponential(1)
        : Number(x.toFixed(2)).toString();
  // These named roles feed the canvases, vector exports, behavioral legends and landing art.
  let lastFamilyPaint;
  function familyPlotPaint(parameters, palette) {
    Object.assign(palette, {scout: palette.true, initial: parameters.darkMode ? "#ffffff" : "#000000"});
    if (root.MINFLUXPalette) {
      const role = root.MINFLUXPalette.roles(Boolean(parameters.darkMode));
      Object.assign(palette, {ink: role.ink, muted: role.muted, grid: role.grid,
        surface: parameters.transparentBackground ? "none" : role.surface});
      if (parameters.colorBlind) Object.assign(palette, {
        true: role.truth, observed: role.observed, survive: role.survived,
        returned: role.returned, escaped: role.escaped, detection: role.detection,
        mono: role.highlight, emitter: role.truth, scout: role.model,
        tcp: role.bound, exposure: role.secondary,
      });
    }
    const element = root.document?.documentElement;
    if (!element || typeof root.getComputedStyle !== "function") return palette;
    const dark = String(Boolean(parameters.darkMode));
    const cb = String(Boolean(parameters.colorBlind));
    if (element.dataset.familyDark !== dark || element.dataset.familyCb !== cb) return palette;
    const key = `${dark}/${cb}`;
    if (!lastFamilyPaint || lastFamilyPaint.key !== key) {
      const style = root.getComputedStyle(element);
      const colors = {};
      for (const role of ["ink", "muted", "grid", "surface"]) {
        const value = style.getPropertyValue(`--mf-plot-${role}`).trim();
        if (value) colors[role] = value;
      }
      lastFamilyPaint = {key, colors};
    }
    const result = {...palette, ...lastFamilyPaint.colors};
    if (parameters.transparentBackground) result.surface = "none";
    return result;
  }

  function familyHalo(paint) {
    const hex = paint.replace("#", "");
    const color = hex.length === 3 ? [...hex].map(ch => ch + ch).join("") : hex;
    const rgb = [0, 2, 4].map(pos => parseInt(color.slice(pos, pos + 2), 16) / 255);
    const linear = rgb.map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return (linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722) > 0.18 ? "#101925" : "#ffffff";
  }
  // An outline can cross both ends of Cividis in a single stroke. Keep its own
  // color and dash pattern and draw a thin contrasting outer edge.
  function familyOverlays(scene, parameters) {
    if (!parameters.colorBlind) return scene;
    return {
      path(points, paint, weight, dash = []) {
        scene.path(points, familyHalo(paint), weight + 2, dash);
        scene.path(points, paint, weight, dash);
      },
      circle(x, y, radius, paint, weight, fill = "none", dash = []) {
        scene.circle(x, y, radius, familyHalo(paint), weight + 2, "none", dash);
        scene.circle(x, y, radius, paint, weight, fill, dash);
      },
    };
  }

  function familyHatch(scene, box) {
    // Clip each 45-degree mark to the masked rectangle without a per-cell SVG clip path.
    const right = box.x + box.w, bottom = box.y + box.h;
    for (let start = box.x - box.h + 3; start < right; start += 6) {
      const x1 = Math.max(start, box.x), x2 = Math.min(start + box.h, right);
      if (x2 > x1) scene.path([[x1, bottom - x1 + start], [x2, bottom - x2 + start]], "#344654", 1.15);
    }
  }
  function familyMaskHeat(scene, box, nx, ny, values, hatch, fill) {
    const cw = box.w / nx, ch = box.h / ny;
    for (let j = 0; j < ny; j++) {
      let left = -1;
      for (let i = 0; i <= nx; i++) {
        if (i < nx && !Number.isFinite(values[j * nx + i])) {
          if (left < 0) left = i;
        } else if (left >= 0) {
          const band = {x:box.x + left * cw, y:box.y + j * ch, w:(i - left) * cw, h:ch};
          if (fill) scene.rect(band.x, band.y, band.w, band.h, "#b8bfc8");
          if (hatch) familyHatch(scene, band);
          left = -1;
        }
      }
    }
  }

  function palette(p) {
    return familyPlotPaint(p, {
      ink: p.darkMode ? "#edf4fa" : "#142d40",
      muted: p.darkMode ? "#b5c7d7" : "#455d70",
      surface: p.transparentBackground
        ? "none"
        : p.darkMode
          ? "#162433"
          : "#fff",
      grid: p.darkMode ? "#42566b" : "#ccd6df",
      true: p.colorBlind ? (p.darkMode ? "#56b4e9" : "#2373a3") : (p.darkMode ? "#70c0e6" : "#0072a3"),
      observed: p.colorBlind ? (p.darkMode ? "#e69f00" : "#996400") : (p.darkMode ? "#ffa47d" : "#cb4a24"),
      survive: p.colorBlind ? (p.darkMode ? "#54d6ac" : "#007657") : (p.darkMode ? "#70d4c4" : "#007d76"),
      returned: p.colorBlind ? (p.darkMode ? "#e5a5ce" : "#914e82") : (p.darkMode ? "#c0a1dc" : "#8051a6"),
      escaped: p.colorBlind ? (p.darkMode ? "#f0e442" : "#796b00") : (p.darkMode ? "#f7a76f" : "#b95617"),
      mono: p.darkMode ? "#ffd369" : "#876308",
      detection: p.darkMode ? "#f390ce" : "#a32973",
      tcp: p.darkMode ? "#d8e8f6" : "#30475c",
    });
  }
  // Panel A overrides are strictly local. Invalid imported colors fall back to
  // automatic colors rather than entering an SVG attribute.
  const opticalColorKeys = [
    "TCP",
    "Inc",
    "Exposure",
    "Safe",
    "Guard",
    "Detection",
    "Minima",
    "Emitter",
    "Frame",
  ];
  function opticalPalette(p) {
    const P = palette(p),
      defaults = {
        TCP: P.tcp,
        Inc: P.mono,
        Exposure: P.exposure || (p.darkMode ? "#a8dcff" : "#e7f5ff"),
        Safe: P.survive,
        Guard: P.observed,
        Detection: P.detection,
        Minima: P.ink,
        Emitter: P.emitter || P.observed,
        Frame: P.ink,
      };
    return Object.fromEntries(
      opticalColorKeys.map((key) => [
        key,
        /^#[0-9a-f]{6}$/i.test(p["aColor" + key] || "")
          ? p["aColor" + key]
          : defaults[key],
      ]),
    );
  }
  // Color keys use visible-panel prefixes: s = analytical C, c = acquisition D,
  // e = diffusion E. Display overrides never enter the scientific engine.
  const panelColorDefaults = {
    B: {
      Survive: "survive",
      Returned: "returned",
      Escaped: "escaped",
      Boundary: "tcp",
      Initial: "initial",
      Frame: "ink",
    },
    S: {
      Survival: "survive",
      Endpoint: "observed",
      Ball: "returned",
      Frame: "ink",
      Grid: "grid",
    },
    C: { Point: "ink", Contour: "#ffffff", Frame: "ink" },
    D: {
      Truth: "true",
      Observed: "observed",
      Scout: "scout",
      First: "returned",
      Retained: "observed",
      Interval: "observed",
      Frame: "ink",
      Grid: "grid",
    },
  };
  const panelPrefixes = { B: "bColor", S: "sColor", C: "cColor", D: "eColor" };
  function panelPalette(panel, p) {
    const base = palette(p);
    return Object.fromEntries(
      Object.entries(panelColorDefaults[panel] || {}).map(([key, value]) => {
        const chosen = p[panelPrefixes[panel] + key];
        return [
          key,
          /^#[0-9a-f]{6}$/i.test(chosen || "") ? chosen : base[value] || value,
        ];
      }),
    );
  }
  function controlColor(p, key) {
    if (key.startsWith("aColor")) return opticalPalette(p)[key.slice(6)];
    const panel = Object.keys(panelPrefixes).find((k) =>
      key.startsWith(panelPrefixes[k]),
    );
    return panelPalette(panel, p)[key.slice(6)];
  }
  function initialCrossStrokes(radius, width, color, darkMode) {
    const strokes = [{radius, width, color}];
    if (darkMode && color.toLowerCase() === "#ffffff") {
      const rim = 0.7;
      strokes.unshift({radius: radius + rim, width: width + 2 * rim, color: "#000000"});
    }
    return strokes;
  }
  function drawInitialCross(scene, x, y, radius, width, color, darkMode) {
    for (const stroke of initialCrossStrokes(radius, width, color, darkMode)) {
      scene.path([[x - stroke.radius, y], [x + stroke.radius, y]], stroke.color, stroke.width);
      scene.path([[x, y - stroke.radius], [x, y + stroke.radius]], stroke.color, stroke.width);
    }
  }
  const maps = {
    ocean: ["#122f58", "#146e9e", "#28a9aa", "#e4e4bd", "#ffd261"],
    viridis: ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"],
    ember: ["#272855", "#805080", "#ca6264", "#edac65", "#fff1b0"],
    cividis: ["#00224e", "#424d6c", "#7c7b78", "#bcae6c", "#fee838"],
  };
  const mapRGB = Object.fromEntries(
    Object.entries(maps).map(([key, colors]) => [
      key,
      colors.map((c) => [1, 3, 5].map((j) => parseInt(c.slice(j, j + 2), 16))),
    ]),
  );
  function heatRGB(v, p) {
    if (!Number.isFinite(v)) return [184, 191, 200];
    v = C.clamp(v, 0, 1);
    if (p.heatmapNorm === "sqrt") v = Math.sqrt(v);
    if (p.heatmapNorm === "log") v = Math.log1p(99 * v) / Math.log(100);
    if ((p.colorBlind || p.color === "cividis") && root.MINFLUXPalette) return root.MINFLUXPalette.heatRGB(v);
    const a = mapRGB[p.colorBlind ? "cividis" : p.color] || mapRGB[C.defaults.color],
      t = v * (a.length - 1),
      i = Math.min(a.length - 2, Math.floor(t)),
      u = t - i;
    return [0, 1, 2].map((j) =>
      Math.round(a[i][j] * (1 - u) + a[i + 1][j] * u),
    );
  }
  function heatColor(v, p) {
    return `rgb(${heatRGB(v, p).join(",")})`;
  }
  const rasterCache = new Map();
  const scaleGradients = new WeakMap();
  let colorStops;
  function scaleStops(p) {
    const scheme = [p.colorBlind ? "cividis" : p.color, p.heatmapNorm].join(":");
    if (colorStops?.scheme !== scheme) {
      const colors = Array.from({length: 129}, (_, i) => heatColor(i / 128, p));
      colorStops = {scheme, colors};
    }
    return colorStops;
  }
  let displayField, opticalPaint, colorLUT;
  // Sharp optical structure needs more points than a broad Gaussian. Sample the
  // continuous optical model at cell centers independently of the source-data grid.
  function displayOptics(p, span, key) {
    if (displayField?.key === key) return displayField;
    const feature = p.opticalMode === "weighted" ? Math.min(p.fwhm, p.detectionFwhm) : p.fwhm;
    const n = Math.max(96, Math.min(384, 32 * Math.ceil((20 * span / feature) / 32)));
    const values = new Float32Array(n * n), gauss = 4 * Math.LN2 / (p.fwhm * p.fwhm);
    const vertices = C.vertices(p);
    const centers = p.opticalMode === "single"
      ? [vertices[Math.max(0, Math.min(vertices.length - 1, Math.floor(p.exposureIndex || 0)))]] : vertices;
    const x = Float64Array.from({length: n}, (_, i) => span * ((i + 0.5) / n - 0.5));
    const xs = new Float64Array(n), weightedX = new Float64Array(n);
    // z exp(1-z) is separable in its Gaussian factors. Precompute the two
    // one-dimensional factors per exposure, avoiding exp() in the inner loop.
    for (const [qx, qy] of centers) {
      for (let i = 0; i < n; i++) {
        const z = gauss * (x[i] - qx) ** 2;
        xs[i] = Math.exp(-z);
        weightedX[i] = z * xs[i];
      }
      for (let j = 0; j < n; j++) {
        const z = gauss * (-x[j] - qy) ** 2, a = Math.exp(1 - z) / centers.length;
        for (let i = 0, offset = j * n; i < n; i++)
          values[offset + i] += a * (weightedX[i] + z * xs[i]);
      }
    }
    if (p.opticalMode === "weighted") {
      const det = 4 * Math.LN2 / (p.detectionFwhm * p.detectionFwhm);
      const weight = x.map(v => Math.exp(-det * v * v));
      for (let j = 0; j < n; j++)
        for (let i = 0, offset = j * n; i < n; i++) values[offset + i] *= weight[j] * weight[i];
    }
    displayField = {key, n, values};
    return displayField;
  }
  function packedHeatColors(p, style) {
    if (colorLUT?.style !== style) {
      const colors = new Uint8ClampedArray(2048 * 4);
      for (let i = 0; i < 2048; i++) {
        colors.set(heatRGB(i / 2047, p), 4 * i);
        colors[4 * i + 3] = 255;
      }
      colorLUT = {style, colors: new Uint32Array(colors.buffer)};
    }
    return colorLUT.colors;
  }
  function opticalRaster(p, span, key) {
    const style = [p.colorBlind ? "cividis" : p.color, p.heatmapNorm].join(":");
    const field = displayOptics(p, span, key);
    if (opticalPaint?.field === field && opticalPaint.style === style) return opticalPaint;
    const colors = packedHeatColors(p, style);
    const canvas = root.document.createElement("canvas");
    canvas.width = canvas.height = field.n;
    const g = canvas.getContext("2d"), img = g.createImageData(field.n, field.n);
    const rgba = new Uint32Array(img.data.buffer);
    for (let i = 0; i < rgba.length; i++)
      rgba[i] = colors[Math.round(C.clamp(field.values[i], 0, 1) * 2047)];
    g.putImageData(img, 0, 0);
    opticalPaint = {field, style, canvas, url: null};
    return opticalPaint;
  }
  function fontFamily(p) {
    const f = {
      dejavuSans: '"DejaVu Sans",sans-serif',
      sans: '"Liberation Sans",sans-serif',
      serif: '"Liberation Serif",serif',
      dejavuSerif: '"DejaVu Serif",serif',
      mono: '"DejaVu Sans Mono",monospace',
    };
    return f[p.fontFamily] || f.dejavuSans;
  }
  let measureContext;
  const textWidths = new Map();
  function textWidth(text, size, p, weight = 400) {
    const family = fontFamily(p),
      key = [text, size, family, weight].join("|");
    if (textWidths.has(key)) return textWidths.get(key);
    if (!measureContext && root.document)
      measureContext = root.document.createElement("canvas").getContext("2d");
    let width;
    if (measureContext) {
      measureContext.font = `${weight} ${size}px ${family}`;
      width = measureContext.measureText(String(text)).width;
    } else if (root.MFXMeasureText)
      width = root.MFXMeasureText(text, size, family, weight);
    else width = String(text).length * size * 0.69; // conservative offline fallback
    if (textWidths.size > 4000) textWidths.clear();
    textWidths.set(key, width);
    return width;
  }
  function wrapText(text, width, size, p, weight = 400) {
    const lines = [];
    let line = "";
    for (let word of String(text).split(/\s+/)) {
      if (textWidth(word, size, p, weight) > width) {
        if (line) {
          lines.push(line);
          line = "";
        }
        while (word.length > 1 && textWidth(word, size, p, weight) > width) {
          let cut = 1;
          while (
            cut < word.length - 1 &&
            textWidth(word.slice(0, cut + 1) + "-", size, p, weight) <= width
          )
            cut++;
          lines.push(word.slice(0, cut) + "-");
          word = word.slice(cut);
        }
      }
      const next = line ? line + " " + word : word;
      if (line && textWidth(next, size, p, weight) > width) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }
  function painter(ctx, p, id, labels) {
    let body = "",
      clipIndex = 0;
    const labelClips = new Map();
    const P = palette(p),
      lw = p.lineWidth || 2.2,
      fs = p.fontSize || 13,
      family = fontFamily(p);
    let bounds = null,
      activeClip = null,
      offsetX = 0,
      offsetY = 0,
      tracking = !!p.exportBounds;
    function mark(x, y, w, h) {
      if (!tracking || ![x, y, w, h].every(Number.isFinite)) return;
      let x2 = x + w,
        y2 = y + h;
      if (activeClip) {
        x = Math.max(x, activeClip.x);
        y = Math.max(y, activeClip.y);
        x2 = Math.min(x2, activeClip.x + activeClip.w);
        y2 = Math.min(y2, activeClip.y + activeClip.h);
      }
      if (x2 < x || y2 < y) return;
      x += offsetX;
      x2 += offsetX;
      y += offsetY;
      y2 += offsetY;
      if (!bounds) bounds = { x, y, x2, y2 };
      else {
        bounds.x = Math.min(bounds.x, x);
        bounds.y = Math.min(bounds.y, y);
        bounds.x2 = Math.max(bounds.x2, x2);
        bounds.y2 = Math.max(bounds.y2, y2);
      }
    }
    const api = {
      P,
      bounds: () =>
        bounds && {
          x: bounds.x,
          y: bounds.y,
          w: bounds.x2 - bounds.x,
          h: bounds.y2 - bounds.y,
        },
      tracking(value) {
        tracking = value;
      },
      lw,
      fs,
      format: p.layoutStyle,
      group(attrs, fn) {
        if (!ctx) body += `<g ${attrs}>`;
        const result = fn();
        if (!ctx) body += "</g>";
        return result;
      },
      translate(dx, dy, fn) {
        offsetX += dx;
        offsetY += dy;
        if (ctx) {
          ctx.save();
          ctx.translate(dx, dy);
        } else body += `<g transform="translate(${dx},${dy})">`;
        const value = fn();
        if (ctx) ctx.restore();
        else body += "</g>";
        offsetX -= dx;
        offsetY -= dy;
        return value;
      },
      rect(
        x,
        y,
        w,
        h,
        fill,
        stroke = null,
        width = 1,
        opacity = 1,
        radius = 0,
      ) {
        const pad = stroke ? width / 2 : 0;
        mark(x - pad, y - pad, w + 2 * pad, h + 2 * pad);
        if (ctx) {
          ctx.save();
          ctx.globalAlpha = opacity;
          ctx.fillStyle = fill;
          if (radius > 0) {
            const rr = Math.min(radius, w / 2, h / 2);
            ctx.beginPath();
            ctx.moveTo(x + rr, y);
            ctx.lineTo(x + w - rr, y);
            ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
            ctx.lineTo(x + w, y + h - rr);
            ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
            ctx.lineTo(x + rr, y + h);
            ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
            ctx.lineTo(x, y + rr);
            ctx.quadraticCurveTo(x, y, x + rr, y);
            ctx.closePath();
            ctx.fill();
          } else if (fill !== "none") ctx.fillRect(x, y, w, h);
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = width;
            if (radius > 0) ctx.stroke();
            else ctx.strokeRect(x, y, w, h);
          }
          ctx.restore();
        } else
          body += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}" fill="${fill}" opacity="${opacity}" ${stroke ? `stroke="${stroke}" stroke-width="${width}"` : ""}/>`;
      },
      text(
        s,
        x,
        y,
        size = fs,
        color = P.ink,
        anchor = "start",
        rotate = 0,
        weight = p.annotationFontWeight || 400,
        halo = false,
      ) {
        if (tracking) {
          const w = textWidth(s, size, p, weight),
            dx = anchor === "middle" ? -w / 2 : anchor === "end" ? -w : 0;
          const angle = (rotate * Math.PI) / 180,
            points = [
              [dx, -size],
              [dx + w, -size],
              [dx, size * 0.3],
              [dx + w, size * 0.3],
            ].map(([a, b]) => [
              x + a * Math.cos(angle) - b * Math.sin(angle),
              y + a * Math.sin(angle) + b * Math.cos(angle),
            ]);
          const xs = points.map((q) => q[0]),
            ys = points.map((q) => q[1]);
          mark(
            Math.min(...xs) - 2,
            Math.min(...ys) - 2,
            Math.max(...xs) - Math.min(...xs) + 4,
            Math.max(...ys) - Math.min(...ys) + 4,
          );
        }
        if (ctx) {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate((rotate * Math.PI) / 180);
          ctx.font = `${weight} ${size}px ${family}`;
          ctx.fillStyle = color;
          ctx.textAlign =
            anchor === "middle"
              ? "center"
              : anchor === "end"
                ? "right"
                : "left";
          if (halo) {
            ctx.lineWidth = 3;
            ctx.strokeStyle = P.surface;
            ctx.strokeText(String(s), 0, 0);
          }
          ctx.fillText(String(s), 0, 0);
          ctx.restore();
        } else
          body += `<text x="${x}" y="${y}" font-family="${esc(family)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}" ${halo ? `stroke="${P.surface}" stroke-width="3" paint-order="stroke fill"` : ""} ${rotate ? `transform="rotate(${rotate} ${x} ${y})"` : ""}>${esc(s)}</text>`;
      },
      path(
        pts,
        color = P.ink,
        width = lw,
        dash = [],
        opacity = 1,
        fill = "none",
      ) {
        if (!pts.length) return;
        if (tracking) {
          const xs = pts.map((q) => q[0]),
            ys = pts.map((q) => q[1]);
          mark(
            Math.min(...xs) - width / 2,
            Math.min(...ys) - width / 2,
            Math.max(...xs) - Math.min(...xs) + width,
            Math.max(...ys) - Math.min(...ys) + width,
          );
        }
        if (ctx) {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.setLineDash(dash);
          ctx.globalAlpha = opacity;
          ctx.beginPath();
          pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
          if (fill !== "none") {
            ctx.fillStyle = fill;
            ctx.fill();
          }
          ctx.stroke();
          ctx.restore();
        } else
          body += `<polyline points="${pts.map((z) => z.map((v) => v.toFixed(3)).join(",")).join(" ")}" stroke="${color}" stroke-width="${width}" fill="${fill}" opacity="${opacity}" ${dash.length ? `stroke-dasharray="${dash.join(" ")}"` : ""}/>`;
      },
      circle(x, y, r, color = P.ink, width = lw, fill = "none", dash = []) {
        if (!(r >= 0)) return;
        mark(
          x - r - width / 2,
          y - r - width / 2,
          2 * r + width,
          2 * r + width,
        );
        if (ctx) {
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.setLineDash(dash);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, 2 * Math.PI);
          if (fill !== "none") {
            ctx.fillStyle = fill;
            ctx.fill();
          }
          ctx.stroke();
          ctx.restore();
        } else
          body += `<circle cx="${x}" cy="${y}" r="${r}" stroke="${color}" stroke-width="${width}" fill="${fill}" ${dash.length ? `stroke-dasharray="${dash.join(" ")}"` : ""}/>`;
      },
      clip(b, fn) {
        const previous = activeClip;
        activeClip = previous
          ? {
              x: Math.max(previous.x, b.x),
              y: Math.max(previous.y, b.y),
              w:
                Math.min(previous.x + previous.w, b.x + b.w) -
                Math.max(previous.x, b.x),
              h:
                Math.min(previous.y + previous.h, b.y + b.h) -
                Math.max(previous.y, b.y),
            }
          : b;
        if (ctx) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(b.x, b.y, b.w, b.h);
          ctx.clip();
          fn();
          ctx.restore();
        } else {
          const cid = id + "-" + clipIndex++;
          body += `<defs><clipPath id="${cid}"><rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}"/></clipPath></defs><g clip-path="url(#${cid})">`;
          fn();
          body += "</g>";
        }
        activeClip = previous;
      },

      axisLabel(s, x, y, size = fs, color = P.ink, anchor = "start", rotate = 0,
                weight = p.annotationFontWeight || 400, halo = false) {
        if (!labels) return api.text(s, x, y, size, color, anchor, rotate, weight, halo);
        if (!s) return;
        const X = x + offsetX, Y = y + offsetY;
        const turn = rotate ? ` transform="rotate(${rotate} ${X} ${Y})"` : "";
        const outline = halo ? ` stroke="${P.surface}" stroke-width="3" paint-order="stroke fill"` : "";
        let clip = "";
        if (activeClip) {
          const bounds = [activeClip.x + offsetX, activeClip.y + offsetY, activeClip.w, activeClip.h];
          const key = bounds.join(" ");
          if (!labelClips.has(key)) {
            const name = `axis-${id}-${labelClips.size}`;
            labelClips.set(key, name);
            labels.push(`<defs><clipPath id="${name}"><rect x="${bounds[0]}" y="${bounds[1]}" width="${bounds[2]}" height="${bounds[3]}"/></clipPath></defs>`);
          }
          clip = ` clip-path="url(#${labelClips.get(key)})"`;
        }
        labels.push(`<text${clip} x="${X}" y="${Y}" font-family="${esc(family)}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}"${turn}${outline}>${esc(s)}</text>`);
      },
      colorbar(x, y, w, h) {
        mark(x, y, w, h);
        const stops = scaleStops(p);
        if (ctx) {
          let cached = scaleGradients.get(ctx);
          if (!cached || cached.stops !== stops || cached.y !== y || cached.h !== h ||
              cached.screenHeight !== ctx.canvas.height || cached.offsetY !== offsetY) {
            const gradient = ctx.createLinearGradient(0, y + h, 0, y);
            stops.colors.forEach((color, i) => gradient.addColorStop(i / 128, color));
            cached = {y, h, stops, gradient, screenHeight: ctx.canvas.height, offsetY};
            scaleGradients.set(ctx, cached);
          }
          ctx.save();
          ctx.fillStyle = cached.gradient;
          ctx.fillRect(x, y, w, h);
          ctx.restore();
        } else {
          const name = id + "-intensity-scale";
          const colors = stops.colors.map((col, i) => `<stop offset="${i/128}" stop-color="${col}"/>`).join("");
          body += `<defs><linearGradient id="${name}" x2="0" y1="1" y2="0">${colors}</linearGradient></defs><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${name})"/>`;
        }
      },
      opticalImage(b, span, key) {
        if (!root.document?.createElement) {
          // A DOM-free vector renderer can still draw the independently sampled field.
          const {n, values} = displayOptics(p, span, key);
          return api.heat(b, n, n, values, key);
        }
        const paint = opticalRaster(p, span, key);
        mark(b.x, b.y, b.w, b.h);
        if (ctx) {
          ctx.save();
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(paint.canvas, b.x, b.y, b.w, b.h);
          ctx.restore();
        } else {
          if (!paint.url) paint.url = paint.canvas.toDataURL("image/png");
          body += `<image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none" href="${paint.url}"/>`;
        }
      },
      heat(b, nx, ny, values, key, smoothNodes = false) {
        mark(b.x, b.y, b.w, b.h);
        if (root.document?.createElement) {
          const style = [p.colorBlind ? "cividis" : p.color, p.heatmapNorm].join(":"),
            cacheKey = key + style;
          const slot = id + (smoothNodes ? ":preview" : ":exact");
          let cached = rasterCache.get(slot);
          if (!cached || cached.key !== cacheKey) {
            const canvas = root.document.createElement("canvas");
            canvas.width = nx;
            canvas.height = ny;
            const rc = canvas.getContext("2d"),
              im = rc.createImageData(nx, ny);
            if (smoothNodes) {
              // Probabilities and their bilinear averages lie in [0, 1].
              const colors = packedHeatColors(p, style), pixels = new Uint32Array(im.data.buffer);
              for (let i = 0; i < values.length; i++) pixels[i] = colors[(values[i] * 2047 + 0.5) | 0];
            } else {
              for (let i = 0; i < values.length; i++) {
                const rgb = heatRGB(values[i], p), offset = i * 4;
                im.data[offset] = rgb[0];
                im.data[offset + 1] = rgb[1];
                im.data[offset + 2] = rgb[2];
                im.data[offset + 3] = 255;
              }
            }
            rc.putImageData(im, 0, 0);
            cached = { key: cacheKey, canvas };
            rasterCache.set(slot, cached);
          }
          if (ctx) {
            ctx.save();
            ctx.imageSmoothingEnabled = smoothNodes;
            // A node sits at its texel center. Map the two boundary nodes to the
            // edges of the axes so the color field follows the scientific contour.
            if (smoothNodes)
              ctx.drawImage(cached.canvas, 0.5, 0.5, nx - 1, ny - 1, b.x, b.y, b.w, b.h);
            else ctx.drawImage(cached.canvas, b.x, b.y, b.w, b.h);
            ctx.restore();
          } else {
            // One lossless raster preserves every cell; annotations and the contour stay vector.
            if (!cached.url) cached.url = cached.canvas.toDataURL("image/png");
            if (smoothNodes)
              body += `<svg x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" viewBox="0.5 0.5 ${nx-1} ${ny-1}" preserveAspectRatio="none" overflow="hidden"><image width="${nx}" height="${ny}" href="${cached.url}"/></svg>`;
            else body += `<image x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" preserveAspectRatio="none" image-rendering="pixelated" href="${cached.url}"/>`;
          }
        } else {
          const columns = smoothNodes ? nx - 1 : nx, rows = smoothNodes ? ny - 1 : ny;
          for (let j = 0; j < rows; j++) {
            for (let i = 0; i < columns; i++) {
              const k = j * nx + i;
              const value = smoothNodes
                ? (values[k] + values[k + 1] + values[k + nx] + values[k + nx + 1]) * 0.25
                : values[k];
              api.rect(
                b.x + (i * b.w) / columns,
                b.y + (j * b.h) / rows,
                b.w / columns + 0.3,
                b.h / rows + 0.3,
                heatColor(value, p),
              );
            }
          }
        }
      },
      result: () => body,
    };
    return api;
  }
  function axes(S, b, xlo, xhi, ylo, yhi, xlab, ylab, grid = true) {
    const P = S.P;
    if (b.w < 330) {
      xlab = xlab
        .replace("Diffusion coefficient D", "D")
        .replace("Dimensionless time u", "u");
      ylab = ylab
        .replace("Detected photon rate", "Detected rate")
        .replace("Nominal photon rate", "Nominal rate");
    }
    S.rect(b.x, b.y, b.w, b.h, P.surface, P.frame || P.ink, 1.2);
    for (let i = 0; i <= 4; i++) {
      const x = b.x + (b.w * i) / 4,
        y = b.y + b.h * (1 - i / 4);
      if (grid) {
        S.path(
          [
            [x, b.y],
            [x, b.y + b.h],
          ],
          P.grid,
          S.format === "matplotlib" ? 0.45 : 0.7,
        );
        S.path(
          [
            [b.x, y],
            [b.x + b.w, y],
          ],
          P.grid,
          S.format === "matplotlib" ? 0.45 : 0.7,
        );
      }
      S.axisLabel(
        fmt(xlo + ((xhi - xlo) * i) / 4),
        x,
        b.y + b.h + S.fs + 6,
        S.fs,
        P.ink,
        i === 0 ? "start" : i === 4 ? "end" : "middle",
      );
      S.axisLabel(
        fmt(ylo + ((yhi - ylo) * i) / 4),
        b.x - 9,
        y + 4,
        S.fs,
        P.ink,
        "end",
      );
    }
    S.axisLabel(
      xlab,
      b.x + b.w / 2,
      b.y + b.h + S.fs * 2 + 15,
      S.fs,
      P.ink,
      "middle",
    );
    S.axisLabel(
      ylab,
      Math.max(S.fs, b.x - S.fs * 4.1),
      b.y + b.h / 2,
      S.fs,
      P.ink,
      "middle",
      -90,
    );
  }
  function curve(
    S,
    b,
    xs,
    ys,
    xlo,
    xhi,
    ylo,
    yhi,
    color,
    dash = [],
    width = S.lw,
  ) {
    S.clip(b, () => {
      let pts = [];
      for (let i = 0; i < xs.length; i++) {
        if (!Number.isFinite(ys[i])) {
          S.path(pts, color, width, dash);
          pts = [];
          continue;
        }
        pts.push([
          b.x + ((xs[i] - xlo) / (xhi - xlo)) * b.w,
          b.y + b.h - ((ys[i] - ylo) / (yhi - ylo)) * b.h,
        ]);
      }
      S.path(pts, color, width, dash);
    });
  }
  function spatial(S, b, span, cx, cy, p, grid) {
    const loX = cx - span / 2,
      loY = cy - span / 2;
    S.rect(b.x, b.y, b.w, b.h, S.P.surface, S.P.frame || S.P.ink, 1.5);
    const xp = (v) => b.x + ((v - loX) / span) * b.w,
      yp = (v) => b.y + b.h - ((v - loY) / span) * b.h;
    if (grid)
      for (let i = 0; i <= 4; i++) {
        const x = b.x + (b.w * i) / 4,
          y = b.y + (b.h * i) / 4;
        S.path(
          [
            [x, b.y],
            [x, b.y + b.h],
          ],
          p.gridColor || S.P.grid,
          p.gridWidth || 0.7,
        );
        S.path(
          [
            [b.x, y],
            [b.x + b.w, y],
          ],
          p.gridColor || S.P.grid,
          p.gridWidth || 0.7,
        );
      }
    for (let i = 0; i <= 2; i++) {
      S.axisLabel(
        fmt(loX + (span * i) / 2),
        b.x + (b.w * i) / 2,
        b.y + b.h + S.fs + 6,
        S.fs,
        S.P.ink,
        i === 0 ? "start" : i === 2 ? "end" : "middle",
      );
      S.axisLabel(
        fmt(loY + span * (1 - i / 2)),
        b.x - 8,
        b.y + (b.h * i) / 2 + 4,
        S.fs,
        S.P.ink,
        "end",
      );
    }
    S.axisLabel(
      "x (nm)",
      b.x + b.w / 2,
      b.y + b.h + S.fs * 2 + 12,
      S.fs,
      S.P.ink,
      "middle",
    );
    S.axisLabel(
      "y (nm)",
      b.x - S.fs * 3.5,
      b.y + b.h / 2,
      S.fs,
      S.P.ink,
      "middle",
      -90,
    );
    return { xp, yp };
  }
  function opticalDomain(p) {
    const span = Math.max(
      p.fwhm * 0.85,
      p.L * 1.3,
      p.showDetection ? p.detectionFwhm * 1.25 : 0,
      110,
    ) / (p.spatialScale || 1);
    const key = [
      p.L, p.fwhm, p.geometry, p.opticalMode, p.exposureIndex, p.detectionFwhm, span,
    ].join(":");
    return {span, key};
  }
  // Publication source data use fixed 64 × 64 centers regardless of screen size.
  let opticalCache = null;
  function opticalField(p) {
    const {span, key} = opticalDomain(p);
    if (opticalCache?.key === key) return opticalCache;
    const n = 64;
    const xCenters = Array.from({ length: n }, (_, i) => ((i + 0.5) / n - 0.5) * span);
    const yCenters = Array.from({ length: n }, (_, j) => (0.5 - (j + 0.5) / n) * span);
    const evaluate = C.prepareOptics(p);
    const values = yCenters.flatMap(y => xCenters.map(x => evaluate(x, y)));
    opticalCache = { key, span, xCenters, yCenters, values };
    return opticalCache;
  }
  function panelA(S, p, pre, mc, W, H) {
    p = {
      ...p,
      gridColor: p.gridColorA ?? p.gridColor,
      gridWidth: p.gridWidthA ?? p.gridWidth,
    };
    const A = opticalPalette(p), overlay = familyOverlays(S, p);
    const b = plotFrame("A", p, W, H), size = b.w;
    const { span, key } = opticalDomain(p);
    const M = spatial(S, b, span, 0, 0, p, p.gridA); // spatial draws an opaque surface; redraw heat and grid inside bounded frame.
    S.opticalImage(b, span, key);
    if (p.gridA)
      for (let i = 0; i <= 4; i++) {
        S.path(
          [
            [b.x + (i * size) / 4, b.y],
            [b.x + (i * size) / 4, b.y + size],
          ],
          p.gridColor,
          p.gridWidth,
        );
        S.path(
          [
            [b.x, b.y + (i * size) / 4],
            [b.x + size, b.y + (i * size) / 4],
          ],
          p.gridColor,
          p.gridWidth,
        );
      }
    const { xp, yp } = M,
      vs = C.vertices(p);
    S.clip(b, () => {
      const inc = C.monotoneBoundary(p).map(([x, y]) => [xp(x), yp(y)]);
      if (p.showIncFill) S.path(inc, A.Inc, 0.1, [], 0.16, A.Inc);
      if (p.showExposureCircles)
        for (const q of vs) {
          // Contrast under-stroke keeps the configurable perimeter visible on both
          // bright and dark heatmap patches; neither pass fills the circle.
          S.circle(
            xp(q[0]),
            yp(q[1]),
            (pre.g.rho / span) * size,
            "#4b6376",
            Math.max(2.6, S.lw * 0.8 + 1.2),
            "none",
            [2, 5],
          );
          S.circle(
            xp(q[0]),
            yp(q[1]),
            (pre.g.rho / span) * size,
            A.Exposure,
            Math.max(1.4, S.lw * 0.8),
            "none",
            [2, 5],
          );
        }
      if (p.showMono) {
        S.path(inc, S.P.surface, S.lw + 1.6, [2, 4]);
        S.path(inc, A.Inc, S.lw, [2, 4]);
      }
      if (p.showTCP) {
        if (p.boundary === "polygon") {
          const v = vs.filter(([x, y]) => Math.hypot(x, y) > 1e-9);
          overlay.path(
            [...v, v[0]].map(([x, y]) => [xp(x), yp(y)]),
            A.TCP,
            S.lw,
            [7, 4],
          );
        } else
          overlay.circle(
            xp(0),
            yp(0),
            (pre.g.circum / span) * size,
            A.TCP,
            S.lw,
            "none",
            [7, 4],
          );
      }
      if (p.showDisk && pre.g.radius > 0) {
        S.circle(
          xp(0),
          yp(0),
          (pre.g.radius / span) * size,
          p.darkMode ? "#182e40" : "#fff",
          S.lw + 2,
        );
        S.circle(xp(0), yp(0), (pre.g.radius / span) * size, A.Safe, S.lw);
      }
      if (
        p.showGuard &&
        pre.g.effectiveRadius > 0 &&
        pre.g.effectiveRadius < pre.g.radius - 0.1
      )
        overlay.circle(
          xp(0),
          yp(0),
          (pre.g.effectiveRadius / span) * size,
          A.Guard,
          S.lw,
          "none",
          [4, 3],
        );
      if (p.showDetection)
        overlay.circle(
          xp(0),
          yp(0),
          (p.detectionFwhm / 2 / span) * size,
          A.Detection,
          S.lw,
          "none",
          [8, 3, 2, 3],
        );
      if (p.showMinima)
        vs.forEach(([x, y], i) => {
          S.circle(xp(x), yp(y), 4, A.Minima, 1.7, S.P.surface);
          if (p.showIndices)
            (p.legendMode === "matplotlib" ? S.text : S.axisLabel)(
              "q" + i,
              xp(x) + 6,
              yp(y) - 8,
              S.fs,
              A.Minima,
              "start",
              0,
              p.annotationFontWeight || 400,
              true,
            );
        });
      if (p.showEmitter)
        {
          const x = xp(p.emitterX), y = yp(p.emitterY);
          S.path([[x, y - 5], [x + 5, y], [x, y + 5], [x - 5, y], [x, y - 5]],
                 familyHalo(A.Emitter), 1.6, [], 1, A.Emitter);
        }
    });
    S.path(
      [
        [b.x, b.y],
        [b.x + size, b.y],
        [b.x + size, b.y + size],
        [b.x, b.y + size],
        [b.x, b.y],
      ],
      A.Frame,
      1.4,
    );
    const barX = b.x + size + (p.workspaceSpatial ? 8 : 16);
    S.colorbar(barX, b.y, 13, size);
    S.axisLabel("1", barX + 18, b.y + 7, S.fs);
    S.axisLabel("0", barX + 18, b.y + size, S.fs);
    S.axisLabel(
      "relative",
      barX + 6.5,
      b.y - 10,
      S.fs - 1,
      S.P.ink,
      "middle",
    );
    return {x: b.x, y: b.y, size, span, point: p.showEmitter ? [0.5 + p.emitterX / span, 0.5 - p.emitterY / span] : null};
  }
  function pathBounds(p, t) {
    const paths = t.paths.slice(0, p.pathsShown || 24),
      vals = paths.flatMap((v) => v.points);
    const R = C.geometry(p).radius;
    let minx = -R,
      maxx = R,
      miny = -R,
      maxy = R;
    for (const [x, y] of vals) {
      minx = Math.min(minx, x);
      maxx = Math.max(maxx, x);
      miny = Math.min(miny, y);
      maxy = Math.max(maxy, y);
    }
    const span = Math.max(maxx - minx, maxy - miny, 20) * 1.18;
    return { span, cx: (minx + maxx) / 2, cy: (miny + maxy) / 2, paths };
  }
  function panelB(S, p, pre, mc, W, H) {
    const K = panelPalette("B", p);
    S.P.frame = K.Frame;
    if (K.Grid) S.P.grid = K.Grid;
    p = {
      ...p,
      gridColor: p.gridColorB ?? p.gridColor,
      gridWidth: p.gridWidthB ?? p.gridWidth,
    };
    const t = mc
      ? mc.trajectories
      : E.trajectories(
          p,
          Math.min(p.trajectoryCount || 256, Math.max(24, p.pathsShown || 24)),
        );
    const fit = pathBounds(p, t),
      b = plotFrame("B", p, W, H),
      size = b.w,
      m = spatial(S, b, fit.span, fit.cx, fit.cy, p, p.gridB);
    S.clip(b, () => {
      S.circle(
        m.xp(0),
        m.yp(0),
        (pre.g.radius / fit.span) * size,
        K.Boundary,
        S.lw,
        "none",
        [6, 4],
      );
      if (p.showTrajectories)
        for (const tr of fit.paths) {
          const col =
              tr.category === "survived"
                ? K.Survive
                : tr.category === "returned"
                  ? K.Returned
                  : K.Escaped,
            dash =
              tr.category === "returned"
                ? [7, 4]
                : tr.category === "escaped"
                  ? [2, 4]
                  : [];
          S.path(
            tr.points.map(([x, y]) => [m.xp(x), m.yp(y)]),
            col,
            p.bLineWidth ?? Math.max(1, S.lw * 0.65),
            dash,
            0.8,
          );
          const last = tr.points.at(-1);
          S.circle(m.xp(last[0]), m.yp(last[1]), 2.2, col, 1, col);
        }
      const ox = m.xp(p.emitterX),
        oy = m.yp(p.emitterY);
      drawInitialCross(S, ox, oy, 6, 2.6, K.Initial, p.darkMode);
    });
    return { ...b, ...fit, T: t.T };
  }
  function referenceProbabilities(p) {
    const u = C.range(0, p.referenceMax || 1, 241);
    return {
      u,
      disk: u.map(C.survivalU),
      endpoint: u.map(value => value === 0 ? 1 : -Math.expm1(-1 / (4 * value))),
      ball: p.reference3D || p.referenceMode === "both" ? u.map(C.survivalBallU) : null,
    };
  }
  function panelS(S, p, pre, mc, W, H) {
    const K = panelPalette("S", p);
    S.P.frame = K.Frame;
    if (K.Grid) S.P.grid = K.Grid;
    const b = plotFrame("S", p, W, H);
    const { u: xs, disk, endpoint, ball } = referenceProbabilities(p);
    const max = p.referenceMax || 1;
    axes(
      S,
      b,
      0,
      max,
      0,
      1,
      "Dimensionless time u = DT / R²",
      "Probability",
      true,
    );
    curve(S, b, xs, disk, 0, max, 0, 1, K.Survival);
    curve(S, b, xs, endpoint, 0, max, 0, 1, K.Endpoint, [8, 5]);
    if (ball) {
      curve(S, b, xs, ball, 0, max, 0, 1, K.Ball, [3, 4]);
    }
    return b;
  }
  function acquisitionContour(p, pre) {
    if (pre.contour) return pre.contour;
    // For gridded data, use the same piecewise-linear crossings in the table and the plot.
    const ds = pre.gridD;
    return pre.gridPsi.map((psi, j) => {
      const row = pre.heat[j];
      for (let i = 1; i < ds.length; i++) {
        const left = row[i - 1], right = row[i];
        if (Number.isFinite(left) && Number.isFinite(right) && left !== right &&
            (left - p.q) * (right - p.q) <= 0) {
          const D = ds[i - 1] + (ds[i] - ds[i - 1]) * (p.q - left) / (right - left);
          return { psi, D };
        }
      }
      return { psi, D: null };
    });
  }
  const heatFrames = new WeakMap();
  let heatFrameNumber = 0;
  // Interpolate the scalar probability before applying its palette. Three short
  // steps per preview cell capture nonlinear color scales without new model
  // evaluations. The canvas scales this small texture during pointer movement.
  function previewHeat(rows, nx, ny) {
    const steps = nx <= 15 ? 3 : 1, width = nx * steps + 1, height = ny * steps + 1;
    const values = new Float32Array(width * height);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
        // Extend valid boundary colors into missing texels for filtering only.
        // A separate opaque mask draws each undefined scientific cell exactly.
        const bl = a ?? c ?? b ?? d ?? 0, br = b ?? d ?? bl;
        const tl = c ?? a ?? d ?? br, tr = d ?? b ?? tl;
        const lastY = j === ny - 1 ? steps : steps - 1, lastX = i === nx - 1 ? steps : steps - 1;
        for (let y = 0; y <= lastY; y++) {
          const left = bl + (tl - bl) * y / steps, right = br + (tr - br) * y / steps;
          const offset = (height - 1 - j * steps - y) * width + i * steps;
          for (let x = 0; x <= lastX; x++) values[offset + x] = left + (right - left) * x / steps;
        }
      }
    }
    return {values, width, height};
  }
  function heatFrame(pre) {
    const nx = pre.gridD.length - 1, ny = pre.gridPsi.length - 1;
    // A marker-only preview may already carry the cached full-resolution field.
    const smooth = !!pre.provisional && nx <= 50 && ny <= 35;
    let frame = heatFrames.get(pre.heat);
    if (!frame || frame.smooth !== smooth) {
      const cells = [];
      let missing = false;
      for (let j = ny - 1; j >= 0; j--) {
        for (let i = 0; i < nx; i++) {
          const value = pre.heat[j][i];
          cells.push(value);
          if (!missing && !Number.isFinite(value)) missing = true;
        }
      }
      const raster = smooth ? previewHeat(pre.heat, nx, ny) : {values: cells, width: nx, height: ny};
      frame = {...raster, smooth, mask: missing ? cells : null, key: String(++heatFrameNumber)};
      heatFrames.set(pre.heat, frame);
    }
    return frame;
  }
  function paintAcquisitionHeat(S, p, box, pre) {
    const field = heatFrame(pre);
    S.heat(box, field.width, field.height, field.values, field.key, field.smooth);
    if (field.mask && (field.smooth || p.colorBlind))
      familyMaskHeat(S, box, pre.gridD.length - 1, pre.gridPsi.length - 1, field.mask, p.colorBlind, field.smooth);
  }
  function acquisitionHeat(S, p, box, pre) {
    const detail = pre.provisional && root.MFXEngine.previousFineField(p);
    const lo = pre.gridD[0], hi = pre.gridD.at(-1), span = hi - lo;
    if (detail && detail.heat !== pre.heat) {
      const left = detail.gridD[0], right = detail.gridD.at(-1);
      const overlap = Math.min(right, hi) - Math.max(left, lo);
      if (overlap > 0 && (right - left) / (detail.gridD.length - 1) <= span / (pre.gridD.length - 1)) {
        // Retain the completed texture at its physical coordinates while the
        // automatic viewport moves. Only newly exposed areas need a preview.
        if (left > lo || right < hi) paintAcquisitionHeat(S, p, box, pre);
        const projected = {...box, x: box.x + box.w * (left - lo) / span, w: box.w * (right - left) / span};
        S.clip(box, () => paintAcquisitionHeat(S, p, projected, detail));
        return;
      }
    }
    paintAcquisitionHeat(S, p, box, pre);
  }
  function panelC(S, p, pre, mc, W, H) {
    const K = panelPalette("C", p), overlay = familyOverlays(S, p);
    S.P.frame = K.Frame;
    if (K.Grid) S.P.grid = K.Grid;
    const b = plotFrame("C", p, W, H),
      D = pre.gridD,
      R = pre.gridPsi,
      xlo = D[0],
      xhi = D.at(-1),
      ylo = R[0],
      yhi = R.at(-1);
    axes(
      S,
      b,
      xlo,
      xhi,
      ylo,
      yhi,
      "Diffusion coefficient D (µm²/s)",
      p.detectionWeighted
        ? "Nominal photon rate ψ₀ (kHz)"
        : "Detected photon rate ψ (kHz)",
      false,
    );
    acquisitionHeat(S, p, b, pre);
    S.colorbar(b.x + b.w + 15, b.y, 13, b.h);
    S.axisLabel("1", b.x + b.w + 34, b.y + 7, S.fs);
    S.axisLabel("0", b.x + b.w + 34, b.y + b.h, S.fs);
    S.axisLabel("P", b.x + b.w + 20, b.y - 9, S.fs);
    let contourPoints = [];
    for (const row of pre.contourPath ?? acquisitionContour(p, pre)) {
      if (row.D === null) {
        overlay.path(contourPoints, K.Contour, S.lw, [6, 4]);
        contourPoints = [];
      } else {
        contourPoints.push([
          b.x + ((row.D - xlo) / (xhi - xlo)) * b.w,
          b.y + b.h * (1 - (row.psi - ylo) / (yhi - ylo)),
        ]);
      }
    }
    overlay.path(contourPoints, K.Contour, S.lw, [6, 4]);
    if (
      p.selectedD >= xlo &&
      p.selectedD <= xhi &&
      p.psi >= ylo &&
      p.psi <= yhi
    )
      overlay.circle(
        b.x + ((p.selectedD - xlo) / (xhi - xlo)) * b.w,
        b.y + b.h * (1 - (p.psi - ylo) / (yhi - ylo)),
        6,
        K.Point,
        2,
        S.P.surface,
      );
    S.path(
      [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x + b.w, b.y + b.h],
        [b.x, b.y + b.h],
        [b.x, b.y],
      ],
      K.Frame,
      1.2,
    );
    return {...b, minD: xlo, maxD: xhi, minPsi: ylo, maxPsi: yhi,
      point: [(p.selectedD - xlo) / (xhi - xlo), 1 - (p.psi - ylo) / (yhi - ylo)]};
  }
  function panelD(S, p, pre, mc, W, H) {
    const K = panelPalette("D", p);
    S.P.frame = K.Frame;
    if (K.Grid) S.P.grid = K.Grid;
    const xlo = pre.displayDMin ?? 0,
      xhi = pre.displayDMax ?? pre.xs.at(-1),
      top = plotFrame("D", p, W, H),
      bottom = top.bottom,
      ymax =
        p.densityMax > 0
          ? p.densityMax
          : Math.max(
              0.001,
              ...(pre.densityDrawing?.truth || pre.trueY),
              ...(pre.densityDrawing?.observed || pre.observed),
            ) * 1.1;
    axes(S, top, xlo, xhi, 0, ymax, "", "Density (s/µm²)", true);
    if (pre.densityDrawing) {
      const bins = pre.densityDrawing;
      const drawBins = (values, color, dash = []) =>
        S.clip(top, () => {
          const points = [];
          values.forEach((v, i) => {
            const y = top.y + top.h * (1 - v / ymax);
            points.push(
              [top.x + ((bins.edges[i] - xlo) / (xhi - xlo)) * top.w, y],
              [top.x + ((bins.edges[i + 1] - xlo) / (xhi - xlo)) * top.w, y],
            );
          });
          S.path(points, color, S.lw, dash);
        });
      drawBins(bins.truth, K.Truth);
      if (pre.idealAbsolute > 0) drawBins(bins.observed, K.Observed, [8, 4]);
    } else {
      curve(S, top, pre.xs, pre.trueY, xlo, xhi, 0, ymax, K.Truth, []);
      if (pre.idealAbsolute > 0)
        curve(
          S,
          top,
          pre.xs,
          pre.observed,
          xlo,
          xhi,
          0,
          ymax,
          K.Observed,
          [8, 4],
        );
    }
    // Reserve the top gutter for this state so it cannot obscure a density or an inset legend.
    if (pre.idealAbsolute === 0)
      S.axisLabel("Zero retention", top.x + top.w / 2, top.y - 9, S.fs, K.Observed, "middle");
    axes(
      S,
      bottom,
      xlo,
      xhi,
      0,
      1,
      "Diffusion coefficient D (µm²/s)",
      "Selection P",
      true,
    );
    curve(
      S,
      bottom,
      pre.xs,
      pre.stats.map((z) => z[0]),
      xlo,
      xhi,
      0,
      1,
      K.Scout,
      [7, 4],
    );
    curve(
      S,
      bottom,
      pre.xs,
      pre.stats.map((z) => z[1]),
      xlo,
      xhi,
      0,
      1,
      K.First,
      [2, 4],
    );
    curve(S, bottom, pre.xs, pre.weights, xlo, xhi, 0, 1, K.Retained);
    if (mc && p.showStatistics !== false)
      S.clip(bottom, () => {
        for (let i = 0; i < mc.binCenters.length; i++) {
          if (mc.trueHist[i] < 10) continue;
          const x =
            bottom.x + ((mc.binCenters[i] - xlo) / (xhi - xlo)) * bottom.w;
          S.path(
            [
              [x, bottom.y + bottom.h * (1 - mc.binBounds[i][0])],
              [x, bottom.y + bottom.h * (1 - mc.binBounds[i][1])],
            ],
            K.Interval,
            1.3,
          );
        }
      });
    return { ...top, min: xlo, max: xhi };
  }
  // Every renderer and legend planner consumes the same frame geometry.
  function plotFrame(letter, p, W, H) {
    const fs = p.fontSize || 13,
      weight = p.annotationFontWeight || 400;
    if (letter === "A" || letter === "B") {
      // The live spatial canvases have tighter gutters than publication artwork.
      const live = p.workspaceSpatial === true;
      const left = live ? Math.max(70, fs * 4.65) : Math.max(78, fs * 5.3),
        top = Math.max(24, fs * 1.35 + 12),
        bottom = fs * 2 + 24,
        right =
          letter === "A"
            ? Math.max(
                (live ? 26 : 34) + textWidth("1", fs, p, weight),
                (live ? 14.5 : 22.5) + textWidth("relative", fs - 1, p, weight) / 2,
              ) + (live ? 7 : 12)
            : (live ? 25 : 20),
        size = Math.max(30, Math.min(W - left - right, H - top - bottom));
      return {
        x: left + Math.max(0, W - left - right - size) / 2,
        y: top,
        w: size,
        h: size,
      };
    }
    if (letter === "S")
      return {
        x: Math.max(80, fs * 4.8),
        y: 28,
        w: W - Math.max(80, fs * 4.8) - 30,
        h: Math.max(50, H - (W > 900 ? 125 : 155)),
      };
    const left = Math.max(85, fs * 5);
    if (letter === "C")
      return {
        x: left,
        y: Math.max(28, fs + 12),
        w: W - left - Math.max(65, 34 + textWidth("1", fs, p, weight) + 12),
        h: Math.max(50, H - Math.max(100, fs * 3 + 45)),
      };
    const gap = Math.max(46, fs * 3.3),
      available = Math.max(100, H - 130 - gap),
      y = Math.max(34, fs + 17);
    return {
      x: left,
      y,
      w: W - left - 27,
      h: available * 0.62,
      bottom: {
        x: left,
        y: y + available * 0.62 + gap,
        w: W - left - 27,
        h: available * 0.38,
      },
    };
  }
  function layout(letter, p, pre, W, H) {
    const area = plotFrame(letter, p, W, H);
    if (p.legendMode !== "matplotlib" || pre.invalid || !root.MFXLegends)
      return { height: H, band: 0 };
    const rows = root.MFXLegends.entries(letter, p, pre),
      legend = root.MFXLegends.layout(
        rows,
        p,
        area.w - 2 * root.MFXLegends.margin(p),
      );
    // Preserve the chosen font size. If an inset cannot fit vertically, reserve
    // a separate band above the axes rather than clip or obscure the lower plot.
    const band =
      legend.height + 2 * root.MFXLegends.margin(p) > area.h
        ? Math.ceil(legend.height + 2 * root.MFXLegends.margin(p))
        : 0;
    return { height: H + band, band, area };
  }
  const panels = { A: panelA, B: panelB, S: panelS, C: panelC, D: panelD };
  function render(letter, p, pre, mc, W, H, ctx = null, id = letter, labels = null) {
    const S = painter(ctx, p, id, labels),
      plan = layout(letter, p, pre, W, H);
    S.tracking(false);
    // Compact export provides the figure background once; it must not inflate content bounds.
    if (!p.exportBounds) S.rect(0, 0, W, plan.height, S.P.surface);
    S.tracking(!!p.exportBounds);
    if (pre.invalid) {
      S.text("Invalid inputs - correct controls to compute", 25, 45);
      return { svg: S.result() };
    }
    if (pre.pending && !pre.heat && (letter === "C" || letter === "D")) {
      S.text("Preparing the probability curves…", 25, 50, S.fs, S.P.muted);
      return { svg: S.result() };
    }
    const map = S.translate(0, plan.band, () =>
      panels[letter](S, p, pre, mc, W, H),
    );
    if (p.legendMode === "matplotlib")
      root.MFXLegends?.draw(
        S,
        letter,
        p,
        pre,
        plan.band ? { ...plan.area, y: 0, h: plan.band, size: undefined } : map,
        W,
        plan.height,
      );
    if (plan.band) {
      map.y += plan.band;
      if (map.bottom) map.bottom.y += plan.band;
    }
    return {
      svg: S.result(),
      map,
      bounds: S.bounds(),
      height: plan.height,
      legendBand: plan.band,
    };
  }
  root.MFXScene = {
    opticalField,
    referenceProbabilities,
    acquisitionContour,
    layout,
    plotFrame,
    fontFamily,
    textWidth,
    clearTextMetrics: () => textWidths.clear(),
    wrapText,
    render,
    palette,
    maskHatch: familyHatch,
    opticalPalette,
    opticalColorKeys,
    panelPalette,
    initialCrossStrokes,
    drawInitialCross,
    controlColor,
    panelColorDefaults,
    panelPrefixes,
    heatColor,
    pathBounds,
    fmt,
    esc,
  };
})(globalThis);
