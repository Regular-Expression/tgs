"use client";

import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { glass } from "../(wheel)/_wheel/glass";
import { R, SLOTS, STEP, mod } from "../(wheel)/_wheel/look";

export type WheelAlbum = { slug: string; album: string; art: string };
/** `spin()` throws the wheel at random, for the keyboard; `onLand` hears where it stopped. */
export type WheelHandle = { spin(): void };

/** Wheel units from the hub to the edge of the canvas: rim, covers and a margin. */
export const REACH = R + 86;
const THROW = 3.4; // seconds a spin lasts
const LIGHT = [0.93, 0.62, 0.98]; // brand pink in the wedge at the pointer
const TITLE = "TGS Card Title"; // canvas text can't name a next/font family, so our own copy, as card.ts does

/**
 * The year-end wheel, whole, at rest until it is spun. Tap an album and it turns to that one, tap the hub
 * and it lands at random, or drag it round and let go: it carries on, slows onto an album, and `onLand`
 * is told which. After that it takes no more input. No names, the list's title on the hub, a cover outside the rim
 * for each wedge. Drawn the way the feature draws it: the lit wheel on a WebGL canvas, the rest on a
 * 2D canvas above.
 */
export default function HomeWheel({
  albums,
  ref,
  onLand,
}: {
  albums: WheelAlbum[];
  ref?: Ref<WheelHandle>;
  onLand: (album: WheelAlbum) => void;
}) {
  const landed = useRef(onLand);
  useEffect(() => {
    landed.current = onLand;
  });
  const lit = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);
  const throwIt = useRef<(() => void) | null>(null);
  useImperativeHandle(ref, () => ({ spin: () => throwIt.current?.() }));

  useEffect(() => {
    const gl = lit.current;
    const canvas = top.current;
    if (!gl || !canvas || !albums.length) return;
    const off = new AbortController();
    let raf = 0;
    const redraw = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(draw);
    };
    const look = glass(gl, redraw, off.signal);
    const c = canvas.getContext("2d")!;

    // twenty at random, a new set on each visit
    const pool = [...albums];
    const shown = Array.from({ length: Math.min(SLOTS, pool.length) }, () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
    const picture = (src: string) => {
      const img = new Image();
      img.onload = redraw;
      img.src = src;
      return img;
    };
    const covers = shown.map((a) => picture(a.art));
    new FontFace(TITLE, "url(/fonts/bitcount-prop-single.ttf) format('truetype')")
      .load()
      .then((f) => {
        document.fonts.add(f);
        redraw();
      })
      .catch(() => {});

    let pos = 0; // in albums; whole numbers are at the pointer
    let vel = 0;
    function draw() {
      const size = canvas!.clientWidth;
      if (!size) return;
      const dpr = Math.min(2, devicePixelRatio || 1);
      if (canvas!.width !== Math.round(size * dpr)) {
        canvas!.width = canvas!.height = gl!.width = gl!.height = Math.round(size * dpr);
      }
      const k = size / (2 * REACH);
      c.setTransform(dpr * k, 0, 0, dpr * k, (size / 2) * dpr, (size / 2) * dpr);
      c.clearRect(-REACH, -REACH, REACH * 2, REACH * 2);
      look.wheel(c, {
        pos,
        vel,
        side: false,
        k,
        width: size,
        hub: { x: REACH, y: REACH },
        beat: 0,
        press: 0,
        flick: Math.min(0.4, Math.abs(vel) * 0.9),
        light: LIGHT,
      });
      // the hub is the feature's click wheel, with its purple button in the middle: plain here, for the title
      const face = c.createLinearGradient(0, -70, 0, 70);
      face.addColorStop(0, "#3a3941");
      face.addColorStop(1, "#232229");
      c.fillStyle = face;
      c.beginPath();
      c.arc(0, 0, 68, 0, Math.PI * 2);
      c.fill();
      const px = 21;
      c.font = `${px}px "${TITLE}", monospace`;
      c.fillStyle = "#fff";
      c.textBaseline = "alphabetic";
      const space = c.measureText(" ").width - 0.28 * px; // Bitcount's own word space is too wide
      ["OUR TOP 50", "ALBUMS", "OF 2026"].forEach((line, j) => {
        const words = line.split(" ");
        let x = -words.reduce((w, word) => w + c.measureText(word).width + space, -space) / 2;
        for (const word of words) {
          c.fillText(word, x, (j - 1) * px * 1.05 + px * 0.36);
          x += c.measureText(word).width + space;
        }
      });
      // a cover outside the rim for every wedge but the one at the pointer
      const near = Math.round(pos);
      for (let n = -SLOTS / 2; n < SLOTS / 2; n++) {
        const o = near + n - pos;
        if (Math.abs(o) < 0.5) continue;
        const z = 50;
        const x = Math.sin(o * STEP) * (R + 50) - z / 2;
        const y = Math.cos(o * STEP) * (R + 50) - z / 2;
        const img = covers[mod(near + n, covers.length)];
        c.fillStyle = "#fff";
        c.beginPath();
        c.roundRect(x - 2, y - 2, z + 4, z + 4, 7);
        c.fill();
        c.save();
        c.beginPath();
        c.roundRect(x, y, z, z, 5);
        c.clip();
        c.fillStyle = "#3D3564";
        c.fillRect(x, y, z, z);
        if (img.naturalWidth) c.drawImage(img, x, y, z, z);
        c.restore();
      }
    }
    // Once it is turning on its own, or has landed, it is out of the reader's hands.
    let busy = false;
    /** Carries on for `turn` albums over `seconds`, slowing all the way, then reports where it stopped. */
    const run = (turn: number, seconds: number) => {
      busy = true;
      const from = pos;
      const start = performance.now();
      const step = (now: number) => {
        const u = Math.min(1, (now - start) / 1000 / seconds);
        const next = from + turn * (1 - (1 - u) ** 3);
        vel = next - pos;
        pos = next;
        draw();
        if (u < 1) return void (raf = requestAnimationFrame(step));
        vel = 0;
        draw();
        landed.current(shown[mod(Math.round(pos), shown.length)]);
      };
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(step);
    };
    const random = () => run(SLOTS + 8 + Math.floor(Math.random() * SLOTS), THROW);
    throwIt.current = () => {
      if (!busy) random();
    };

    // Where a point on screen is on the wheel: how far round from the pointer, in albums, and how far out.
    const where = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      const x = e.clientX - (box.left + box.width / 2);
      const y = e.clientY - (box.top + box.height / 2);
      return { round: Math.atan2(x, y) / STEP, out: Math.hypot(x, y) / (box.width / (2 * REACH)) };
    };
    let held: { id: number; round: number; moved: number; trail: [number, number][] } | null = null;
    const down = (e: PointerEvent) => {
      if (busy || held) return;
      canvas.setPointerCapture(e.pointerId);
      held = { id: e.pointerId, round: where(e).round, moved: 0, trail: [[e.timeStamp, pos]] };
    };
    const move = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.id) return;
      // the album under the finger stays under it; across the top the angle wraps, so take the short way
      const now = where(e).round;
      const by = mod(now - held.round + SLOTS / 2, SLOTS) - SLOTS / 2;
      held.round = now;
      held.moved += Math.abs(by);
      vel = -by;
      pos -= by;
      held.trail.push([e.timeStamp, pos]);
      if (held.trail.length > 6) held.trail.shift();
      draw();
    };
    const up = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.id) return;
      const { moved, trail } = held;
      held = null;
      if (moved < 0.15) {
        // a tap: outside the hub, the wedge (or its cover) under the finger comes round to the pointer
        const at = where(e);
        if (at.out <= look.hub) return random();
        return run(mod(Math.round(at.round), SLOTS) + SLOTS, THROW);
      }
      // let go mid-drag: it keeps the speed it had, and stops on whichever album that reaches
      const [t0, p0] = trail[0];
      const speed = e.timeStamp > t0 ? ((pos - p0) / (e.timeStamp - t0)) * 1000 : 0; // albums a second
      const seconds = Math.max(0.5, Math.min(THROW, Math.abs(speed) / 9));
      run(Math.round(pos + (speed * seconds) / 3) - pos, seconds);
    };
    const drop = (e: PointerEvent) => {
      if (!held || e.pointerId !== held.id) return;
      held = null;
      run(Math.round(pos) - pos, 0.5);
    };
    canvas.addEventListener("pointerdown", down, { signal: off.signal });
    canvas.addEventListener("pointermove", move, { signal: off.signal });
    canvas.addEventListener("pointerup", up, { signal: off.signal });
    canvas.addEventListener("pointercancel", drop, { signal: off.signal });
    const watch = new ResizeObserver(redraw);
    watch.observe(canvas);
    redraw();
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      throwIt.current = null;
      off.abort();
    };
  }, [albums]);

  return (
    <span className="relative block size-full" aria-hidden="true">
      <canvas ref={lit} className="absolute inset-0 size-full" />
      <canvas ref={top} className="absolute inset-0 size-full cursor-grab touch-none" />
    </span>
  );
}
