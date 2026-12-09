# Image credits

The MIT licence in this repository covers the code.
It does not cover the images listed here, which keep their own licences.
The homepage shows each outside credit in its footer, linked to the source.

## Satellite image

- `png-from-orbit.webp`: NASA Blue Marble Next Generation, via NASA World Wind.
  Public domain.
  Source: https://commons.wikimedia.org/wiki/File:Papua_New_Guinea_BMNG.png.
  Image courtesy of NASA; NASA does not endorse this site.
  Cropped at the left edge to remove the border line, resized, turned grey and toned to ADB navy.
  Credit shown on the homepage: "Image: NASA Blue Marble Next Generation, via Wikimedia Commons."

## Screenshots

- `tool-desktop.webp`, `tool-phone.webp`, `tool-phone-rows.webp`: screenshots of RISE-PNG showing the synthetic test data in `apps/web/e2e/fixtures/screening`, not real schools.
  `tool-phone-rows.webp` is a crop of `tool-phone.webp`: the list's first two rows and their Why lines, with the top of the third, which the hero shows on a phone.
  Made by the project, so the MIT licence covers them.
  The tests' basemap has no tiles, so no OpenStreetMap or CARTO data appears in them.
  The desktop shot is cropped above the map's credit line, which would name a basemap the picture does not show.
- `guide`: a folder of the technical guide's pictures, which `docs/technical-guide/build.py` writes from `docs/technical-guide/figures`.
  `app-card.webp`, `app-charts.webp`, `app-list.webp`, `app-order.webp` and `app-verify.webp` are cut from screenshots of the same synthetic test data, not real schools, and show no OpenStreetMap or CARTO data.
  `architecture.svg` is a drawing of the system.
  Made by the project, so the MIT licence covers them.

## ADB material

- ADB's logo, drawn by `components/AdbLogo.tsx` and `app/icon.svg`, is the Asian Development Bank's and is not covered by the MIT licence.
  No written permission from ADB to use it is recorded in this repository.
- No ADB photograph is used: ADB's photo library is all rights reserved.
