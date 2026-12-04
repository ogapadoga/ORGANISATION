import { useRef, useState } from "react";
import { act, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { useCtrlWheelSize } from "./useCtrlWheelSize";

function Page({ start }: { start: number }) {
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState(start);
  useCtrlWheelSize(ref, size, setSize, { min: 72, max: 240 });
  return (
    <main ref={ref}>
      <div data-testid="photo">{size}</div>
    </main>
  );
}

const wheel = (target: Element, deltaY: number, ctrlKey = true) => {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    ctrlKey,
    deltaY,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};

it("zooms a portrait view with Ctrl+wheel and stops at its limits", () => {
  render(<Page start={232} />);
  const photo = screen.getByTestId("photo");
  expect(wheel(photo, -120, false).defaultPrevented).toBe(false);
  expect(photo.textContent).toBe("232");
  wheel(photo, -120);
  expect(photo.textContent).toBe("240");
  wheel(photo, -120);
  expect(photo.textContent).toBe("240");
  wheel(photo, 120);
  wheel(photo, 120);
  expect(Number(photo.textContent)).toBeLessThan(240);
});
