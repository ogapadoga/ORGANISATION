import ts from "typescript";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { project } from "./support.mjs";
async function files(root) {
  const out = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) out.push(...(await files(path)));
    else out.push(path);
  }
  return out;
}
const controls = [];
for (const path of (await files(join(project, "src"))).filter(
  (p) => p.endsWith(".tsx") && !p.endsWith(".test.tsx"),
)) {
  const text = await readFile(path, "utf8"),
    source = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
  function visit(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source),
        attrs = {};
      for (const prop of node.attributes.properties)
        if (ts.isJsxAttribute(prop))
          attrs[prop.name.getText(source)] =
            prop.initializer?.getText(source) ?? "true";
      if (
        [
          "button",
          "input",
          "select",
          "textarea",
          "dialog",
          "canvas",
          "details",
          "form",
        ].includes(tag) ||
        Object.keys(attrs).some((a) =>
          /^on(Click|Key|Mouse|Pointer|Drag|Wheel|Drop|ContextMenu)/.test(a),
        )
      ) {
        const line = source.getLineAndCharacterOfPosition(node.pos).line + 1;
        controls.push({
          file: relative(project, path).replaceAll("\\", "/"),
          line,
          tag,
          attributes: attrs,
          text: node.parent?.getText(source).replace(/\s+/g, " ").slice(0, 500),
        });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
const commands = [];
for (const path of (await files(join(project, "src-tauri", "src"))).filter(
  (p) => p.endsWith(".rs"),
)) {
  const text = await readFile(path, "utf8");
  for (const match of text.matchAll(
    /#\[tauri::command\]\s*pub\s+(?:async\s+)?fn\s+(\w+)/g,
  ))
    commands.push({
      name: match[1],
      file: relative(project, path).replaceAll("\\", "/"),
      line: text.slice(0, match.index).split("\n").length,
    });
}
const destination = join(project, "quality-reports", "stress-48h");
await mkdir(destination, { recursive: true });
await writeFile(
  join(destination, "feature-inventory.json"),
  JSON.stringify(
    { generatedAt: new Date().toISOString(), controls, commands },
    null,
    2,
  ),
);
const rows = controls
  .map(
    (c) =>
      `| ${c.file}:${c.line} | ${c.tag} | ${(c.attributes["aria-label"] ?? c.attributes.title ?? c.attributes.role ?? c.text).replaceAll("|", "/").slice(0, 180)} |`,
  )
  .join("\n");
await writeFile(
  join(destination, "CONTROL_INVENTORY.md"),
  `# Static interactive-control inventory\n\n${controls.length} JSX controls/interaction surfaces; ${commands.length} native commands. This is an exhaustive static discovery aid, including dynamic labels/containers. It is not a claim that every discovered branch has executed. Runtime evidence is recorded separately in the test matrix and campaign logs.\n\n| Source | Surface | Label or expression |\n| --- | --- | --- |\n${rows}\n\n## Native command entry points\n\n${commands.map((c) => `- ${c.name} — ${c.file}:${c.line}`).join("\n")}\n`,
);
console.log(
  JSON.stringify({
    controls: controls.length,
    nativeCommands: commands.length,
    destination,
  }),
);
