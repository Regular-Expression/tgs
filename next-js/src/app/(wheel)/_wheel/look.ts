// What a look (glass.ts, flat.ts) gets from the wheel engine (wheel.ts), and what it has to draw.

export const SLOTS = 20;
export const STEP = (Math.PI * 2) / SLOTS;
export const R = 262; // radius of the rim, in the wheel's own units

export const mod = (a: number, b: number) => ((a % b) + b) % b;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The wheel at one moment. Lengths are in its own units, with the hub as the origin. */
export type Frame = {
  pos: number; // in albums; whole numbers are at the pointer
  vel: number; // albums per 60fps frame
  side: boolean; // pointer at the left rather than the bottom
  k: number; // units to css px
  width: number; // of the screen, css px
  hub: { x: number; y: number }; // from the top left of the screen
  beat: number; // 0 to 2, stepping round while idle
  press: number; // how far the centre button is pushed in
  flick: number; // the pointer's lean as wedges knock past it
  light: number[]; // the page colour as bright as its hue goes, 0 to 1 per channel
};

export type Ctx = CanvasRenderingContext2D;

export interface Look {
  hub: number; // radius of the middle, which the buttons sit on
  /** `from`: which end of the wedge names line up at. From the hub they are all one size, cut short to fit. */
  names: { from: "hub" | "rim"; font: "bitcount" | "roc"; outer: number; gap: number; pad: number; picked: string; others: string; max: [number, number] };
  covers: { out: number; size: number }; // how far outside the rim they hang, and how big
  text: { top: number; gap: number }; // phone spacing
  blinks: boolean; // redraw on every beat
  /** Everything under the names. The canvas is turned so the pointer is at the bottom. */
  wheel(c: Ctx, f: Frame): void;
  /** Between the names and the covers, unturned. */
  middle?(c: Ctx, f: Frame): void;
  cover(c: Ctx, f: Frame, img: HTMLImageElement, x: number, y: number, size: number, rest: number): void;
  /** On top of everything, unturned. */
  top?(c: Ctx, f: Frame): void;
}

/** Outlines grow more slowly than the wheel, so a big desktop wheel isn't drawn in marker. */
export const line = (f: Frame, units: number) => units / Math.max(1, f.k) ** 0.45;

export const ready = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
