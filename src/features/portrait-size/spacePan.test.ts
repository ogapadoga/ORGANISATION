import { expect, it, vi } from "vitest";
import { startSpacePan } from "./spacePan";

it("holds Space to move the outer canvas at original zoom, leaves columns untouched and releases card interaction", () => {
  vi.useFakeTimers();
  const gallery = document.createElement("main");
  const scroller = document.createElement("div");
  scroller.className = "section-scroll";
  const card = document.createElement("article");
  scroller.append(card);
  const firstSection = document.createElement("section");
  firstSection.className = "section";
  firstSection.append(scroller);
  const secondSection = document.createElement("section");
  secondSection.className = "section";
  const secondScroller = document.createElement("div");
  secondScroller.className = "section-scroll";
  secondSection.append(secondScroller);
  gallery.append(firstSection, secondSection);
  document.body.append(gallery);
  const stop = startSpacePan(gallery);
  let clicks = 0;
  card.addEventListener("click", () => {
    clicks += 1;
  });
  gallery.dispatchEvent(new PointerEvent("pointerenter"));
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
  );
  expect(gallery.classList.contains("is-space-pan")).toBe(true);
  scroller.scrollLeft = 200;
  scroller.scrollTop = 300;
  secondScroller.scrollLeft = 40;
  secondScroller.scrollTop = 50;
  gallery.scrollLeft = 500;
  gallery.scrollTop = 600;
  card.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 150,
      clientY: 150,
    }),
  );
  expect(gallery.classList.contains("is-space-dragging")).toBe(true);
  window.dispatchEvent(
    new PointerEvent("pointermove", { clientX: 100, clientY: 80 }),
  );
  expect(gallery.scrollLeft).toBe(550);
  expect(gallery.scrollTop).toBe(670);
  expect(scroller.scrollLeft).toBe(200);
  expect(scroller.scrollTop).toBe(300);
  expect(secondScroller.scrollLeft).toBe(40);
  expect(secondScroller.scrollTop).toBe(50);
  window.dispatchEvent(new PointerEvent("pointerup"));
  card.click();
  expect(clicks).toBe(0);
  document.dispatchEvent(
    new KeyboardEvent("keyup", { key: " ", bubbles: true }),
  );
  vi.runAllTimers();
  expect(gallery.classList.contains("is-space-pan")).toBe(false);
  expect(gallery.classList.contains("is-space-dragging")).toBe(false);
  card.click();
  expect(clicks).toBe(1);
  stop();
  gallery.remove();
  vi.useRealTimers();
});

it("drags the enlarged gallery canvas instead of any portrait's own viewport", () => {
  const gallery = document.createElement("main");
  gallery.className = "zoom-canvas";
  const section = document.createElement("section");
  section.className = "section";
  const scroller = document.createElement("div");
  scroller.className = "section-scroll";
  const photo = document.createElement("div");
  scroller.append(photo);
  section.append(scroller);
  gallery.append(section);
  document.body.append(gallery);
  const stop = startSpacePan(gallery);
  gallery.scrollLeft = 200;
  gallery.scrollTop = 300;
  gallery.dispatchEvent(new PointerEvent("pointerenter"));
  document.dispatchEvent(
    new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
  );
  photo.dispatchEvent(
    new PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      button: 0,
      clientX: 150,
      clientY: 150,
    }),
  );
  window.dispatchEvent(
    new PointerEvent("pointermove", { clientX: 100, clientY: 80 }),
  );
  expect(gallery.scrollLeft).toBe(250);
  expect(gallery.scrollTop).toBe(370);
  expect(scroller.scrollLeft).toBe(0);
  expect(scroller.scrollTop).toBe(0);
  window.dispatchEvent(new PointerEvent("pointerup"));
  document.dispatchEvent(
    new KeyboardEvent("keyup", { key: " ", bubbles: true }),
  );
  stop();
  gallery.remove();
});

it("does not take Space from an editable input", () => {
  const gallery = document.createElement("main");
  const input = document.createElement("input");
  gallery.append(input);
  document.body.append(gallery);
  const stop = startSpacePan(gallery);
  gallery.dispatchEvent(new PointerEvent("pointerenter"));
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }),
  );
  expect(gallery.classList.contains("is-space-pan")).toBe(false);
  stop();
  gallery.remove();
});
