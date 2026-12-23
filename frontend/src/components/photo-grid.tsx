"use client";

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { flushSync } from "react-dom";

type Point = { x: number; y: number };
type Row = {
  top: number;
  bottom: number;
  tiles: { id: string; left: number; right: number }[];
};

type Drag = {
  id: number;
  start: Point;
  last: Point;
  marked: boolean;
  startId: string;
  rows: Row[];
  initialMarks: string[];
  order: string[];
  anchor: number;
  endpoint: string | null;
};

const heights = [32, 48, 72, 100, 140, 200, 280, 400, 560];
const defaultLevel = heights.indexOf(200);

function measureRows(grid: HTMLElement): Row[] {
  const bounds = grid.getBoundingClientRect();
  const rows: Row[] = [];
  for (const tile of grid.querySelectorAll<HTMLElement>(
    ".photo-card[data-photo-id]",
  )) {
    const rect = tile.getBoundingClientRect();
    const top = rect.top - bounds.top;
    const bottom = rect.bottom - bounds.top;
    let row = rows.at(-1);
    if (!row || Math.abs(row.top - top) > 1) {
      row = { top, bottom, tiles: [] };
      rows.push(row);
    }
    row.bottom = Math.max(row.bottom, bottom);
    row.tiles.push({
      id: tile.dataset.photoId!,
      left: rect.left - bounds.left,
      right: rect.right - bounds.left,
    });
  }
  return rows;
}

