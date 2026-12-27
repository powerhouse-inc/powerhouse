import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { moveId } from "./drive-order.js";

const MOUSE_DRAG_PX = 5;
/** Further than this before the hold is over, a finger is scrolling. */
const TOUCH_SLOP_PX = 10;
/** Moving this far after a hold means moving the tile, not asking for its menu. */
const HELD_DRAG_PX = 8;
const HOLD_MS = 380;
const SLIDE = { duration: 320, easing: "cubic-bezier(0.3, 0.6, 0.2, 1)" };
/** Lands with a hint of a bounce. */
const SETTLE = { duration: 300, easing: "cubic-bezier(0.25, 1.15, 0.4, 1)" };
/** Another slot has to be this much closer than the own one, so that a tile
 * held between two does not flicker. */
const STICKINESS = 0.85;
const EDGE_PX = 56;
const EDGE_SPEED = 14;

type Point = { x: number; y: number };
type Item = { slot: HTMLElement; tile: HTMLElement };

export type LauncherPhase = "pressed" | "lifted" | "settling";

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const centerOf = (rect: DOMRect): Point => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
});

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const translate = (x: number, y: number) => `translate3d(${x}px, ${y}px, 0)`;

/** The nearest ancestor that scrolls, for lists longer than the screen. */
function scrollerOf(element: HTMLElement): HTMLElement | undefined {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(node);
    const scrolls = /auto|scroll/;
    if (
      (scrolls.test(overflowY) && node.scrollHeight > node.clientHeight) ||
      (scrolls.test(overflowX) && node.scrollWidth > node.clientWidth)
    )
      return node;
  }
  return undefined;
}

/** How far to scroll this frame: faster, the closer to the edge. */
function edgeStep(at: number, start: number, end: number): number {
  const room = Math.min(EDGE_PX, (end - start) / 4);
  if (at < start + room)
    return -EDGE_SPEED * Math.min(1, (start + room - at) / room);
  if (at > end - room)
    return EDGE_SPEED * Math.min(1, (at - (end - room)) / room);
  return 0;
}

/**
 * Rearranging tiles as on a phone\x27s home screen: drag with the mouse, or hold
 * and drag with a finger. Each tile sits in a slot. The slot keeps its place in
 * the layout; the tile in it moves, and its position never goes through React.
 */
