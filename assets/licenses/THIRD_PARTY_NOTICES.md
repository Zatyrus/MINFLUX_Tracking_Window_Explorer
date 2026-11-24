# Third-party software and fonts

First-party work uses the [Apache License 2.0](LICENSE). The following components retain their original notices and license terms. The browser application includes its JavaScript libraries, mathematical typesetting and figure fonts locally.

| Distributed component | Where it is used | Notices |
| --- | --- | --- |
| JSZip 3.10.1 and its bundled components | Builds compressed figure and CSV downloads | [JSZip licenses](JSZIP_LICENSE.md), [bundled components](JSZip-components.txt) |
| KaTeX 0.16.22 | Pre-rendered equations, MathML and styles in the workspace and offline guide | [KaTeX MIT license](LICENSE-katex.txt) |
| KaTeX font programs | Embedded math fonts in the workspace and offline guide | [KaTeX fonts and SIL Open Font License 1.1](KaTeX-fonts-OFL.txt) |
| DejaVu Sans, Serif and Sans Mono 2.37 | Offline figure rendering, guide body and SVG exports | [Bitstream Vera and Arev notices](DejaVu.txt) |
| Liberation Sans and Liberation Serif 2.1.5, regular and bold | Alternative figure typography, embedded unchanged in the app and exported SVGs | [Copyright and SIL Open Font License 1.1](Liberation-LICENSE.txt) |

The bundled Liberation fonts use TrueType format. The `sans` and `serif` settings select these families. Exported vector figures carry the notice for the embedded family in SVG metadata.

The tracking pseudorandom stream uses the xorshift32 recurrence with shifts 13, 17 and 5. The implementation draws its inputs from the explorer seed. The landing illustrations and example trajectories are generated from the optical and tracking models. The favicons use vector primitives. [Marsaglia, *Xorshift RNGs* (2003)](https://doi.org/10.18637/jss.v008.i14)

The probability maps use a compact Viridis color table and a Cividis-style accessible sequence. The BIDS authors dedicated their colormaps to the public domain under CC0. [BIDS color tables and dedication](https://github.com/BIDS/colormap/blob/master/colormaps.py) · [Nuñez et al., *Optimizing colormaps with consideration for color vision deficiency* (2018)](https://doi.org/10.1371/journal.pone.0199239)
