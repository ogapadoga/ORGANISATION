import { readdir, readFile } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Lexical declaration scan: comments, quoted strings and parentheses cannot
// terminate a declaration. No npm packages or browser are required.
export function auditCss(css, file = "fixture.css") {
  const findings = [],
    stack = [];
  let buffer = "",
    quote = "",
    comment = false,
    depth = 0,
    line = 1,
    startLine = 1;
  let important = 0,
    reducedMotionImportant = 0;
  const palette = /(?:^|\/)(?:tokens|themes)\.css$/.test(file);
  function declaration() {
    const match = buffer.trim().match(/^([\w-]+)\s*:\s*([\s\S]+)$/);
    if (!match) return;
    const [, property, value] = match;
    const report = (kind) =>
      findings.push({
        file,
        line: startLine,
        kind,
        property,
        value: value.trim(),
      });
    if (/!important\b/i.test(value)) {
      important++;
      if (
        stack.some((s) =>
          /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(s),
        )
      )
        reducedMotionImportant++;
      else report("important");
    }
    if (!palette && /#[\da-f]{3,8}\b/i.test(value)) report("raw-hex");
    if (!palette && /(?:rgba?|hsla?)\(/i.test(value))
      report("raw-colour-function");
    if (
      !palette &&
      /^(?:color|background(?:-color)?|border(?:-color)?)$/.test(property) &&
      /(?<![\w-])(?:white|black)(?![\w-])/.test(value)
    )
      report("raw-named-colour");
    if (!palette && /^(font|font-size)$/.test(property)) {
      if (
        [...value.matchAll(/var\(--type-(\d+)\)/g)].some(
          (m) => ![11, 12, 13, 14, 16, 20, 28, 40].includes(Number(m[1])),
        )
      )
        report("font-token-off-scale");
      if (/\d+(?:\.\d+)?px\b/.test(value)) report("font-size-outside-tokens");
      if (
        property === "font-size" &&
        !/^(?:0|inherit|initial|unset)$/.test(value.trim()) &&
        !/var\(--(?:type-|tag-)/.test(value)
      )
        report("font-size-off-scale");
    }
    if (
      property === "z-index" &&
      !/^(?:var\(--z-[\w-]+\)|auto|inherit|unset)$/.test(value.trim())
    )
      report("z-index-off-scale");
  }
  for (let i = 0; i < css.length; i++) {
    const c = css[i],
      next = css[i + 1];
    if (c === "\n") line++;
    if (comment) {
      if (c === "*" && next === "/") {
        comment = false;
        i++;
      }
      continue;
    }
    if (quote) {
      buffer += c;
      if (c === "\\") buffer += css[++i] ?? "";
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && next === "*") {
      comment = true;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      buffer += c;
      continue;
    }
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (!depth && c === "{") {
      stack.push(buffer.trim());
      buffer = "";
      startLine = line;
    } else if (!depth && (c === ";" || c === "}")) {
      declaration();
      buffer = "";
      startLine = line;
      if (c === "}") stack.pop();
    } else {
      if (!buffer.trim() && !/\s/.test(c)) startLine = line;
      buffer += c;
    }
  }
  return { important, reducedMotionImportant, findings };
}
async function files(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((e) =>
        e.isDirectory()
          ? files(resolve(directory, e.name))
          : resolve(directory, e.name),
      ),
    )
  ).flat();
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const root = resolve(process.argv[2] ?? "src"),
    results = [];
  for (const file of (await files(root))
    .filter((f) => f.endsWith(".css"))
    .sort())
    results.push(
      auditCss(
        await readFile(file, "utf8"),
        relative(process.cwd(), file).replaceAll("\\", "/"),
      ),
    );
  const findings = results.flatMap((r) => r.findings);
  const report = {
    status: findings.length ? "FAIL" : "PASS",
    files: results.length,
    important: results.reduce((n, r) => n + r.important, 0),
    reducedMotionImportant: results.reduce(
      (n, r) => n + r.reducedMotionImportant,
      0,
    ),
    findings,
  };
  console.log(JSON.stringify(report, null, 2));
  if (findings.length) process.exitCode = 1;
}