export function PhotoGrid({
  children,
  manage,
  markedIds,
  onMark,
}: {
  children: ReactNode;
  manage: boolean;
  markedIds: string[];
  onMark: (ids: string[]) => void;
}) {
  const grid = useRef<HTMLUListElement>(null);
  const [level, setLevel] = useState(defaultLevel);

  const [pinchHeight, setPinchHeight] = useState<number>();
  const pinchFrame = useRef(0);
  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{
    distance: number;
    height: number;
  } | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const scrollFrame = useRef(0);

  function stopScroll() {
    cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = 0;
  }

  useEffect(() => {
    return () => {
      cancelAnimationFrame(scrollFrame.current);
      cancelAnimationFrame(pinchFrame.current);
    };
  }, []);

  function tileAt(point: Point) {
    const tile = document
      .elementFromPoint(point.x, point.y)
      ?.closest<HTMLElement>("[data-photo-id]");
    return tile && grid.current?.contains(tile) ? tile : undefined;
  }

  function markThrough(point: Point, gesture: Drag) {
    const bounds = grid.current?.getBoundingClientRect();
    const { rows } = gesture;
    if (!bounds || !rows.length) return;

    const y = point.y - bounds.top;
    const x = point.x - bounds.left;
    const endRow = rows.findIndex((row, index) => {
      const following = rows[index + 1];
      return !following || y <= (row.bottom + following.top) / 2;
    });
    const endTiles = rows[endRow].tiles;
    const endColumn = endTiles.findIndex((tile, index) => {
      const following = endTiles[index + 1];
      return !following || x <= (tile.right + following.left) / 2;
    });

    const endpoint = endTiles[endColumn].id;
    if (endpoint === gesture.endpoint || gesture.anchor < 0) return;
    gesture.endpoint = endpoint;
    const end = gesture.order.indexOf(endpoint);
    const next = new Set(gesture.initialMarks);
    for (
      let index = Math.min(gesture.anchor, end);
      index <= Math.max(gesture.anchor, end);
      index++
    ) {
      const id = gesture.order[index];
      if (gesture.marked) next.add(id);
      else next.delete(id);
    }
    onMark([...next]);
  }

  function scrollWhileDragging() {
    if (scrollFrame.current) return;
    function tick() {
      scrollFrame.current = 0;
      const gesture = drag.current;
      if (!gesture || !gesture.rows.length) return;
      const { last } = gesture;
      const edge = 65;
      const speed =
        last.y < edge
          ? (last.y - edge) / 4
          : last.y > innerHeight - edge
            ? (last.y - innerHeight + edge) / 4
            : 0;
      if (speed) {
        const before = scrollY;
        window.scrollBy(0, Math.max(-22, Math.min(22, speed)));
        if (scrollY !== before) markThrough(last, gesture);
      }
      scrollFrame.current = requestAnimationFrame(tick);
    }
    scrollFrame.current = requestAnimationFrame(tick);
  }

  function pointerDown(event: ReactPointerEvent<HTMLUListElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest("dialog"))
      return;
    const point = { x: event.clientX, y: event.clientY };
    if (!pointers.current.size) {
      suppressClick.current = false;
    }
    if (event.pointerType === "touch") {
      pointers.current.set(event.pointerId, point);
      if (pointers.current.size === 2) {
        const [first, second] = pointers.current.values();
        const list = event.currentTarget;
        const distance = Math.max(
          1,
          Math.hypot(second.x - first.x, second.y - first.y),
        );
        const height = parseFloat(
          getComputedStyle(list).getPropertyValue("--photo-row-height"),
        );
        pinch.current = { distance, height };
        suppressClick.current = true;
        drag.current = null;
        stopScroll();
        return;
      }
      if (pointers.current.size > 1) {
        pinch.current = null;
        return;
      }
    }
    const button = (event.target as HTMLElement).closest(".photo-open");
    const photoId =
      button?.closest<HTMLElement>("[data-photo-id]")?.dataset.photoId;
    if (manage && button && photoId) {
      drag.current = {
        id: event.pointerId,
        start: point,
        last: point,
        marked: button.getAttribute("aria-pressed") !== "true",
        startId: photoId,
        rows: [],
        initialMarks: markedIds,
        order: [],
        anchor: -1,
        endpoint: null,
      };
    }
  }

  function pointerMove(event: ReactPointerEvent<HTMLUListElement>) {
    const point = { x: event.clientX, y: event.clientY };
    if (pointers.current.has(event.pointerId))
      pointers.current.set(event.pointerId, point);
    if (pinch.current && pointers.current.size === 2) {
      const [first, second] = pointers.current.values();
      const distance = Math.max(
        1,
        Math.hypot(second.x - first.x, second.y - first.y),
      );
      const requestedHeight =
        pinch.current.height * (distance / pinch.current.distance) ** 2;
      const maxHeight = heights[heights.length - 1];
      const next = Math.min(maxHeight, Math.max(heights[0], requestedHeight));
      const midpoint = {
        x: (first.x + second.x) / 2,
        y: (first.y + second.y) / 2,
      };
      const nearest = heights.reduce(
        (best, height, index) =>
          Math.abs(height - next) < Math.abs(heights[best] - next)
            ? index
            : best,
        0,
      );
      cancelAnimationFrame(pinchFrame.current);
      pinchFrame.current = requestAnimationFrame(() => {
        const anchor = tileAt(midpoint);
        const before = anchor?.getBoundingClientRect();
        flushSync(() => {
          setPinchHeight(next);
          setLevel(nearest);
        });
        if (anchor && before?.height) {
          const after = anchor.getBoundingClientRect();
          const fraction = (midpoint.y - before.top) / before.height;
          const offset = after.top + after.height * fraction - midpoint.y;
          if (Math.abs(offset) >= 1) window.scrollBy(0, offset);
        }
      });
      return;
    }
    const gesture = drag.current;
    if (!manage || !gesture || gesture.id !== event.pointerId) return;
    if (!suppressClick.current) {
      if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < 8)
        return;
      suppressClick.current = true;
      gesture.rows = measureRows(event.currentTarget);
      gesture.order = gesture.rows.flatMap((row) =>
        row.tiles.map((tile) => tile.id),
      );
      gesture.anchor = gesture.order.indexOf(gesture.startId);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    markThrough(point, gesture);
    gesture.last = point;
    scrollWhileDragging();
  }

  function pointerEnd(event: ReactPointerEvent<HTMLUListElement>) {
    if (pointers.current.delete(event.pointerId)) {
      if (pointers.current.size < 2) pinch.current = null;
    }
    if (drag.current?.id === event.pointerId) {
      drag.current = null;
      stopScroll();
    }
  }

  useEffect(() => {
    const list = grid.current;
    if (!list) return;
    let delta = 0;
    let lastTime = 0;
    const wheel = (event: WheelEvent) => {
      if (
        !event.metaKey ||
        !event.deltaY ||
        manage ||
        list.querySelector("dialog[open]")
      )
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
      setPinchHeight(undefined);
      setLevel(Math.max(0, Math.min(heights.length - 1, level + direction)));
    };
    list.addEventListener("wheel", wheel, { passive: false });
    return () => list.removeEventListener("wheel", wheel);
  }, [level, manage]);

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
          onChange={(event) => {
            setPinchHeight(undefined);
            setLevel(Number(event.target.value));
          }}
        />
      </label>
      <ul
        ref={grid}
        className="photo-grid"
        data-managing={manage}
        data-single-column={(pinchHeight ?? heights[level]) >= heights[heights.length - 1]}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerEnd}
        onPointerCancel={pointerEnd}
        onLostPointerCapture={(event) => {
          // Transferring implicit touch capture from a tile to the grid
          // bubbles a lost event from the tile while the drag is still active.
          if (event.target === event.currentTarget) pointerEnd(event);
        }}
        onClickCapture={(event) => {
          if (
            suppressClick.current &&
            event.detail > 0 &&
            (event.target as HTMLElement).closest(".photo-open")
          ) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        style={
          pinchHeight === undefined && level === defaultLevel
            ? undefined
            : ({
                "--photo-row-height": `${pinchHeight ?? heights[level]}px`,
              } as CSSProperties)
        }
      >
        {children}
      </ul>
    </>
  );
}
