import { afterEach, expect, it, vi } from "vitest";
import { readPortraitFont, portraitFont, MAX_FONT_BYTES } from "./portraitFont";
afterEach(() => vi.unstubAllGlobals());
function file(
  name: string,
  bytes = new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
) {
  return {
    name,
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer,
  } as File;
}
it("accepts TTF and OTF and preserves bytes for offline reload", async () => {
  vi.stubGlobal(
    "FontFace",
    class {
      load() {
        return Promise.resolve(this);
      }
    },
  );
  for (const name of ["Local.ttf", "LOCAL.OTF"]) {
    const saved = await readPortraitFont(file(name));
    expect(saved.name).toBe(name);
    expect(atob(saved.data).length).toBe(12);
    expect(portraitFont(saved)).toEqual(saved);
  }
});
it("rejects wrong extensions, oversized and corrupt fonts", async () => {
  await expect(readPortraitFont(file("bad.woff"))).rejects.toThrow(
    "TTF or OTF",
  );
  await expect(
    readPortraitFont({ name: "big.ttf", size: MAX_FONT_BYTES + 1 } as File),
  ).rejects.toThrow("5 MB");
  await expect(
    readPortraitFont(file("bad.ttf", new Uint8Array(12))),
  ).rejects.toThrow("valid");
  vi.stubGlobal(
    "FontFace",
    class {
      load() {
        return Promise.reject(new Error("bad font"));
      }
    },
  );
  await expect(readPortraitFont(file("bad.otf"))).rejects.toThrow(
    "could not be loaded",
  );
  expect(portraitFont(null)).toBeNull();
});
