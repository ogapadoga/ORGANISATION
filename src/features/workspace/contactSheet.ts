import { convertFileSrc } from "@tauri-apps/api/core";
import type { Portrait } from "../../types/domain";
export interface SheetCard {
  photo: boolean;
  lines: string[];
}
export interface SheetOptions {
  paper: "a4" | "letter";
  columns: number;
  rows: number;
  names: boolean;
  tags: boolean;
  quality: "standard" | "high";
  title: string;
}
export function sheetGeometry(o: SheetOptions) {
  const width =
      o.paper === "letter"
        ? o.quality === "high"
          ? 2550
          : 1275
        : o.quality === "high"
          ? 2480
          : 1240,
    height = Math.round(width * (o.paper === "a4" ? 297 / 210 : 11 / 8.5));
  const margin = Math.round(width * 0.035),
    heading = Math.round(width * 0.06),
    gap = Math.round(width * 0.013),
    caption =
      (o.names ? Math.round(width * 0.032) : 0) +
      (o.tags ? Math.round(width * 0.025) : 0);
  return {
    width,
    height,
    margin,
    heading,
    gap,
    cellWidth: (width - 2 * margin - (o.columns - 1) * gap) / o.columns,
    cellHeight: (height - 2 * margin - heading - (o.rows - 1) * gap) / o.rows,
    caption,
    perPage: o.columns * o.rows,
  };
}
async function image(path: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => {
      img.src = "";
      resolve(null);
    }, 5000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = convertFileSrc(path);
  });
}
function line(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
) {
  let value = text;
  while (value.length > 1 && ctx.measureText(value).width > width)
    value = value.slice(0, -1);
  if (value !== text) value = value.slice(0, -1) + "…";
  ctx.fillText(value, x, y, width);
}
export async function renderSheetPage(
  people: Portrait[],
  sources: Map<string, string | null>,
  tagNames: Map<string, string>,
  o: SheetOptions,
  page: number,
  total: number,
  cards?: SheetCard[],
) {
  await document.fonts.ready;
  const g = sheetGeometry(o),
    canvas = document.createElement("canvas");
  canvas.width = g.width;
  canvas.height = g.height;
  const ctx = canvas.getContext("2d");
  if (!ctx)
    throw new Error("The contact-sheet drawing surface is unavailable.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, g.width, g.height);
  ctx.fillStyle = "#233852";
  ctx.font = `${Math.round(g.width * 0.025)}px Georgia`;
  ctx.textAlign = "left";
  line(
    ctx,
    o.title,
    g.margin,
    g.margin + g.heading * 0.45,
    g.width - 2 * g.margin,
  );
  ctx.font = `${Math.round(g.width * 0.011)}px Arial`;
  ctx.textAlign = "right";
  ctx.fillText(
    `${page + 1} / ${total}`,
    g.width - g.margin,
    g.margin + g.heading * 0.45,
  );
  let missing = 0;
  for (const [i, p] of people.entries()) {
    const x = g.margin + (i % o.columns) * (g.cellWidth + g.gap),
      y =
        g.margin +
        g.heading +
        Math.floor(i / o.columns) * (g.cellHeight + g.gap),
      card = cards?.[i],
      photoHeight = card
        ? card.photo
          ? g.cellHeight -
            (card.lines.length ? 30 + (card.lines.length - 1) * 23 : 0)
          : 0
        : g.cellHeight - g.caption;
    const path = sources.get(p.id) ?? null,
      img = path && photoHeight ? await image(path) : null;
    ctx.fillStyle = "#f2f3f6";
    ctx.fillRect(x, y, g.cellWidth, photoHeight);
    if (img) {
      const ratio = Math.min(
        g.cellWidth / img.naturalWidth,
        photoHeight / img.naturalHeight,
      );
      const w = img.naturalWidth * ratio,
        h = img.naturalHeight * ratio;
      ctx.drawImage(
        img,
        x + (g.cellWidth - w) / 2,
        y + (photoHeight - h) / 2,
        w,
        h,
      );
    } else if (photoHeight) {
      missing++;
      ctx.fillStyle = "#7c8898";
      ctx.textAlign = "center";
      ctx.font = `${Math.round(g.width * 0.012)}px Arial`;
      ctx.fillText(
        "No photo",
        x + g.cellWidth / 2,
        y + photoHeight / 2,
        g.cellWidth,
      );
    }
    ctx.strokeStyle = "#171717";
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, g.cellWidth, photoHeight || g.cellHeight);
    if (card) {
      ctx.textAlign = "left";
      ctx.fillStyle = "#233852";
      ctx.font = "18px Arial";
      card.lines.forEach((text, index) =>
        ctx.fillText(
          text,
          x + 5,
          y + photoHeight + 24 + index * 23,
          g.cellWidth - 10,
        ),
      );
      continue;
    }
    ctx.textAlign = "center";
    ctx.fillStyle = "#233852";
    if (o.names) {
      ctx.font = `bold italic ${Math.round(g.width * 0.012)}px "Woodford Bourne PRO", Arial`;
      line(
        ctx,
        p.displayName,
        x + g.cellWidth / 2,
        y + photoHeight + g.width * 0.018,
        g.cellWidth,
      );
    }
    if (o.tags) {
      ctx.font = `${Math.round(g.width * 0.009)}px Arial`;
      line(
        ctx,
        (p.tagIds ?? [])
          .map((id) => tagNames.get(id))
          .filter(Boolean)
          .join(" · "),
        x + g.cellWidth / 2,
        y + photoHeight + (o.names ? g.width * 0.035 : g.width * 0.017),
        g.cellWidth,
      );
    }
  }
  return { canvas, missing };
}
export function encodePage(
  canvas: HTMLCanvasElement,
  format: "pdf" | "png",
): Promise<number[]> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Unable to encode the contact-sheet page."));
          return;
        }
        void blob
          .arrayBuffer()
          .then(
            (buffer) => resolve(Array.from(new Uint8Array(buffer))),
            reject,
          );
      },
      format === "pdf" ? "image/jpeg" : "image/png",
      0.92,
    ),
  );
}
