// Build-time asset preparation only. The desktop application never calls this service.
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
const root = resolve("demo/portraits");
await mkdir(root, { recursive: true });
const first = [
  "Amelia",
  "Clara",
  "Elena",
  "Freya",
  "Isla",
  "Juliet",
  "Lena",
  "Mila",
  "Nora",
  "Sofia",
  "Alice",
  "Audrey",
  "Camille",
  "Daphne",
  "Eva",
  "Flora",
  "Grace",
  "Hazel",
  "Iris",
  "Jade",
  "Kaia",
  "Lila",
  "Maeve",
  "Naomi",
  "Olive",
  "Pearl",
  "Quinn",
  "Romy",
  "Stella",
  "Thea",
  "Vera",
  "Willa",
  "Zara",
  "Adeline",
  "Beatrice",
  "Celia",
  "Daisy",
  "Emilia",
  "Faye",
  "Gemma",
  "Helena",
  "Imogen",
  "Josie",
  "Keira",
  "Lucia",
  "Margot",
  "Nina",
  "Opal",
  "Poppy",
  "Rosalie",
  "Sadie",
  "Tessa",
  "Valerie",
  "Willow",
  "Yara",
  "Anya",
  "Bella",
  "Cleo",
  "Della",
  "Esme",
  "Fiona",
  "Greta",
  "Hana",
  "Ines",
  "June",
  "Kira",
  "Leonie",
  "Mabel",
  "Noelle",
  "Odette",
  "Paige",
  "Rhea",
  "Sylvie",
  "Talia",
  "Violet",
  "Wren",
  "Zoe",
  "Adele",
  "Blair",
  "Cora",
  "Dahlia",
  "Eden",
  "Frances",
  "Giselle",
  "Holly",
  "Ivy",
  "Joelle",
  "Kelsey",
  "Laurel",
  "Maren",
  "Nell",
  "Orla",
  "Phoebe",
  "Reina",
  "Serena",
  "Tess",
  "Una",
  "Vivian",
  "Wendy",
  "Zella",
];
const last = [
  "Hart",
  "Vale",
  "Reed",
  "Lane",
  "Rose",
  "Blake",
  "Wells",
  "Grey",
  "Brooks",
  "West",
  "Ellis",
  "Quinn",
  "Hayes",
  "Bell",
  "Wren",
  "Hale",
  "Scott",
  "Frost",
  "Dove",
  "Moss",
];
const records = first.map((name, i) => ({
  key: `organisation-demo-v1-${String(i + 1).padStart(3, "0")}`,
  displayName: `${name} ${last[(i * 7 + Math.floor(i / 20)) % last.length]}`,
  sectionId: ["blush", "powder", "cream"][i % 3],
  thumbnail: `portraits/${String(i + 1).padStart(3, "0")}.jpg`,
  source: `https://randomuser.me/api/portraits/women/${i}.jpg`,
}));
let next = 0;
async function worker() {
  while (next < records.length) {
    const row = records[next++];
    const target = join(root, row.thumbnail.split("/").at(-1));
    try {
      const existing = await readFile(target);
      if (existing[0] === 255 && existing[1] === 216) continue;
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    const response = await fetch(row.source, {
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok)
      throw new Error(`Unable to download ${row.key}: HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes[0] !== 255 || bytes[1] !== 216)
      throw new Error(`Invalid JPEG for ${row.key}`);
    await writeFile(target, bytes, { flag: "wx" });
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
await writeFile(
  resolve("demo/manifest.json"),
  JSON.stringify(records, null, 2) + "\n",
);
console.log(`Prepared ${records.length} local portrait placeholders.`);
