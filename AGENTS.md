# ORGANISATION-V3

Treat `C:\Codex\ORGANISATION` and `C:\Codex\ORGANISATION-V2` as read-only. Work and verify in this checkout. Use disposable fixtures under `test-data` and leave linked user folders, installed applications, shortcuts and Windows file associations outside verification.

Preserve the offline Tauri / React / Rust / SQLite workflows, including typed IPC, transactions, close barriers, media ownership, history, backup and recovery. The V3 storage identity is `com.local.organisation.v3`. The V2 release candidate is the design and workflow baseline. Use the commands in the README for current development and verification. The inherited V1 and V2 release scripts and audit documents describe earlier checkouts.

## Continue approved work without unnecessary stops

Once the user approves a plan, continue through implementation, verification, and documentation until the approved work is complete or user input is genuinely required. A milestone is a progress update, not a new approval gate.

- Report meaningful milestones without ending the task or asking whether to continue.
- Commits are checkpoints, not stopping points. When authorized to commit, make appropriate commits and continue with the remaining approved work. Plan approval alone does not authorize commits, pushes, or system changes.
- Do not require repeated authorization for work already covered by the approved scope.
- Pause when an action requires separate permission, a material design change needs agreement, or a blocker cannot be resolved within the approved scope. Ask the specific question needed to proceed.
- If one step is blocked, continue independent approved work where doing so remains useful and safe, without bypassing the blocked step's approval requirement.
- Do not present an intermediate milestone as completion while approved work remains. Finish with the outcome, verification results, and any explicitly blocked or incomplete items.

## Shared tooling (Claude Code + Codex)

