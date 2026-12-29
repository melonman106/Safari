# Third-Party Notices

This project builds on the open-source software below. The build copies or bundles
parts of these packages into `dist/` and into the Cloudflare Worker.

## ChemicalJS

- Package: `chemicaljs` 3.4.0
- License: AGPL-3.0-only
- Source: https://github.com/chemicaljs/chemical
- License text: [licenses/AGPL-3.0.txt](licenses/AGPL-3.0.txt)

## Scramjet

- Packages: `@mercuryworkshop/scramjet` 3.0.0-alpha.1,
  `@mercuryworkshop/scramjet-controller` 0.2.0-alpha.1,
  `@mercuryworkshop/scramjet-utils` 0.2.0-alpha.1
- License: AGPL-3.0-only
- Source: https://github.com/MercuryWorkshop/scramjet
- License text: [licenses/AGPL-3.0.txt](licenses/AGPL-3.0.txt)

## Wisp

- Package: `@cryosleep/wisp` 0.1.2
- License: MIT
- Source: https://github.com/lukeed/cryosleep
- Copyright: Luke Edwards

```text
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Chii and chobitsu

- Packages: `chii` 1.15.5, `chobitsu` 1.8.6
- License: MIT
- Source: https://github.com/liriliri/chii and https://github.com/liriliri/chobitsu
- Copyright: 2020-present liriliri
- Use: embedded Chrome DevTools frontend and page protocol bridge for the DevTools panel. The build copies `chii/public/front_end` to `dist/chii/` and `chobitsu.js` to `dist/chobitsu/`.

```text
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## JSZip

- Package: `jszip` 3.10.2 (installed by `chemicaljs`)
- License: MIT OR GPL-3.0-or-later (used under MIT)
- Source: https://github.com/Stuk/jszip
- Copyright: 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso
- Use: reads Chrome extension `.crx` and `.zip` packages in the extension engine. The build bundles it in `dist/assets/ExtensionsPlugin-*.js`.

```text
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## SF Symbols icon glyphs

- Source: Apple SF Symbols 27 DMG (`SFSymbolsFallback.otf`) from
  https://devimages-cdn.apple.com/design/resources/download/SF-Symbols-27.dmg
- Use: `src/lib/sf-icons.js` contains outline paths extracted from the font and
  normalized to a 24x24 viewBox for the toolbar and page icons.
- Note: SF Symbols is an Apple trademark. The symbols and font are licensed by
  Apple for use only on Apple-branded systems under the SF Symbols license
  terms. Check Apple's license before you deploy or redistribute this project
  on other platforms. This project is not endorsed by or affiliated with Apple.

## Safari Golden Gate Preview app icon

- Source: Safari Technology Preview 27.0 for macOS 27 Golden Gate
  (`AppIcon-SafariTechnologyPreviewUpdated.icns`) from Apple's Safari Technology
  Preview disk image (TechSpot mirror `SafariGoldenGatePreview.dmg`; Apple URL
  https://secure-appldnld.apple.com/STP/142-81601-20261217-d1190578-17d1-4bc5-b64b-8205bfecaf11/SafariTechnologyPreview.dmg).
- Use: `public/safari-golden-gate.png` is the 256 px app icon extracted from
  that disk image and used as the browser favicon and touch icon.
- Note: Safari and the Safari compass icon are Apple trademarks and artwork.
  They are licensed by Apple for use on Apple-branded systems. Check Apple's
  terms before you deploy or redistribute this project on other platforms.
  This project is not endorsed by or affiliated with Apple.

## Liquid Glass search bar reference

- The glass search bar styling in `src/theme.css` is an original implementation
  inspired by iOS 27 Liquid Glass optics and the following public references:
  - https://github.com/sdegenaar/liquid_glass_widgets (Flutter widgets, MIT)
  - https://github.com/yhstef/ios-design-art-director (design guidance)
- No code from those repositories is bundled. The search bar glass material is
  built with standard CSS backdrop filters, gradients, borders, and shadows.
  The rest of the interface uses flat, solid colors.

## Other build dependencies

Svelte, Vite, and other packages used at build time remain under their own
licenses. See each package for details.
