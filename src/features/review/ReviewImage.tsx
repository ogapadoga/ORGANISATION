import { useLayoutEffect, useRef, useState } from "react";

export function reviewImageSize(
  width: number,
  height: number,
  availableWidth: number,
  availableHeight: number,
) {
  if (width <= 0 || height <= 0 || availableWidth <= 0 || availableHeight <= 0)
    return { width: 0, height: 0 };
  const scale = Math.min(2, availableWidth / width, availableHeight / height);
  return { width: width * scale, height: height * scale };
}

// Re-measure on fullscreen, details toggles and window resizing. Each source
// mounts separately so a previous photo's dimensions cannot upscale the next one.
export function ReviewImage({
  src,
  alt,
  onError,
}: {
  src: string;
  alt: string;
  onError: () => void;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [available, setAvailable] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const stage = ref.current?.parentElement;
    if (!stage) return;
    const measure = () =>
      setAvailable({ width: stage.clientWidth, height: stage.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      draggable={false}
      style={reviewImageSize(
        natural.width,
        natural.height,
        available.width,
        available.height,
      )}
      onLoad={(event) =>
        setNatural({
          width: event.currentTarget.naturalWidth,
          height: event.currentTarget.naturalHeight,
        })
      }
      onError={onError}
    />
  );
}
