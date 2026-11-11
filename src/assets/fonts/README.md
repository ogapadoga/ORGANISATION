# Portrait name font

## Customise heading and body fonts

Playfair Display (regular Latin) and Inter (regular/semibold Latin) are bundled through the pinned `@fontsource/playfair-display` and `@fontsource/inter` packages. Both use the SIL Open Font License 1.1; full notices are copied into `public/font-licenses/Playfair-Display-OFL.txt` and `public/font-licenses/Inter-OFL.txt` and included in packaged assets. No network font requests occur at runtime. The existing Bodoni Moda and Tenez Test faces are also selectable for headings; Georgia and Segoe UI use Windows system fonts. Branding and dedicated card-name/title roles retain their existing faces.

## Boards card title font

`WoodfordBournePRO-Bold.otf` is the exact installed Bold (upright, not italic) face requested for the new Boards page. It is bundled locally and scoped to board titles. Source: `C:\Users\OGA\AppData\Local\Microsoft\Windows\Fonts\WoodfordBournePRO-Bold.otf`. SHA-256: `E42F9602FE5781955597424B4CF577D2B98A9C40DD11BA1A7113D390D6490CE8`. Original binary/metadata and applicable existing license are preserved. Native rendered-font inspection verifies PostScript name `WoodfordBournePRO-Bold` and `isCustomFont: true`.

## Portrait names

`WoodfordBournePRO-BoldItalic.otf` is the exact installed face requested by the user. It is bundled locally for offline rendering of portrait names in both the standalone executable and installer.

- Source: the user's Windows font installation, `C:\Users\OGA\AppData\Local\Microsoft\Windows\Fonts\WoodfordBournePRO-BoldItalic.otf` (hidden file).
- Family / PostScript name: `WoodfordBournePRO-BoldItalic`.
- Style: Bold Italic (CSS weight 700, italic).
- SHA-256: `6E705A374CDB52A12452DF727C255A0C4E9BFABCA246766CBA7FD974CB3E5F7F`.
- Original binary and embedded metadata are preserved; the existing font license applies.

## Main title font

`TenezTest-Regular.otf` is the user's installed **Tenez Test Regular** face, bundled locally for the main ORGANISATION title. The original binary and embedded metadata are preserved; the existing font license applies.

- Source: `C:\Users\OGA\AppData\Local\Microsoft\Windows\Fonts\TenezTest-Regular.otf`.
- Family: `Tenez Test`; PostScript name: `TenezTest-Regular`.
- Style: Regular (CSS weight 400, normal).
- SHA-256: `3366E7E55E9814C436D59C13832E7FC3BB64D787CDE586E996B258DDF92FA44B`.

The title sits in a container aligned with the middle catalogue column, with responsive type and an inset on both sides. Other UI typography retains its existing fonts.
