/* One scientific key registry for interface tables and genuine vector legends. */
(function (root) {
  "use strict";
  const S = root.MFXScene;
  function entries(panel, p, pre) {
    const P = S.palette(p),
      A = S.opticalPalette(p),
      K = S.panelPalette(panel, p),
      item = (label, color, dash = [], description = "") => ({
        label,
        color,
        dash,
        description,
      });
    if (panel === "A")
      return [
        p.showTCP &&
          item(
            "TCP boundary",
            A.TCP,
            [7, 4],
            "Selected circumcircle or polygon; not a detection cutoff.",
          ),
        (p.showMono || p.showIncFill) &&
          item(
            "Increasing-branch overlap",
            A.Inc,
            [2, 4],
            "Intersection of the excitation rising-branch disks.",
          ),
        p.showExposureCircles &&
          item(
            "Individual rising branches",
            A.Exposure,
            [2, 5],
            "Each excitation profile peaks on this circle.",
          ),
        p.showDisk &&
          item(
            "Conservative safe disk",
            A.Safe,
            [],
            "Sufficient centered working region.",
          ),
        p.showGuard &&
          pre?.g?.effectiveRadius > 0 &&
          pre.g.effectiveRadius < pre.g.radius - 0.1 &&
          item(
            "Guarded working disk",
            A.Guard,
            [4, 3],
            "Safe radius minus offset and centering guard.",
          ),
        p.showDetection &&
          item(
            "Collection half-height",
            A.Detection,
            [8, 3, 2, 3],
            "Soft confocal collection contour; never a hard boundary.",
          ),
        p.showMinima &&
          item(
            "Scouting minima",
            A.Minima,
            [],
            "Excitation zeros at the selected scan positions.",
          ),
        p.showEmitter &&
          item(
            "Initial emitter",
            A.Emitter,
            [],
            "Starting position, movable by drag or keyboard.",
          ),
      ].filter(Boolean);
    if (panel === "B")
      return [
        item(
          "No sampled exit",
          K.Survive,
          [],
          "No exit detected at sampled time steps; between-step exits may be missed.",
        ),
        item(
          "Exit and return",
          K.Returned,
          [7, 4],
          "A sampled exit occurred; the endpoint returned inside.",
        ),
        item(
          "Outside at final time",
          K.Escaped,
          [2, 4],
          "The endpoint lies outside the working disk.",
        ),
        item(
          "Working disk boundary",
          K.Boundary,
          [6, 4],
          "Geometric residence boundary used by the sampled path illustration.",
        ),
        {...item(
          "Initial position",
          K.Initial,
          [],
          "Marks the shared starting point of the sampled paths.",
        ), darkMode: !!p.darkMode},
      ].filter(
        (entry) =>
          p.showTrajectories ||
          ![
            "No sampled exit",
            "Exit and return",
            "Outside at final time",
          ].includes(entry.label),
      );
    if (panel === "S")
      return [
        item(
          "2D first-exit survival",
          K.Survival,
          [],
          "Probability of no exit before the fixed time.",
        ),
        item(
          "2D endpoint occupancy",
          K.Endpoint,
          [8, 5],
          "Includes trajectories that exited and returned.",
        ),
        ...(p.reference3D || p.referenceMode === "both"
          ? [
              item(
                "3D ball first-exit survival",
                K.Ball,
                [3, 4],
                "Conservative geometric ball reference, not physical 3D optics.",
              ),
            ]
          : []),
      ];
    if (panel === "C")
      return [
        item(
          "Selected operating point",
          K.Point,
          [],
          "Diffusion coefficient and photon rate used by the model.",
        ),
        item(
          "Probability-level contour",
          K.Contour,
          [6, 4],
          "Chosen q-level of the named metric; not a universal diffusion cutoff.",
        ),
        ...(p.colorBlind && p.metric === "survival" && pre?.heat?.some((row, j) =>
          j < pre.heat.length - 1 && row.some((value, i) => i < row.length - 1 && !Number.isFinite(value)))
          ? [item("Undefined conditional survival", "#344654", [],
                  "Hatching marks cells where survival conditional on photon acquisition is undefined.")]
          : []),
      ];
    return [
      item(
        "Ground truth density",
        K.Truth,
        [],
        "Normalized over its full support.",
      ),
      ...(pre?.pending || pre?.idealAbsolute > 0
        ? [
            item(
              "Retained mobility density",
              K.Observed,
              [8, 4],
              "Conditional density among retained particles; normalized independently.",
            ),
          ]
        : []),
      item(
        "Scouting qualification",
        K.Scout,
        [7, 4],
        "Absolute per-particle probability of the initial scout proxy.",
      ),
      item(
        "Scout and first qualified update",
        K.First,
        [2, 4],
        "Scout plus first photon-qualified update.",
      ),
      item(
        "All required updates",
        K.Retained,
        [],
        "The same full-retention function used in acquisition panel D.",
      ),
      ...(p.showStatistics !== false
        ? [
            item(
              "Sample 95% intervals",
              K.Interval,
              [],
              "Binwise Wilson intervals for the sampled retention fraction; bins need at least ten generated particles.",
            ),
          ]
        : []),
    ];
  }
  function lightColor(color) {
    const hex = color.replace(/^#/, "");
    const v =
      hex.length === 3
        ? hex
            .split("")
            .map((x) => x + x)
            .join("")
        : hex;
    return (
      /^[0-9a-f]{6}$/i.test(v) &&
      0.2126 * parseInt(v.slice(0, 2), 16) +
        0.7152 * parseInt(v.slice(2, 4), 16) +
        0.0722 * parseInt(v.slice(4, 6), 16) >
        215
    );
  }
  function keySVG(entry, x = 2, y = 7) {
    const color = entry.color,
      dash = entry.dash.join(" ");
    if (entry.label === "Undefined conditional survival")
      return `<rect x="${x}" y="${y-5}" width="26" height="10" fill="#b8bfc8"/><path transform="translate(${x} ${y-5})" d="M0 6l6-6 M2 10l10-10 M8 10l10-10 M14 10l10-10 M20 10l6-6" stroke="#344654" stroke-width="1.15" fill="none"/>`;
    if (entry.label === "Sample 95% intervals")
      return `<path d="M${x + 13} ${y - 5}v10" stroke="${color}" stroke-width="2"/>`;
    if (entry.label === "Initial position")
      return S.initialCrossStrokes(5, 2, color, entry.darkMode).map(stroke =>
        `<path d="M${x+10} ${y-stroke.radius}v${2*stroke.radius} M${x+10-stroke.radius} ${y}h${2*stroke.radius}" stroke="${stroke.color}" stroke-width="${stroke.width}"/>`
      ).join("");
    if (entry.label === "Selected operating point")
      return `<circle cx="${x + 13}" cy="${y}" r="4" fill="none" stroke="${color}" stroke-width="2"/>`;
    if (entry.label === "Initial emitter")
      return `<path d="M${x+13} ${y-5}l5 5-5 5-5-5z" fill="${color}" stroke="${lightColor(color) ? "#263940" : "#f7fbfc"}" stroke-width="1.2"/>`;
    if (entry.label === "Scouting minima")
      return `<circle cx="${x+13}" cy="${y}" r="4" fill="none" stroke="${color}" stroke-width="1.7"/>`;
    return (
      (lightColor(color)
        ? `<path d="M${x} ${y}h26" stroke="#596d78" stroke-width="4" stroke-dasharray="${dash}"/>`
        : "") +
      `<path d="M${x} ${y}h26" stroke="${color}" stroke-width="2.3" stroke-dasharray="${dash}"/>`
    );
  }
  const documentLegends = new WeakMap();
  const legendSignatures = new WeakMap();
  function update(doc, p, pre) {
    const mode = p.legendMode || "native";
    if (doc.body.dataset.legend !== mode) doc.body.dataset.legend = mode;
    let boxes = documentLegends.get(doc);
    if (!boxes) {
      boxes = [...doc.querySelectorAll("[data-legend-panel]")];
      documentLegends.set(doc, boxes);
    }
    boxes.forEach((box) => {
      box.style.setProperty("--legend-font-size", fontSize(p) + "px");
      box.style.setProperty("--legend-font-weight", fontWeight(p));
      const key = box.dataset.legendPanel,
        rows = entries(key, p, pre);
      const hidden = mode !== "native" || !!pre?.invalid;
      if (box.hidden !== hidden) box.hidden = hidden;
      const signature = JSON.stringify(rows);
      if (legendSignatures.get(box) === signature) return;
      legendSignatures.set(box, signature);
      const columns = key === "S" || rows.length > 3 ? 2 : 1;
      const cells = (r) =>
        '<td><svg width="34" height="14" aria-hidden="true">' +
        keySVG(r) +
        '</svg></td><th class="legend-label" scope="row" data-tip="' +
        S.esc(r.description) +
        '" tabindex="0">' +
        S.esc(r.label) +
        "</th>";
      const groups = [];
      for (let i = 0; i < rows.length; i += columns)
        groups.push(
          "<tr>" +
            rows
              .slice(i, i + columns)
              .map(cells)
              .join("") +
            (columns === 2 && i + 1 === rows.length
              ? '<td aria-hidden="true"></td><td aria-hidden="true"></td>'
              : "") +
            "</tr>",
        );
      const html =
        '<table class="legend-table" data-columns="' +
        columns +
        '"><tbody>' +
        groups.join("") +
        "</tbody></table>";
      box.querySelector(".legend-content").innerHTML = html;
    });
  }
  const fontSize = (p) => p.legendFontSize || 11;
  const fontWeight = (p) => p.legendFontWeight || 400;
  const margin = (p) => Math.max(8, fontSize(p) * 0.6);
  // One measured layout for inset and native vector legends. Keep complete labels,
  // two balanced columns for >3 entries, and actual bold-font metrics.
  function layout(rows, p, maxWidth, framed = true, columns = rows.length > 3 ? 2 : 1) {
    const fs = fontSize(p),
      weight = fontWeight(p),
      padding = framed ? Math.max(10, fs * 0.8) : 2,
      columnGap = Math.max(18, fs * 1.4),
      keyWidth = Math.max(26, fs * 1.7),
      keyGap = Math.max(8, fs * 0.55),
      lineHeight = fs * 1.4,
      rowGap = Math.max(7, fs * 0.55),
      available = Math.max(
        40,
        maxWidth - 2 * padding - (columns - 1) * columnGap,
      ),
      natural = Array.from(
        { length: columns },
        (_, j) =>
          Math.max(
            0,
            ...rows
              .filter((_, i) => i % columns === j)
              .map((r) => S.textWidth(r.label, fs, p, weight)),
          ) +
          1 + keyWidth +
          keyGap,
      ),
      cellWidths =
        natural.reduce((a, b) => a + b, 0) <= available
          ? natural
          : Array(columns).fill(available / columns),
      width =
        cellWidths.reduce((a, b) => a + b, 0) +
        2 * padding +
        (columns - 1) * columnGap,
      lines = rows.map((r, i) =>
        S.wrapText(
          r.label,
          Math.max(8, cellWidths[i % columns] - keyWidth - keyGap),
          fs,
          p,
          weight,
        ),
      ),
      rowHeights = Array.from(
        { length: Math.ceil(rows.length / columns) },
        (_, i) =>
          Math.max(
            ...lines.slice(i * columns, (i + 1) * columns).map((a) => a.length),
          ) * lineHeight,
      ),
      height = rows.length
        ? 2 * padding +
          rowHeights.reduce((a, b) => a + b, 0) +
          Math.max(0, rowHeights.length - 1) * rowGap
        : 0,
      items = rows.map((entry, i) => {
        const col = i % columns,
          row = Math.floor(i / columns),
          x =
            padding +
            cellWidths.slice(0, col).reduce((a, b) => a + b, 0) +
            col * columnGap,
          y =
            padding +
            rowHeights.slice(0, row).reduce((a, b) => a + b, 0) +
            row * rowGap;
        return {
          entry,
          lines: lines[i],
          x,
          textX: x + keyWidth + keyGap,
          baseline: y + fs,
          keyY: y + fs * 0.65,
        };
      });
    return {
      fs,
      weight,
      columns,
      padding,
      columnGap,
      keyWidth,
      keyGap,
      lineHeight,
      rowGap,
      width,
      height,
      items,
    };
  }
  function draw(SC, panel, p, pre, map, W, H, mode = p.legendMode) {
    const rows = entries(panel, p, pre);
    if (!rows.length || mode !== "matplotlib") return;
    const area = map?.size
      ? { x: map.x, y: map.y, w: map.size, h: map.size }
      : map?.w
        ? { x: map.x, y: map.y ?? 28, w: map.w, h: map.h ?? H - 100 }
        : { x: 90, y: 28, w: W - 160, h: H - 100 };
    const inset = margin(p),
      box = layout(rows, p, area.w - 2 * inset),
      placement = p.legendPlacement || "auto",
      horizontal = placement.endsWith("left")
        ? 0
        : placement === "center" || placement.endsWith("center")
          ? 0.5
          : 1,
      vertical = placement.startsWith("lower")
        ? 1
        : placement.startsWith("center")
          ? 0.5
          : 0,
      x =
        area.x +
        inset +
        Math.max(0, area.w - 2 * inset - box.width) * horizontal,
      y =
        area.y +
        inset +
        Math.max(0, area.h - 2 * inset - box.height) * vertical;
    const paint = () => {
      SC.rect(
        x,
        y,
        box.width,
        box.height,
        p.darkMode ? "#162433" : "#fff",
        SC.P.grid,
        1,
        0.92,
        p.legendRounded ? box.fs * 0.45 : 0,
      );
      box.items.forEach(({ entry: r, lines, textX, baseline, keyY, x: xx }) => {
        const sx = x + xx,
          sy = y + keyY,
          cx = sx + box.keyWidth / 2,
          mark = Math.max(4, box.fs * 0.28),
          lw = 1.8;
        if (r.label === "Undefined conditional survival") {
          const box = {x:sx, y:sy - mark, w:2 * (cx-sx), h:2*mark};
          SC.rect(box.x, box.y, box.w, box.h, "#b8bfc8");
          S.maskHatch(SC, box);
        } else if (r.label === "Sample 95% intervals")
          SC.path(
            [
              [cx, sy - mark],
              [cx, sy + mark],
            ],
            r.color,
            lw,
          );
        else if (r.label === "Initial position") {
          S.drawInitialCross(SC, cx, sy, mark, lw, r.color, p.darkMode);
        }
        else if (r.label === "Initial emitter")
          SC.path([[cx,sy-mark],[cx+mark,sy],[cx,sy+mark],[cx-mark,sy],[cx,sy-mark]],
                  lightColor(r.color) ? "#263940" : "#f7fbfc", 1.2, [], 1, r.color);
        else if (
          [
            "Scouting minima",
            "Selected operating point",
          ].includes(r.label)
        )
          SC.circle(
            cx,
            sy,
            mark,
            r.color,
            lw,
            p.darkMode
                ? "#162433"
                : "#fff",
          );
        else {
          const pts = [
            [sx, sy],
            [sx + box.keyWidth, sy],
          ];
          if (lightColor(r.color)) SC.path(pts, "#596d78", 4, r.dash);
          SC.path(pts, r.color, lw, r.dash);
        }
        lines.forEach((line, j) =>
          SC.text(
            line,
            x + textX,
            y + baseline + j * box.lineHeight,
            box.fs,
            SC.P.ink,
            "start",
            0,
            box.weight,
          ),
        );
      });
    };
    if (SC.group)
      SC.group(
        `data-legend="inset" data-legend-placement="${placement}" data-columns="${box.columns}" data-legend-bounds="${x} ${y} ${box.width} ${box.height}"`,
        paint,
      );
    else paint();
    return { ...box, x, y };
  }

  root.MFXLegends = {
    entries,
    update,
    draw,
    keySVG,
    layout,
    fontSize,
    fontWeight,
    margin,
  };
})(globalThis);
