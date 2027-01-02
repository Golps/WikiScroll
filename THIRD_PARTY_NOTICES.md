# Third-party notices and attribution

WikiScroll's own code is released under the [MIT License](LICENSE). The WikiScroll name and logo are not covered by that license. The content, data, fonts and services listed below keep their own licenses and terms.

## Not affiliated with Wikimedia

WikiScroll is an independent project. It is not affiliated with, sponsored by or endorsed by the Wikimedia Foundation. *Wikipedia* and *Wikivoyage* are trademarks of the Wikimedia Foundation. They are used here only to name the sources that WikiScroll reads from.

## Wikipedia and Wikivoyage content

The app fetches article text and images from Wikimedia at runtime. It doesn't host them, and it links every card to its original article.

This repository does include some Wikimedia text:

| Path | Content | License |
|---|---|---|
| `public/data/starter/*.json` | Opening excerpts from up to 1,500 English Wikipedia articles and 300 English Wikivoyage guides, refreshed weekly ([details](docs/STARTER-SOURCES.md)) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each entry includes its source URL; the authors are listed in that article's page history. The excerpts may have been shortened. |
| `public/data/facts/*.json` | "Did you know" hooks and short passages from English Wikipedia articles, refreshed weekly; each card links to its article | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Each entry includes its source URL; the authors are listed in that article's page history. The excerpts may have been shortened. |
| `docs/images/*` screenshots | Screenshots of the app showing article excerpts and photographs | See [docs/images/ATTRIBUTION.md](docs/images/ATTRIBUTION.md) |

The starter and facts files contain image *URLs*, not image files. **Images on Wikimedia don't all share one license.** Each photo has its own terms on its Wikimedia Commons file page, and some English Wikipedia images are non-free and may only be used under that site's fair-use rules. Anyone reusing screenshots or images must check each file's page.

## Fonts

The web interface uses the fonts already installed on each device and loads no web fonts.

## Map and geographic data

| Source | Used for | Terms |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | Map data behind the basemap tiles | ODbL 1.0. Attribution is shown on every map. |
| [CARTO](https://carto.com/attributions) basemaps | Map tiles in Wikivoyage mode | [CARTO's terms](https://carto.com/legal). Attribution is shown on every map. |
| [Nominatim](https://nominatim.org/) | Fallback place search when a guide has no coordinates | [Nominatim usage policy](https://operations.osmfoundation.org/policies/nominatim/) |

## Software

Loaded at runtime (not included in this repository):

| Library | Version | License | Source |
|---|---|---|---|
| [Leaflet](https://leafletjs.com/) | 1.9.4 | BSD-2-Clause | cdnjs, loaded the first time a map opens |

npm dependencies (installed from the lockfile, not included in this repository):

| Package | Version | License | Role |
|---|---|---|---|
| [`@resvg/resvg-wasm`](https://github.com/yisibl/resvg-js) | 2.6.2 | MPL-2.0 | Renders shared-collection preview images in the Worker. The Worker bundle includes this unmodified package. |
| [`wrangler`](https://github.com/cloudflare/workers-sdk) | 4.134.0 | MIT OR Apache-2.0 | Development and deployment tool |

## Services

The live site runs on [Cloudflare Workers](https://workers.cloudflare.com/) and can load [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) when it's configured. Article data comes from the [Wikimedia APIs](https://api.wikimedia.org/), used under their terms and API etiquette: a descriptive `User-Agent`, bounded concurrency, and respect for `Retry-After`.

## Social artwork and documentation photographs

The current social image contains only WikiScroll’s canonical outlined logo and “The discovery reader” on a solid dark background. Its editable source is `branding/social-preview.svg`; it uses no photographs or external font files.

The README’s interface screenshots and swipe demonstrations show these real Wikimedia photographs:

| Photograph | Credit | License |
|---|---|---|
| [Chocolate Hills, Bohol](https://commons.wikimedia.org/wiki/File:Chocolate_Hills_Bohol.JPG) | P199 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [Male cheetah, South Africa](https://commons.wikimedia.org/wiki/File:Male_cheetah_facing_left_in_South_Africa.jpg) | AfricanConservation | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Arp 273](https://commons.wikimedia.org/wiki/File:UGC_1810_and_UGC_1813_in_Arp_273_(captured_by_the_Hubble_Space_Telescope).jpg) | NASA, ESA and the Hubble Heritage Team (STScI/AURA) | Public domain |
| [Long-eared owl, Kisújszállás](https://commons.wikimedia.org/wiki/File:Long-eared_Owl_-_Kisjuszallas_-_Hungary_S4E0920_(15671750198).jpg) | Francesco Veronesi | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |
| [Lightning over Port-la-Nouvelle](https://commons.wikimedia.org/wiki/File:Port_and_lighthouse_overnight_storm_with_lightning_in_Port-la-Nouvelle.jpg) | Maxime Raynal | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [Emu, Tidbinbilla](https://commons.wikimedia.org/wiki/File:Emu_1_-_Tidbinbilla.jpg) | JJ Harrison | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Latte and dark coffee](https://commons.wikimedia.org/wiki/File:Latte_and_dark_coffee.jpg) | Bex Walton | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) |
| [Giant panda, Ocean Park Hong Kong](https://commons.wikimedia.org/wiki/File:Grosser_Panda.JPG) | J. Patrick Fischer | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [Positano](https://commons.wikimedia.org/wiki/File:Positano.jpg) | Mac9 | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| [Storm at Polignano a Mare](https://commons.wikimedia.org/wiki/File:Mareggiata_Polignano.png) | Abbrey82 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Piazza della Cisterna, San Gimignano](https://commons.wikimedia.org/wiki/File:San_Gimignano-204-Piazza_Cisterna-1986-gje.jpg) | Gerd Eichmann | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| [Zeynel Bey Mausoleum, Hasankeyf](https://commons.wikimedia.org/wiki/File:Zeynel_Bey_Mausoleum,_Hasankeyf.jpg) | Htkava | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |

Photographs retain their stated licenses; adaptations of CC BY-SA photographs are shared under their respective licenses. See [screenshot attribution](docs/images/ATTRIBUTION.md) for the documentation capture context.
