import { useEffect, useRef, type RefObject } from "react";
import { startPortraitWheelSize, type SizeLimits } from "./wheelSize";

/** Ctrl + mouse wheel resizes the portraits inside `ref`, within `limits`. */
export function useCtrlWheelSize(
  ref: RefObject<HTMLElement | null>,
  size: number,
  onSize: (next: number) => void,
  limits: SizeLimits,
) {
  const sizeRef = useRef(size);
  const onSizeRef = useRef(onSize);
  useEffect(() => {
    sizeRef.current = size;
    onSizeRef.current = onSize;
  });
  const { min, max } = limits;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    return startPortraitWheelSize(
      element,
      () => sizeRef.current,
      (next) => {
        sizeRef.current = next;
        onSizeRef.current(next);
      },
      { min, max },
    );
  }, [ref, min, max]);
}
