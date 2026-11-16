import { describe, expect, it, vi } from "vitest";
import { sectionStyle } from "../features/customise/appearance";

// CSS imports are disabled in this suite; read the production file itself.
const { readFileSync } = await vi.importActual<{
  readFileSync(path: string, encoding: "utf8"): string;
}>("node:fs");
const css = readFileSync("src/styles/tokens.css", "utf8");

function declarations(selector: string) {
  const block = css
    .slice(css.indexOf(selector) + selector.length)
    .match(/^\s*\{([^}]+)\}/);
  expect(block, `Missing ${selector}`).not.toBeNull();
  return Object.fromEntries(
    [...block![1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [
      m[1],
      m[2].trim(),
    ]),
  );
}
const light = declarations(":root");
const dark = { ...light, ...declarations(':root[data-ui-theme="dark"]') };

it("does not let legacy stylesheet layers redeclare interface colour aliases", () => {
  for (const file of ["v2.css", "minimal-ui.css", "editorial-gallery.css"]) {
    expect(readFileSync(`src/styles/${file}`, "utf8"), file).not.toMatch(
      /--(?:v2-[\w-]+|ui-[\w-]+|bg-[\w-]+|text-[\w-]+|org-(?:background|ink|muted-ink|gold|fine-border))\s*:/,
    );
  }
});

it("keeps named note colours and fullscreen viewing independent of interface tokens", () => {
  const notes = readFileSync("src/features/keep-notes/notes.css", "utf8");
  expect(notes).not.toContain('[data-ui-theme="dark"]');
  for (const colour of [
    "#f2dce4",
    "#f7dfce",
    "#f6ecc0",
    "#dcebdc",
    "#dce8f3",
    "#e7def2",
    "#e6e3e4",
  ]) {
    expect(css).toContain(colour);
    expect(
      Object.entries(light).some(
        ([name, value]) =>
          name.startsWith("--content-note-") && value === colour,
      ),
    ).toBe(true);
  }
  expect(light["--media-black"]).toBe("#000");
  expect(dark["--media-black"]).toBe(light["--media-black"]);
  expect(notes).toContain("var(--content-note-rose)");
  const review = readFileSync("src/features/review/review.css", "utf8");
  expect(review).toMatch(
    /dialog\.portrait-review\.review-cinema\s*\{[^}]*background:\s*var\(--media-black\);/,
  );
  expect(review).toMatch(
    /\.review-cinema \.review-stage\s*\{[^}]*background:\s*var\(--media-black\);/,
  );
  expect(resolveToken(light, "--content-folder-cue")).toBe(
    resolveToken(dark, "--content-folder-cue"),
  );
});

function resolveToken(tokens: Record<string, string>, name: string): string {
  const value = tokens[name];
  expect(value, `Undefined ${name}`).toBeDefined();
  const alias = /^var\((--[\w-]+)\)$/.exec(value);
  return alias ? resolveToken(tokens, alias[1]) : value;
}
function luminance(hex: string) {
  expect(hex).toMatch(/^#[\da-f]{6}$/i);
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = rgb.map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  );
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}
function contrast(a: string, b: string) {
  const [first, second] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (first + 0.05) / (second + 0.05);
}

it("keeps text and editing cues readable on saved section colours without tinting them", () => {
  for (const colour of [
    "#FAE0EE",
    "#E3EBF1",
    "#F5EEDB",
    "#112233",
    "#777777",
    "#ffffff",
    "#000000",
  ]) {
    const style = sectionStyle(colour, true) as Record<string, string>;
    expect(style.background).toBe(colour);
    for (const key of [
      "--section-ink",
      "--section-muted",
      "--section-edit-ink",
    ]) {
      expect(
        contrast(style[key], colour),
        `${key} on ${colour}`,
      ).toBeGreaterThanOrEqual(4.5);
    }
  }
});

for (const [theme, tokens] of Object.entries({ light, dark })) {
  describe(`${theme} semantic contrast`, () => {
    const surfaces = [
      "canvas",
      "app",
      "panel",
      "raised",
      "rail",
      "overlay",
      "hover",
      "selected",
    ];
    it("keeps normal, muted, subtle and status text at 4.5:1 on interface surfaces", () => {
      for (const ink of [
        "ink",
        "ink-muted",
        "ink-subtle",
        "danger",
        "success",
        "warning",
      ]) {
        for (const surface of surfaces) {
          expect(
            contrast(
              resolveToken(tokens, `--${ink}`),
              resolveToken(tokens, `--${surface}`),
            ),
            `${ink} on ${surface}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
    it("keeps UI boundaries and focus rings at 3:1", () => {
      for (const line of ["line", "line-strong", "focus-ring"]) {
        for (const surface of surfaces) {
          expect(
            contrast(
              resolveToken(tokens, `--${line}`),
              resolveToken(tokens, `--${surface}`),
            ),
            `${line} on ${surface}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    });
    it("pairs filled accent and destructive controls with readable text", () => {
      for (const role of ["accent", "danger"]) {
        expect(
          contrast(
            resolveToken(tokens, `--${role}-ink`),
            resolveToken(tokens, `--${role}`),
          ),
          role,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
    it("resolves legacy colour families to the current semantic palette", () => {
      for (const [alias, semantic] of Object.entries({
        "v2-paper": "app",
        "v2-ink": "ink",
        "v2-panel": "panel",
        "org-background": "app",
        "org-ink": "ink",
        "org-muted-ink": "ink-muted",
        "ui-text": "ink",
        "ui-panel": "panel",
        "ui-border": "line",
        "bg-app": "app",
        "bg-sidebar": "rail",
        "text-primary": "ink",
        "text-secondary": "ink-muted",
      })) {
        expect(tokens[`--${alias}`]).toBe(`var(--${semantic})`);
        expect(resolveToken(tokens, `--${alias}`)).toBe(
          tokens[`--${semantic}`],
        );
      }
    });
  });
}
