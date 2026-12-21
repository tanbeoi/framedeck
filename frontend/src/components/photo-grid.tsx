"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

const heights = [32, 48, 72, 100, 140, 200, 280, 400, 560];
const defaultLevel = heights.indexOf(200);

function openCentralPhoto(grid: HTMLElement) {
  let nearest: HTMLButtonElement | undefined;
  let shortest = Infinity;
  for (const button of grid.querySelectorAll<HTMLButtonElement>(
    ".photo-open",
  )) {
    const rect = button.getBoundingClientRect();
    if (
      rect.bottom <= 0 ||
      rect.top >= innerHeight ||
      rect.right <= 0 ||
      rect.left >= innerWidth
    )
      continue;
    if (
      rect.left <= innerWidth / 2 &&
      rect.right >= innerWidth / 2 &&
      rect.top <= innerHeight / 2 &&
      rect.bottom >= innerHeight / 2
    ) {
      nearest = button;
      break;
    }
    const distance = Math.hypot(
      rect.left + rect.width / 2 - innerWidth / 2,
      rect.top + rect.height / 2 - innerHeight / 2,
    );
    if (distance < shortest) {
      shortest = distance;
      nearest = button;
    }
  }
  nearest?.focus({ preventScroll: true });
  nearest?.click();
}

export function PhotoGrid({ children }: { children: ReactNode }) {
  const grid = useRef<HTMLUListElement>(null);
  const [level, setLevel] = useState(defaultLevel);

  useEffect(() => {
    const list = grid.current;
    if (!list) return;
    let delta = 0;
    let lastTime = 0;
    const wheel = (event: WheelEvent) => {
      if (!event.metaKey || !event.deltaY || list.querySelector("dialog[open]"))
        return;
      event.preventDefault();
      if (
        event.timeStamp - lastTime > 250 ||
        Math.sign(delta) !== Math.sign(event.deltaY)
      )
        delta = 0;
      lastTime = event.timeStamp;
      delta +=
        event.deltaY *
        (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
      if (Math.abs(delta) < 40) return;
      const direction = delta < 0 ? 1 : -1;
      delta = 0;
      if (level === heights.length - 1 && direction === 1)
        openCentralPhoto(list);
      else
        setLevel(Math.max(0, Math.min(heights.length - 1, level + direction)));
    };
    list.addEventListener("wheel", wheel, { passive: false });
    return () => list.removeEventListener("wheel", wheel);
  }, [level]);

  return (
    <>
      <label className="grid-density">
        Thumbnail size
        <input
          type="range"
          min={0}
          max={heights.length - 1}
          value={level}
          aria-valuetext={`Size ${level + 1} of ${heights.length}`}
          onChange={(event) => setLevel(Number(event.target.value))}
        />
      </label>
      <ul
        ref={grid}
        className="photo-grid"
        style={
          level === defaultLevel
            ? undefined
            : ({ "--photo-row-height": `${heights[level]}px` } as CSSProperties)
        }
      >
        {children}
      </ul>
    </>
  );
}
