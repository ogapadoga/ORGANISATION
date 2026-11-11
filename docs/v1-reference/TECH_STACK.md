# Technical Stack

Verified direction: 2026-09-28.

## Core

- **Tauri 2.x**, target the current stable 2.12 line or newer compatible stable 2.x release.
- **React 19.x**
- **TypeScript**
- **Vite 8.x**
- **Node.js 24 LTS** for development/build tooling.
- **Rust stable** compatible with the selected Tauri release.
- **SQLite** for local persistence.

After scaffolding, keep the generated lockfiles and pin exact resolved versions.

## Tauri capabilities/plugins

Use only what is necessary.

Recommended:
- official dialog plugin for folder/image selection;
- SQLite through the official SQL plugin or a narrow Rust-side SQLite repository;
- opener only if its path/security model cleanly supports the requirement;
- otherwise implement narrow Rust commands for validation and Windows Explorer opening.

Avoid broad filesystem permissions.

## Frontend libraries

Prefer a small dependency surface.

Recommended if needed:
- `@dnd-kit/core` + sortable utilities for internal card drag/reorder;
- `@tanstack/react-virtual` for large portrait grids;
- a small accessible dialog/context-menu primitive if implementation quality benefits.

Do not introduce a large component framework that forces Material/Fluent styling onto the reference design.

## Fonts

Use build-time bundled open-source fonts, not remote Google Fonts at runtime.

Recommended:
- Bodoni Moda for main editorial heading;
- Cormorant Garamond for portrait names;
- Segoe UI for functional UI.

If using Fontsource packages, they may be installed as normal project dependencies so the final app remains offline.

## Styling

Use CSS variables/tokens and component-scoped CSS or CSS modules.

Avoid Tailwind unless there is a strong reason; the reference depends on precise editorial spacing and typography and is simple enough for authored CSS.

## Testing

Recommended:
- Vitest for TypeScript unit tests;
- React Testing Library for UI behavior;
- Rust unit tests for path validation helpers;
- Playwright/WebDriver only if practical for end-to-end desktop coverage.

## Packaging

MVP release target:
- Windows x64 installer and/or standard Tauri Windows bundle.

Portable/single-folder mode may be investigated after the stable installed build passes all acceptance tests.
