# MINFLUX Tracking Window Explorer

Which diffusing particles remain observable after a sequence of photon-limited MINFLUX updates? **v0.1.1** connects the optical clearance and first-exit time of an individual particle to the distribution of mobilities that a tracking experiment retains.

## Open the explorer

Extract the project, preserve its folders and open **start.html** in a current desktop browser with JavaScript enabled. Choose **Open explorer**. The app and its two guides load from local files. Figure and data export require browser downloads. [Landing page](start.html) · [Direct entry](interactive/MINFLUX_Tracking_Window_Explorer.html)

## Read a single mobility and a mixed population

1. In **Explore**, keep the default six-point scan, 150 nm diameter and centered emitter. The safety fraction is 0.8, giving a 60 nm guarded radius. Use fixed detected rate **213 kHz**, **100 µs** dwell and a **10-photon** threshold. The expected count per dwell is 21.3.
2. Select **Full retention** in D. At **D = 2.6 µm²/s**, the probability of qualifying and completing all five required updates is **0.28591**. Drag the marker along the diffusion axis at fixed rate to see how that probability changes. The dashed contour marks a constant probability in the diffusion–rate plane.
3. Compare E with the selected-point readout. Integrating over the default mobility distribution gives an overall analytical retained fraction of **0.42397**. With seed **20261016**, the finite sample retains **2,057 of 5,000** particles (41.14%). The single-mobility probability, population average and sampled fraction answer different questions.
4. Wait for **Calculations** to show **Complete**. Under **Export**, choose the full figure, refresh the preview and save the SVG. **Save data** gives the five panel tables and their column guide. Save **Snapshot JSON** separately to restore the parameters, seed and figure using **Load from JSON**.

## Read the panels in sequence

| Panel | What it measures |
| --- | --- |
| A · Optical field | TCP, emitter offset and radial clearance inside the guarded boundary. |
| B · Brownian paths | Finite-step trajectories from the indicated start. A trajectory can exit and subsequently end inside. |
| C · Analytical path probabilities | Continuous first-exit survival and endpoint occupancy as functions of dimensionless time. A sphere is available as a reference. |
| D · Acquisition and retention | Probability over diffusion coefficient and detected photon rate. The marker is the selected operating point. The contour can leave the plotted domain. |
| E · Diffusion selection | The input and retained mobility densities, stage probabilities and sampled confidence intervals. A normalized retained density gives shape. The retained fraction gives yield. |

The sidebar exposes timing, geometry and population controls. Hover over settings, result labels or result values for explanations. **Help** describes the controls. **Science** derives the stages and links to a longer offline treatment. [User guide](docs/USER_GUIDE.html) · [Scientific walkthrough](docs/SCIENCE_WALKTHROUGH.html)

## Assumptions and limits

The working model uses Brownian diffusion in a guarded disk, Poisson photon arrivals, a finite cycle limit and ideal recentering after a successful update. The fixed-rate option treats the detected rate as an input. The position-dependent option scales it by collection at the initial position. Localization error, nonideal feedback and heterogeneous motion within an individual track fall outside this model.

Panel B samples paths at discrete times and can miss a crossing. The heatmap in panel D refines after interaction. The full calculation uses the analytical law while the separate finite sample fluctuates with the seed. Experiments informing the optical and tracking examples are reported by Balzarotti et al. (2017) and Vogler et al. (2025). [MINFLUX principle](https://doi.org/10.1126/science.aak9913) · [Single-particle tracking study](https://doi.org/10.1038/s42003-025-09060-1)

## Figures, source data and checks

The exporter saves a composed SVG or PNG. **Panels · ZIP** saves individual figures. The caption, parameters and figure metadata have separate copy and save controls. The **Save data** archive contains five CSV files and a README describing columns, settings, selected curves and contour vertices. Use the snapshot to exchange a restorable session.

## Regression tests

Run the JavaScript regression tests from the repository root with Node.js 24. The tests check the photon-count units, the selected-point and population retention probabilities, the seeded sample and the landing-page links.

```sh
node --test tests/model.test.cjs
```

For an issue, include the release, browser version, panel, stage, parameter settings and seed. A snapshot and the relevant CSV let others distinguish analytical effects from sampling variation. [Tracking model](src/core.js) · [Numerical engine](src/engine.js)

## License

Apache License 2.0 covers first-party code, documentation and artwork. The offline fonts and bundled libraries retain their respective licenses. [License](LICENSE) · [Third-party notices](assets/licenses/THIRD_PARTY_NOTICES.md)

## AI assistance

AI tools assisted with implementation, documentation and regression tests. Human feedback informed revisions to the interface and figures.
