(function () {
  "use strict";
  const root = document.documentElement;
  if (root.dataset.view === "home") {
    const figures = Array.from(document.querySelectorAll("[data-tracking-art]"));
    function updateFigures() {
      const dark = root.dataset.familyDark === "true" ? "dark" : "light";
      const palette = root.dataset.familyCb === "true" ? "cb" : "standard";
      for (const image of figures) {
        const next = `assets/landing/${image.dataset.trackingArt}-${dark}-${palette}.svg`;
        if (image.getAttribute("src") !== next) image.src = next;
      }
    }
    new MutationObserver(updateFigures).observe(root, {
      attributes: true, attributeFilter: ["data-family-dark", "data-family-cb"],
    });
    updateFigures();
  }

  if (root.dataset.view === "app") {
    if (new URLSearchParams(location.search).get("example") === "rare-completion") {
      const example = {photons:20, psi:10, maxCycles:1, metric:"survival", selectedD:2.6,
                       viewDMin:0, viewDMax:5, viewRateMin:0, viewRateMax:35};
      for (const [key, value] of Object.entries(example)) window.MFXApp.setParam(key, value);
    }
    // Keep the current tab addressable. Existing in-document equation and section anchors
    // still use the application's native hash handler, including on browser Back/Forward.
    document.querySelectorAll('.tabs [data-tab]').forEach(button => {
      button.addEventListener('click', () => {
        const fragment = '#' + button.dataset.tab;
        if (location.hash === fragment) return;
        try { history.pushState(null, '', fragment); } catch { location.hash = fragment; }
      });
    });
    window.addEventListener('popstate', () => {
      if (!location.hash) window.MFXApp.selectTab('explore');
    });
  }
})();