- Release builds: `npm run build:portable`, `npm run build:desktop`, and `pwsh -NoProfile -File scripts/build-candidate.ps1` export through the Personal Launcher after successful packaging. This keeps the central copy aligned with the documented release commands. Use `npm run build:portable -- -SkipLauncher` for test builds. Follow the retry command printed by the build if the release cannot be promoted.
- Windows launcher: `ORGANISATION V3.lnk` uses the project ICO and the existing disposable-profile launcher. To rebuild while the standard executable is in use, set `CARGO_TARGET_DIR` to this checkout's `artifacts/portable` and `CARGO_BUILD_BUILD_DIR` to its `src-tauri/target` for the portable build process. The launcher uses the newer of the standard and side-by-side release executables so an open window can keep running.
- Package manager: npm 11.6.2 for JavaScript/TypeScript; Cargo 1.94.0 for Rust. Never substitute yarn, pnpm, bun, or another package manager. Never delete or regenerate `package-lock.json` or `src-tauri/Cargo.lock` unless the user asks. Install frontend dependencies with `npm ci`; use `--locked` for Cargo dependency-consuming commands.
- Format: `npx --no-install prettier --write <changed-files>` for changed frontend/config/documentation files (the checked scope is `src *.json *.ts index.html`). Rust: `cargo fmt --manifest-path src-tauri/Cargo.toml`; the crate currently passes `--check`, so this only rewrites the Rust files you changed. Check with `npm run format:check` and `cargo fmt --manifest-path src-tauri/Cargo.toml --check`. Do not use the broad `npm run format` script for routine edits.
- Lint: `npm run lint`; Rust: `cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`.
- Typecheck: `npm run typecheck`. The Rust Clippy command above also compiles and type-checks all Rust targets.
- Test: `npm test`; Rust: `cargo test --locked --release --manifest-path src-tauri/Cargo.toml --lib`.
- CSS audit (Prompt 10, 2026-11-16): run `node scripts/css-audit.mjs` and `node --test scripts/css-audit.test.mjs` separately before finishing CSS changes. The npm-free audit checks all `src/**/*.css` for non-reduced-motion `!important`, literal chrome colours, font sizes outside the type tokens and z-index values outside the stacking tokens. `tokens.css` owns constants; `features/tags/themes.css` retains saved content palettes and responsive user typography. Numeric zero font-size is the existing hidden-label technique. Findings return a nonzero exit code. `npm run verify` is unchanged because adding a gate requires separate user approval.
- Full check before finishing any task: `npm run verify`. It runs `npm run check` (format check, lint, typecheck, tests, build), then Rust format check, Clippy with warnings as errors, and the Rust library tests.
- Native and workflow checks: when a change touches IPC, transactions, close barriers, media ownership, history, backup or recovery, also run `npm run build:portable -- -SkipLauncher`, `npm run test:native -- src-tauri/target/release/organisation-v3.exe` and `node .tools/verify-workflow-races.mjs src-tauri/target/release/organisation-v3.exe`. They use disposable profiles under `test-data` and write reports under `evidence/stabilization`.
- Catalogue interaction checks (updated 2026-11-16 for Prompt 6): build the seeded V3 debug executable with `npx --no-install tauri build --debug --no-bundle -- --locked`, then run the eight zoom/pan/Fit/Zen scripts listed in `scripts/README-V3.md`. These scripts now verify the current checkout's debug executable and use marked V3 disposable profiles and verified WebView sessions; their former V1 executable paths and environment variables were unsafe for V3 verification. Other inherited native scripts remain historical.
- Screenshot verification: `node scripts/ui-capture.mjs src-tauri/target/release/organisation-v3.exe` captures the release WebView in both themes at 1180×720 and 1520×940. The screenshot command returns failure when it records page errors so automation can distinguish a rendered page from a successful run. Run `node scripts/native-catalogue-workspace.mjs src-tauri/target/release/organisation-v3.exe` for catalogue typography changes. It checks the requested 11px base caption size at the current zoom and the bundled Woodford Bourne PRO Bold Italic glyphs rendered by WebView2.
- Dependency advisories: `cargo audit` from `src-tauri` (cargo-audit 0.22.2). It is not part of `npm run verify` because it needs the online advisory database. On 2026-11-13, after upgrading `rusqlite` 0.40.2 -> 0.41.1 (`libsqlite3-sys` 0.39.1) for RUSTSEC-2026-0459, and updating tokio 1.53.3, rustix 1.1.6, clipboard-win 5.4.3 and yoke-derive 0.8.4, it reports no vulnerabilities and two allowed warnings: `glib` 0.18.5 (RUSTSEC-2024-0429, unsound) and `proc-macro-error` 1.0.4 (RUSTSEC-2024-0370, unmaintained). Both come only from the Linux GTK 0.18 stack required by `tauri` 2.12 and are not compiled for Windows; they need a Tauri upgrade, not a local fix. Report its result every time; never describe a skipped or failing audit as passed.
- Runtime version: Node 24.13.0 (`.nvmrc`), npm 11.6.2 (`package.json` packageManager), and Rust/Cargo 1.94.0 (`rust-toolchain.toml`); Rust edition 2021. Use these exact versions; do not silently update a runtime. npm does not enforce the Node/npm declarations, so check `node --version` and `npm --version`.
- Config sources of truth: Prettier defaults (no Prettier config file; Prettier also reads `.editorconfig`), `.editorconfig`, `eslint.config.js`, `tsconfig.json`, `vite.config.ts`, rustfmt defaults (no `rustfmt.toml`), `src-tauri/Cargo.toml`, and the runtime files above. Git has `core.autocrlf=false` and no `.gitattributes`, and the tree contains LF, CRLF and mixed-ending files, so files keep their exact bytes. `.editorconfig` deliberately sets no `end_of_line` for `[*]`, so saving an existing CRLF or mixed file does not convert it; `*.cmd`, `*.bat` and `*.ps1` use CRLF. Preserve existing line endings and do not normalize unrelated files.
- Rules: only format files you changed; do not reformat unrelated code; do not change tool configs or command behavior without updating this section and recording the reason. Preserve the other agent's working changes and check `git status` before editing. Report validation failures rather than weakening gates.
- Agent workflow: Claude Code and Codex both work directly in `F:\Main Programs\ORGANISATIONV3\Source` on `main`. Only one agent works at a time: finish, run the checks, and commit before the other agent starts. Start every task with `git status`; if there are uncommitted changes you didn't make, leave them alone, commit only your own files (stage them by name, never `git add -A` or `git add .`), and tell the user. Claude Code sessions should start in the main folder with worktree turned off. If a Claude session does use a `.claude/worktrees/*` copy for a large or risky change, its work is not in the main folder until the user approves merging it; say so when finishing.
- Commit authorship: end every commit message with a line naming the agent that made it, either `Agent: Claude Code` or `Agent: Codex`, so `git log` shows who did what. Keep any other trailer lines a tool adds.
- Handoff notes: when finishing a task, tell the user what changed, which checks ran with their results (PASS/FAIL/SKIPPED, never describing a skipped check as passed), and anything left unfinished. Put the same short summary in the commit message body so the next agent can read it with `git log`.
- No destructive git commands: never run `git reset --hard`, `git checkout -- .`, `git restore .`, `git clean`, `git stash`, `git push --force`, `git commit --amend`, or `git rebase` unless the user asks for that specific command. They can silently delete or rewrite the other agent's work, and both agents share one stash list.
- Shared-standard change record (2026-11-13): recorded the existing tools and formatter defaults, following the Collage Atelier V3 standard. Added `.editorconfig`, `.nvmrc`, `rust-toolchain.toml`, the `packageManager` field, the `verify` npm script, and `CLAUDE.md` containing `@AGENTS.md`. Existing npm scripts, ESLint/TypeScript/Vitest/Vite configuration, dependency versions and both lockfiles are unchanged.

## Personal Launcher release export

On this Windows workstation the release command exports the completed package to
C:\personal-launcher after its build and packaging steps succeed.

For a disposable build using a release command, set $env:PERSONAL_LAUNCHER_SKIP = "1" first.

```powershell
npm run build:portable
npm run build:desktop
```

If the update reports pending, close the app and retry the saved build.

```powershell
pwsh -NoProfile -File "C:\personal-launcher\Publish-Release.ps1" -App "ORGANISATION V3" -Retry
```