export function useLauncherDrag(options: {
  ids: readonly string[];
  onReorder: (ids: string[]) => void;
  /** A finger held a tile and let go without moving it. */
  onHold: (id: string, slot: HTMLElement) => void;
  /** Keeps a tile on the line of its list, which clips what leaves it. */
  contained: boolean;
}) {
  const latest = useRef(options);
  latest.current = options;
  const items = useRef(new Map<string, Item>());
  const animations = useRef(new Map<string, Animation>());
  /** Where each tile was seen just before the order changed. */
  const seen = useRef<Map<string, DOMRect> | undefined>(undefined);
  const follow = useRef<(() => void) | undefined>(undefined);
  const activeId = useRef<string | undefined>(undefined);
  const swallowClick = useRef(false);
  const draftRef = useRef<string[] | undefined>(undefined);
  const [draft, setDraft] = useState<string[]>();
  const [active, setActive] = useState<{ id: string; phase: LauncherPhase }>();
  const order = draft ?? options.ids;
  const orderKey = order.join("\n");

  const animate = useCallback(
    (id: string, from: DOMRect, timing: KeyframeAnimationOptions) => {
      const item = items.current.get(id);
      if (!item) return undefined;
      animations.current.get(id)?.cancel();
      const to = item.slot.getBoundingClientRect();
      const x = from.left - to.left;
      const y = from.top - to.top;
      // Too small to see, or motion is unwanted.
      if (Math.abs(x) + Math.abs(y) < 1 || reducedMotion()) return undefined;
      const animation = item.tile.animate?.(
        [{ transform: translate(x, y) }, { transform: translate(0, 0) }],
        timing,
      );
      if (animation) animations.current.set(id, animation);
      return animation;
    },
    [],
  );

  /** Remembers where the tiles are seen, mid-slide included, for the change
   * of order that follows. */
  const captureTiles = useCallback(() => {
    seen.current = new Map(
      [...items.current].map(([id, { tile }]) => [
        id,
        tile.getBoundingClientRect(),
      ]),
    );
  }, []);

  useLayoutEffect(() => {
    const before = seen.current;
    seen.current = undefined;
    if (before)
      for (const [id, rect] of before)
        if (id !== activeId.current) animate(id, rect, SLIDE);
    // The held tile\x27s own slot may have moved under it.
    follow.current?.();
  }, [orderKey, animate]);

  const register = useCallback((id: string, slot: HTMLElement | null) => {
    const tile = slot?.firstElementChild;
    if (slot && tile)
      items.current.set(id, { slot, tile: tile as HTMLElement });
    else items.current.delete(id);
  }, []);

  const begin = useCallback(
    (id: string, down: React.PointerEvent) => {
      swallowClick.current = false;
      if (!down.isPrimary || down.button !== 0 || activeId.current) return;
      const item = items.current.get(id);
      if (!item) return;
      const touch = down.pointerType !== "mouse";
      const start = { x: down.clientX, y: down.clientY };
      const rect = item.slot.getBoundingClientRect();
      const grab = { x: start.x - rect.left, y: start.y - rect.top };
      const root = document.documentElement;
      let at = start;
      let lifted = false;
      let moved = false;
      let frame = 0;
      let scroller: HTMLElement | undefined;
      let contained = false;
      let row = false;

      const place = () => {
        const slot = item.slot.getBoundingClientRect();
        const x = at.x - grab.x - slot.left;
        const y = at.y - grab.y - slot.top;
        item.tile.style.transform = translate(
          contained && !row ? 0 : x,
          contained && row ? 0 : y,
        );
      };

      const rearrange = () => {
        const ids = draftRef.current ?? [...latest.current.ids];
        const tile = centerOf(item.tile.getBoundingClientRect());
        let nearest = id;
        let shortest =
          distance(tile, centerOf(item.slot.getBoundingClientRect())) *
          STICKINESS;
        for (const other of ids) {
          const slot = other !== id && items.current.get(other)?.slot;
          if (!slot) continue;
          const away = distance(tile, centerOf(slot.getBoundingClientRect()));
          if (away < shortest) {
            nearest = other;
            shortest = away;
          }
        }
        if (nearest === id) return;
        captureTiles();
        draftRef.current = moveId(ids, id, ids.indexOf(nearest));
        setDraft(draftRef.current);
      };

      const tick = () => {
        if (scroller) {
          const view = scroller.getBoundingClientRect();
          scroller.scrollBy(
            edgeStep(at.x, view.left, view.right),
            edgeStep(at.y, view.top, view.bottom),
          );
        }
        if (moved) {
          place();
          rearrange();
        }
        frame = requestAnimationFrame(tick);
      };

      const lift = () => {
        lifted = true;
        swallowClick.current = true;
        activeId.current = id;
        animations.current.get(id)?.cancel();
        scroller = scrollerOf(item.slot);
        const slots = latest.current.ids.flatMap((other) => {
          const slot = items.current.get(other)?.slot;
          return slot ? [slot.getBoundingClientRect()] : [];
        });
        const aligned = (edge: "top" | "left") =>
          slots.every((slot) => Math.abs(slot[edge] - slots[0][edge]) < 1);
        row = aligned("top");
        // Tiles in several rows have no line to stay on.
        contained = latest.current.contained && (row || aligned("left"));
        root.style.cursor = "grabbing";
        setActive({ id, phase: "lifted" });
        if (touch) navigator.vibrate?.(12);
        frame = requestAnimationFrame(tick);
      };

      const settle = () => {
        const from = item.tile.getBoundingClientRect();
        item.tile.style.transform = "";
        setActive({ id, phase: "settling" });
        const animation = animate(id, from, SETTLE);
        const done = () =>
          setActive((now) =>
            now?.id === id && now.phase === "settling" ? undefined : now,
          );
        if (!animation) done();
        else animation.finished.then(done, done);
      };

      const finish = (keep: boolean) => {
        clearTimeout(press);
        clearTimeout(hold);
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("blur", onCancel);
        window.removeEventListener("touchmove", onTouchMove);
        window.removeEventListener("keydown", onKey, true);
        if (!lifted) {
          setActive((now) => (now?.phase === "pressed" ? undefined : now));
          return;
        }
        root.style.cursor = "";
        // A quick flick can end before a frame has sorted it in.
        if (keep && moved) {
          place();
          flushSync(rearrange);
        }
        follow.current = undefined;
        const reordered = draftRef.current;
        draftRef.current = undefined;
        if (!keep && reordered) captureTiles();
        settle();
        activeId.current = undefined;
        setDraft(undefined);
        if (!keep) return;
        if (moved) {
          if (reordered) latest.current.onReorder(reordered);
        } else if (touch) latest.current.onHold(id, item.slot);
      };

      const onMove = (move: PointerEvent) => {
        if (move.pointerId !== down.pointerId) return;
        at = { x: move.clientX, y: move.clientY };
        const away = distance(at, start);
        if (!lifted) {
          if (touch) {
            if (away > TOUCH_SLOP_PX) finish(false);
            return;
          }
          if (away < MOUSE_DRAG_PX) return;
          lift();
        }
        if (moved || !touch || away >= HELD_DRAG_PX) {
          moved = true;
          follow.current = place;
          place();
        }
      };
      const onUp = (up: PointerEvent) => {
        if (up.pointerId !== down.pointerId) return;
        at = { x: up.clientX, y: up.clientY };
        finish(true);
      };
      const onCancel = () => finish(false);
      // Once a tile is lifted, the finger moves it and no longer scrolls.
      const onTouchMove = (move: TouchEvent) => {
        if (lifted && move.cancelable) move.preventDefault();
      };
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== "Escape" || !lifted) return;
        key.stopPropagation();
        finish(false);
      };

      // Pressing in shows that holding does something, but a tap shows nothing.
      const press = touch
        ? setTimeout(() => setActive({ id, phase: "pressed" }), 90)
        : undefined;
      const hold = touch ? setTimeout(lift, HOLD_MS) : undefined;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("blur", onCancel);
      window.addEventListener("touchmove", onTouchMove, { passive: false });
      window.addEventListener("keydown", onKey, true);
    },
    [animate, captureTiles],
  );

  const slotProps = (id: string) => ({
    ref: (slot: HTMLElement | null) => register(id, slot),
    onPointerDown: (event: React.PointerEvent) => begin(id, event),
    // The browser\x27s own dragging of links and pictures.
    onDragStart: (event: React.DragEvent) => event.preventDefault(),
    // A drag or a hold ends in a click on the link; it is not one.
    onClickCapture: (event: React.MouseEvent) => {
      if (!swallowClick.current) return;
      swallowClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
  });

  return { order, active, slotProps, captureTiles };
}
