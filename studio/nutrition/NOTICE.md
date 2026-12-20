# Notices

openNutrition, Copyright (C) 2026 Duarte Santos.
openNutrition's own code is licensed under the **GNU AGPL v3.0 or later** (see [LICENSE](LICENSE)).

## App store exception

As an additional permission under section 7 of the AGPL v3.0, the copyright holder permits
distribution of the openNutrition mobile application through app store platforms (such as the
Apple App Store, TestFlight and Google Play) whose terms of service would otherwise be incompatible
with the AGPL, provided the corresponding source code remains available under the AGPL at the
project repository. This permission applies to the distribution channel only and does not
otherwise limit the license.

## Food and supplement data

The data keeps its own licence. Every record in the catalogue stores its source and attribution, and
the app shows them (About, and on each product).

| Source | Licence |
|---|---|
| [Open Food Facts](https://world.openfoodfacts.org) | Database: Open Database License (ODbL) 1.0. Product images: CC BY-SA 3.0. |
| [USDA FoodData Central](https://fdc.nal.usda.gov) | Public domain (CC0 1.0). Bundled in `seed/`. |
| [Swiss Food Composition Database](https://naehrwertdaten.ch) (FSVO) | Free use including commercial, with the source acknowledged. Not bundled. |
| [NIH Dietary Supplement Label Database](https://dsld.od.nih.gov) | US government work, public domain. Bundled in `seed/dsld/`. |

Details per source: [docs/data-sources.md](docs/data-sources.md).

## Name and logo

The name openNutrition and the kiwi logo identify this project. The logo files are in the
[brand kit](https://opennutrition.ch/brand) for writing about the project and linking to it. A fork
that you distribute under another maintainer should carry its own name and icon, so people can tell
the two apart.

openNutrition is not related to opennutrition.app, an unrelated project with a similar name.

## Third-party software

The app is built on open-source packages (Next.js, React, Drizzle, PGlite, Capacitor and others),
each under its own licence; the full list is in `package.json` and `mobile/package.json`, and each
package's licence ships with it in `node_modules`.

The offline database in `seed/usda-offline-v0.3.2.bundle` is the original personal-data-free catalogue in the openNutrition 0.3.2 Android release. It contains 13,588 USDA FoodData Central foods and 14 NIH supplements. These US government data are public domain. The v0.3.2 APK's published SHA-256 is `acb72205c72a563961b3a64f2798f4cb27f633dfc01f4b673cebb1523eb83df5`; its unmodified catalogue is `dea9569715f33ff3b4920d09b0ff1bdeeb69a938c54b164ae8063218eb1bb166`.
