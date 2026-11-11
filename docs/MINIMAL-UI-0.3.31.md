# Light grayscale interface — 0.3.31

The interface uses white and soft-gray surfaces, charcoal text and controls, neutral hover/selection states, thin borders, and restrained shadows. Navigation is flat, the catalogue grid is subtle, and the Image Viewer uses light-gray thumbnail backings with its existing thin spacing. League Spartan and Manrope remain bundled offline.

Only interface presentation changes. Image and PSD pixels, folder-preview images, saved catalogue section colours, collection themes, note colours and colour-picker swatches retain their colours. Fullscreen photographic stages remain black. V1 and linked user folders were not modified.

Existing installations first display the requested light interface. Subsequent explicit Light/Dark choices are saved with the validated ui_palette=minimal preference. This does not reset other appearance settings or recolour stored content.

Verification:
- npm run check: formatting, lint, TypeScript, 332 frontend tests and production frontend build passed.
- Final CSS changes passed formatting and were included in successful verification and production desktop builds.
- 16 native repository tests passed, including settings validation/persistence.
- Real isolated Tauri UI: light catalogue/chrome, unfiltered media ancestry, white dialog, theme persistence, unchanged section data, Studio/backup/feedback/settings rendering, backup restoration and normal close passed (4 check groups).
- Real isolated Image Viewer: 27 checks passed, including neutral breadcrumb hover, light thumbnail surfaces, Ctrl selection, drag selection, Ctrl-wheel, navigation/history, folder previews, PSD fullscreen and black fullscreen stages. Fixture bytes remained unchanged.
- Production and verification source fingerprints match; delivered artifacts were hash checked. The main executable and both launchers now resolve to 0.3.31.
- Existing Explorer Open-with registration points to 0.3.31; Windows UserChoice defaults were preserved. Two superseded 0.3.30 release files were recycled.

Screenshots and reports are under evidence/verification/minimal-ui-* and evidence/image-viewer. Evidence/verification/minimal-ui-delivery.json records the delivered build identity and artifacts.

Launch with Launch ORGANISATION V2.cmd, Open Image Viewer.cmd, or ORGANISATION V2.exe from the workspace root. The installer is ORGANISATION V2 Setup.exe. Installer installation/uninstallation and physical Explorer double-click dispatch were not exercised in this UI update. Existing nonblocking Vite chunk-size and mixed-import warnings remain.
