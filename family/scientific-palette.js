/* Scientific display colors for the three MINFLUX explorers.
 * The absolute and signed scale directions are independent of the document theme.
 * Role hues follow Okabe and Ito's Color Universal Design with light/dark stroke variants.
 * The sequential table is the CRB explorer's seven-stop Cividis approximation.
 * Scientific reference: Nuñez et al., 2018, doi:10.1371/journal.pone.0199239.
 */
(function (root) {
  "use strict";

  const light = {
    truth: "#BD5010", observed: "#0072B2", model: "#00684F", mean: "#A45B89",
    bound: "#243842", highlight: "#634204", secondary: "#254B79",
    ink: "#243842", muted: "#495E69", grid: "#CBD5DA", surface: "#FFFFFF"
  };
  const dark = {
    truth: "#FF9F63", observed: "#63B4ED", model: "#77E5B9", mean: "#F0A8CF",
    bound: "#F0F5F5", highlight: "#F5D653", secondary: "#B5E3FB",
    ink: "#F0F5F5", muted: "#C2D0D2", grid: "#576E76", surface: "#1D303A"
  };

  for (const p of [light, dark]) {
    p.survived = p.model;
    p.returned = p.mean;
    p.escaped = p.truth;
    p.detection = p.mean;
    p.negative = "#2166AC";
    p.zero = "#F6F4EE";
    p.positive = "#B35806";
    Object.freeze(p);
  }
  function roles(darkMode) {
    return darkMode ? dark : light;
  }

  const spotOrder = ["observed", "truth", "model", "mean", "highlight", "secondary", "ink"];
  const lightSpots = Object.freeze(spotOrder.map(key => light[key]));
  const darkSpots = Object.freeze(spotOrder.map(key => dark[key]));
  function spots(darkMode) {
    return darkMode ? darkSpots : lightSpots;
  }

  const anchors = [
    [0, 34, 78], [48, 68, 109], [91, 97, 110], [130, 125, 114],
    [175, 157, 108], [222, 192, 77], [254, 232, 56]
  ];
  // Four local byte-rounding choices maintain increasing relative luminance in
  // normal vision and the protan, deutan and tritan reference simulations.
  const rounding = {
    13: [15, 44, 88], 28: [32, 56, 99], 116: [120, 117, 113], 247: [247, 224, 61]
  };
  const cividis = Object.freeze(Array.from({length: 256}, (_, index) => {
    if (rounding[index]) return Object.freeze(rounding[index]);
    const position = index * (anchors.length - 1) / 255;
    const left = Math.min(anchors.length - 2, Math.floor(position));
    const fraction = position - left;
    return Object.freeze(anchors[left].map((value, channel) =>
      Math.round(value + fraction * (anchors[left + 1][channel] - value))
    ));
  }));

  const missing = Object.freeze([184, 191, 200]);
  function heatRGB(value) {
    if (!Number.isFinite(value)) return missing;
    return cividis[Math.round(255 * Math.max(0, Math.min(1, value)))];
  }

  const api = Object.freeze({roles, spots, cividis, heatRGB});
  if (typeof module === "object" && module.exports) module.exports = api;
  root.MINFLUXPalette = api;
})(globalThis);
