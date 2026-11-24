import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Portrait } from "../../types/domain";
import { rangeSelection, useSelection } from "./useSelection";
it("range selection follows the current order, supports reversed ranges and preserves an appended selection", () => {
  const order = ["a", "b", "c", "d"];
  expect([...rangeSelection(order, "d", "b", new Set(["a"]), false)]).toEqual([
    "b",
    "c",
    "d",
  ]);
  expect([...rangeSelection(order, "b", "c", new Set(["a"]), true)]).toEqual([
    "a",
    "b",
    "c",
  ]);
  expect([...rangeSelection(order, "gone", "b", new Set(), false)]).toEqual([
    "b",
  ]);
});
const people = ["a", "b", "c"].map((id) => ({ id }) as Portrait);
function Harness() {
  const { controller: s, overlay } = useSelection(people, ["a", "b", "c"]);
  return (
    <>
      <button onClick={() => s.setEnabled(true)}>Select mode</button>
      <button onClick={() => s.select("a")}>Select A</button>
      <button onClick={() => s.setEnabled(false)}>Done</button>
      <button onClick={() => s.select("c", { shiftKey: true })}>
        Range to C
      </button>
      <output>{[...s.ids].sort().join(",")}</output>
      <main
        className="catalogue"
        tabIndex={0}
        data-enabled={s.enabled}
        data-explicit={s.explicit}
        onPointerDownCapture={s.start}
      >
        {people.map((p) => (
          <article data-portrait-id={p.id} key={p.id}>
            {p.id}
          </article>
        ))}
      </main>
      {overlay}
    </>
  );
}
it("toggles selection and Shift selects the full range", () => {
  render(<Harness />);
  fireEvent.click(screen.getByText("Select A"));
  fireEvent.click(screen.getByText("Range to C"));
  expect(screen.getByRole("status")).toHaveTextContent("a,b,c");
});
it("box-selects intersecting visible cards and leaves hand panning in control with Space", () => {
  render(<Harness />);
  fireEvent.click(screen.getByText("Select mode"));
  const gallery = screen.getByRole("main");
  Object.defineProperties(gallery, {
    clientWidth: { value: 500 },
    clientHeight: { value: 400 },
  });
  gallery.getBoundingClientRect = () => new DOMRect(0, 0, 500, 400);
  gallery.querySelectorAll("article").forEach((card, i) => {
    card.getBoundingClientRect = () => new DOMRect(20 + i * 110, 20, 90, 120);
  });
  fireEvent.pointerDown(gallery, {
    button: 0,
    pointerId: 1,
    clientX: 5,
    clientY: 5,
  });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 210, clientY: 145 });
  expect(screen.getByRole("status")).toHaveTextContent("a,b");
  fireEvent.pointerUp(window, { pointerId: 1 });
  gallery.classList.add("is-space-pan");
  fireEvent.pointerDown(gallery, {
    button: 0,
    pointerId: 2,
    clientX: 0,
    clientY: 0,
  });
  fireEvent.pointerMove(window, { pointerId: 2, clientX: 500, clientY: 400 });
  expect(screen.getByRole("status")).toHaveTextContent("a,b");
});

