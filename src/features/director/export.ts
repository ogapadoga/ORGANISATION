import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import type { Portrait } from "../../types/domain";
import { loadPhoto } from "../thumbnail/service";
import { runWorkspaceTask } from "../workspace/pending";
import { bounds, lineEnds, type Board } from "./model";
function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  width: number,
  lineHeight: number,
  maxLines: number,
) {
  let line = "",
    row = 0;
  for (const word of value.replaceAll("\n", " \n ").split(" ")) {
    if (
      word === "\n" ||
      (line && ctx.measureText(line + " " + word).width > width)
    ) {
      ctx.fillText(line, x, y + row * lineHeight, width);
      line = "";
      if (++row >= maxLines) return;
    }
    if (word !== "\n") line += (line ? " " : "") + word;
  }
  if (row < maxLines) ctx.fillText(line, x, y + row * lineHeight, width);
}
export async function renderBoard(
  board: Board,
  people: Portrait[],
  pdf = false,
) {
  await document.fonts.ready;
  const b = bounds(board.nodes),
    canvas = document.createElement("canvas");
  canvas.width = pdf
    ? 2480
    : Math.round(4000 * Math.min(1, (b.w + 100) / (b.h + 100)));
  canvas.height = pdf
    ? 3508
    : Math.round(4000 * Math.min(1, (b.h + 100) / (b.w + 100)));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Board export drawing surface is unavailable.");
  ctx.fillStyle = board.background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const scale = Math.min(
    (canvas.width - 100) / (b.w + 60),
    (canvas.height - 180) / (b.h + 60),
  );
  ctx.fillStyle = "#352D28";
  ctx.font = "36px Georgia";
  ctx.fillText(board.name, 50, 60, canvas.width - 100);
  ctx.translate(
    (canvas.width - b.w * scale) / 2 - b.x * scale,
    110 + (canvas.height - 160 - b.h * scale) / 2 - b.y * scale,
  );
  ctx.scale(scale, scale);
  const map = new Map(people.map((p) => [p.id, p]));
  for (const edge of board.edges) {
    const a = board.nodes.find((n) => n.id === edge.from),
      z = board.nodes.find((n) => n.id === edge.to);
    if (!a || !z) continue;
    const e = lineEnds(a, z);
    ctx.strokeStyle = "#7D6956";
    ctx.fillStyle = "#7D6956";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(e.x1, e.y1);
    ctx.lineTo(e.x2, e.y2);
    ctx.stroke();
    const angle = Math.atan2(e.y2 - e.y1, e.x2 - e.x1);
    ctx.beginPath();
    ctx.moveTo(e.x2, e.y2);
    ctx.lineTo(
      e.x2 - 12 * Math.cos(angle - 0.4),
      e.y2 - 12 * Math.sin(angle - 0.4),
    );
    ctx.lineTo(
      e.x2 - 12 * Math.cos(angle + 0.4),
      e.y2 - 12 * Math.sin(angle + 0.4),
    );
    ctx.closePath();
    ctx.fill();
    ctx.font = "14px Arial";
    ctx.textAlign = "center";
    ctx.textAlign = "left";
  }
  let missing = 0;
  for (const node of [
    ...board.nodes.filter((n) => n.kind === "group"),
    ...board.nodes.filter((n) => n.kind !== "group"),
  ]) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(node.x, node.y, node.w, node.h);
    ctx.clip();
    ctx.fillStyle =
      node.kind === "group"
        ? node.color + "38"
        : node.kind === "note" || node.kind === "swatch"
          ? node.color
          : "#FFFDFC";
    ctx.fillRect(node.x, node.y, node.w, node.h);
    ctx.strokeStyle = node.kind === "group" ? "#91806E" : "#D3C7BA";
    ctx.strokeRect(node.x, node.y, node.w, node.h);
    const person = node.portraitId ? map.get(node.portraitId) : undefined;
    let top = node.y + 24;
    if (node.kind === "portrait" || node.kind === "image") {
      const path =
          node.kind === "portrait" ? person?.thumbnailPath : node.source_path,
        area = node.h - 68;
      const img = path ? await loadPhoto(path).catch(() => null) : null;
      if (img) {
        const ratio = Math.min(
          node.w / img.naturalWidth,
          area / img.naturalHeight,
        );
        ctx.drawImage(
          img,
          node.x + (node.w - img.naturalWidth * ratio) / 2,
          node.y + (area - img.naturalHeight * ratio) / 2,
          img.naturalWidth * ratio,
          img.naturalHeight * ratio,
        );
        img.src = "";
      } else {
        missing++;
        ctx.fillStyle = "#6B5D51";
        ctx.font = "14px Arial";
        ctx.fillText("Image unavailable", node.x + 8, node.y + 30, node.w - 16);
      }
      top = node.y + area + 22;
    }
    ctx.fillStyle = "#352D28";
    ctx.font =
      node.kind === "portrait"
        ? 'bold italic 18px "Woodford Bourne PRO"'
        : "bold 18px Arial";
    text(
      ctx,
      node.kind === "portrait"
        ? (person?.displayName ?? "Portrait unavailable")
        : node.title,
      node.x + 12,
      top,
      node.w - 24,
      22,
      2,
    );
    if (node.kind === "portrait" && node.title) top += 22;
    ctx.font = "15px Arial";
    text(
      ctx,
      (node.kind === "portrait" ? node.title + "\n" : "") + node.body,
      node.x + 12,
      top + 28,
      node.w - 24,
      20,
      Math.max(0, Math.floor((node.y + node.h - top - 28) / 20)),
    );
    ctx.restore();
  }
  for (const edge of board.edges.filter((edge) => edge.label)) {
    const a = board.nodes.find((node) => node.id === edge.from),
      b = board.nodes.find((node) => node.id === edge.to);
    if (!a || !b) continue;
    const e = lineEnds(a, b),
      x = (e.x1 + e.x2) / 2,
      y = (e.y1 + e.y2) / 2 - 18;
    ctx.font = "14px Arial";
    const width = Math.min(310, ctx.measureText(edge.label).width + 16);
    ctx.fillStyle = "#FFFDFC";
    ctx.fillRect(x - width / 2, y - 12, width, 24);
    ctx.strokeStyle = "#CFC3B4";
    ctx.lineWidth = 1;
    ctx.strokeRect(x - width / 2, y - 12, width, 24);
    ctx.textAlign = "center";
    ctx.fillStyle = "#352D28";
    ctx.fillText(edge.label, x, y + 5, width - 12);
    ctx.textAlign = "left";
  }
  return { canvas, missing };
}
export async function exportBoard(
  board: Board,
  people: Portrait[],
  format: "png" | "pdf",
) {
  const destination = await save({
    defaultPath: `${board.name.replace(/[<>:"/\\|?*]/g, "_")}.${format}`,
    filters: [{ name: format.toUpperCase(), extensions: [format] }],
  });
  if (!destination) return null;
  return runWorkspaceTask(async () => {
    const { canvas, missing } = await renderBoard(
      board,
      people,
      format === "pdf",
    );
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (v) =>
          v ? resolve(v) : reject(new Error("Unable to encode this board.")),
        format === "pdf" ? "image/jpeg" : "image/png",
        0.94,
      ),
    );
    if (blob.size > 50 * 1024 * 1024)
      throw new Error(
        "This export exceeds 50 MB. Reduce the board content first.",
      );
    await invoke("export_contact_sheet", {
      input: {
        path: destination.toLowerCase().endsWith(`.${format}`)
          ? destination
          : `${destination}.${format}`,
        format,
        paper: "a4",
        pages: [Array.from(new Uint8Array(await blob.arrayBuffer()))],
      },
    });
    return missing;
  });
}