function layout() {
  const gallery = screen.getByRole("main");
  Object.defineProperties(gallery, {
    clientWidth: { value: 500 },
    clientHeight: { value: 400 },
  });
  gallery.getBoundingClientRect = () => new DOMRect(0, 0, 500, 400);
  gallery.querySelectorAll("article").forEach((card, i) => {
    card.getBoundingClientRect = () => new DOMRect(20 + i * 110, 20, 90, 120);
  });
  return gallery;
}
it("starts box selection on empty canvas without enabling a tool first, and Escape clears it", () => {
  render(<Harness />);
  const gallery = layout();
  fireEvent.pointerDown(gallery, {
    button: 0,
    pointerId: 1,
    clientX: 5,
    clientY: 5,
  });
  fireEvent.pointerMove(window, { pointerId: 1, clientX: 210, clientY: 145 });
  expect(screen.getByRole("status")).toHaveTextContent("a,b");
  fireEvent.pointerUp(window, { pointerId: 1 });
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
});
it("appends a Ctrl marquee and restores the original selection on cancellation", () => {
  render(<Harness />);
  const gallery = layout();
  fireEvent.click(screen.getByText("Select A"));
  fireEvent.pointerDown(gallery, {
    button: 0,
    pointerId: 2,
    clientX: 225,
    clientY: 5,
    ctrlKey: true,
  });
  fireEvent.pointerMove(window, { pointerId: 2, clientX: 325, clientY: 145 });
  expect(screen.getByRole("status")).toHaveTextContent("a,c");
  fireEvent.pointerCancel(window, { pointerId: 2 });
  expect(screen.getByRole("status")).toHaveTextContent("a");
});
it("leaves selected cards available for group dragging and excludes zoom tool/scrollbars", () => {
  render(<Harness />);
  const gallery = layout();
  fireEvent.click(screen.getByText("Select A"));
  for (const target of [gallery.querySelector("article")!, gallery]) {
    if (target === gallery) gallery.classList.add("is-zoom-tool");
    fireEvent.pointerDown(target, {
      button: 0,
      pointerId: 3,
      clientX: 30,
      clientY: 30,
    });
    fireEvent.pointerMove(window, { pointerId: 3, clientX: 330, clientY: 145 });
    expect(screen.getByRole("status")).toHaveTextContent(/^a$/);
    fireEvent.pointerUp(window, { pointerId: 3 });
  }
  gallery.classList.remove("is-zoom-tool");
  fireEvent.pointerDown(gallery, {
    button: 0,
    pointerId: 4,
    clientX: 505,
    clientY: 20,
  });
  fireEvent.pointerMove(window, { pointerId: 4, clientX: 100, clientY: 145 });
  expect(screen.getByRole("status")).toHaveTextContent(/^a$/);
});

it("never leaves selection on after an empty box or after the last portrait is deselected", () => {
  render(<Harness />);
  const gallery = layout();
  // A short drag in a gap between cards selects nothing.
  fireEvent.pointerDown(gallery, {
    button: 0,
    pointerId: 5,
    clientX: 112,
    clientY: 300,
  });
  fireEvent.pointerMove(window, { pointerId: 5, clientX: 118, clientY: 305 });
  fireEvent.pointerUp(window, { pointerId: 5 });
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(gallery.dataset.enabled).toBe("false");
  fireEvent.click(screen.getByText("Select A"));
  expect(gallery.dataset.enabled).toBe("true");
  fireEvent.click(screen.getByText("Select A"));
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(gallery.dataset.enabled).toBe("false");
});
it("lets an unselected card be dragged during a click selection but box-selects in Select mode", () => {
  render(<Harness />);
  const gallery = layout();
  fireEvent.click(screen.getByText("Select A"));
  const cardB = gallery.querySelectorAll("article")[1];
  const pressB = (pointerId: number) => {
    fireEvent.pointerDown(cardB, {
      button: 0,
      pointerId,
      clientX: 150,
      clientY: 60,
    });
    fireEvent.pointerMove(window, { pointerId, clientX: 330, clientY: 145 });
    fireEvent.pointerUp(window, { pointerId });
  };
  pressB(6);
  expect(screen.getByRole("status")).toHaveTextContent(/^a$/);
  expect(gallery.dataset.explicit).toBe("false");
  fireEvent.click(screen.getByText("Select mode"));
  pressB(7);
  expect(screen.getByRole("status")).toHaveTextContent("b,c");
  fireEvent.click(screen.getByText("Done"));
  expect(screen.getByRole("status")).toBeEmptyDOMElement();
  expect(gallery.dataset.enabled).toBe("false");
});
