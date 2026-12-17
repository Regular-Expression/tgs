import { clamp, Ctx, Frame, line, Look, mod, R, ready, SLOTS, STEP } from "./look";

// The wheel without the lighting, in two paints: brand colours (/feature/2026/flat) and black
// (/feature/2026/flat-black).

const HUB = 74; // radius of the click wheel
const DARK = "#3D3564";
const PURPLE = "#6c5cbe";

type Paint = {
  wedges: [string, string];
  rim: string;
  edge: string; // outlines
  picked: (f: Frame) => string;
  shake: number; // 1 for hand-drawn lines, 0 for even ones
  bulbs: string | null; // unlit colour of the lights on the rim, or none
  ring: string; // the click wheel
  under: string; // its side, seen from above
};

// Repeatable wobble per wedge, so the hand-drawn lines stay glued to the wheel.
const wobble = (s: number) => {
  const v = Math.sin(s * 127.1) * 43758.5;
  return (v - Math.floor(v)) * 2 - 1;
};

function rimPath(c: Ctx, pos: number, r: number, shake: number) {
  c.beginPath();
  for (let s = 0; s <= 96; s++) {
    const a = (s / 96) * Math.PI * 2 - pos * STEP;
    const q = r + wobble((s % 96) + 3) * 1.1 * shake;
    c.lineTo(Math.sin(a) * q, Math.cos(a) * q);
  }
  c.closePath();
}

const paint = (p: Paint): Look => ({
  hub: HUB,
  names: { from: "rim", font: "bitcount", outer: 234, gap: 10, pad: 5, picked: "#000", others: "#fff", max: [27, 23] },
  covers: { out: 34, size: 61 },
  text: { top: 372, gap: 6 },
  blinks: p.bulbs !== null,

  wheel(c, f) {
    const { pos } = f;
    c.strokeStyle = p.edge;
    c.save();
    c.shadowColor = "rgba(20,12,44,0.5)";
    c.shadowBlur = 36 * f.k;
    c.shadowOffsetY = 14 * f.k;
    rimPath(c, pos, R + 8, p.shake);
    c.fillStyle = "#000";
    c.fill();
    c.restore();
    rimPath(c, pos, R + 8, p.shake);
    c.fillStyle = p.rim;
    c.fill();
    c.lineWidth = line(f, 3.5);
    c.stroke();

    const near = Math.round(pos);
    const order = Array.from({ length: SLOTS }, (_, n) => n - SLOTS / 2).filter(Boolean);
    for (const n of [...order, 0]) {
      const i = near + n;
      const s = mod(i, SLOTS);
      const a0 = (i - 0.5 - pos) * STEP + wobble(s) * 0.008 * p.shake;
      const a1 = (i + 0.5 - pos) * STEP + wobble((s + 1) % SLOTS) * 0.008 * p.shake;
      c.beginPath();
      c.moveTo(0, 0);
      for (let t = 0; t <= 8; t++) {
        const a = a0 + ((a1 - a0) * t) / 8;
        c.lineTo(Math.sin(a) * (R - 8), Math.cos(a) * (R - 8));
      }
      c.closePath();
      c.fillStyle = n === 0 ? p.picked(f) : p.wedges[mod(i, 2)];
      c.fill();
      c.lineWidth = line(f, 2.5);
      c.stroke();
    }

    if (!p.bulbs) return;
    // Lights: every third bulb is lit, and the pattern runs round as the wheel turns.
    const behind = f.side ? f.width / f.k - f.hub.x : f.hub.y;
    const beat = Math.floor(pos * 6) + f.beat;
    for (let n = 0; n < SLOTS * 3; n++) {
      const a = (n / 3 - 0.5 - pos) * STEP;
      const y = Math.cos(a) * R;
      if (y < -behind - 10) continue;
      const lit = mod(n + beat, 3) === 0;
      c.save();
      if (lit) {
        c.shadowColor = "#ffebff";
        c.shadowBlur = 20;
      }
      c.beginPath();
      c.arc(Math.sin(a) * R, y, lit ? 4.2 : 3, 0, 7);
      c.fillStyle = lit ? "#fff" : p.bulbs;
      c.fill();
      c.restore();
    }
  },

  middle(c, f) {
    c.strokeStyle = p.edge;
    c.lineWidth = line(f, 3);
    const disc = (r: number, dy: number, fill: string) => {
      c.beginPath();
      c.arc(0, dy, r, 0, 7);
      c.fillStyle = fill;
      c.fill();
      c.stroke();
    };
    disc(HUB, 5, p.under);
    disc(HUB, 0, p.ring);
    disc(HUB * 0.4, 0, DARK);
    disc(HUB * 0.4, 3 * f.press - 3, PURPLE);
  },

  cover(c, f, img, x, y, s) {
    c.beginPath();
    c.roundRect(x, y, s, s, 7);
    c.save();
    c.clip();
    c.fillStyle = DARK;
    if (ready(img)) c.drawImage(img, x, y, s, s);
    else c.fill();
    c.restore();
    c.strokeStyle = "#fff";
    c.lineWidth = line(f, 2);
    c.stroke();
  },

  top: pointer,
});

export const flat = paint({
  // brand purple and a deepened brand pink, a fifth less saturated, dark enough for white names
  wedges: ["#9655a9", "#7366b4"],
  rim: "#7366b4",
  edge: "#000",
  picked: () => "#fff",
  shake: 1,
  bulbs: "#493e82",
  ring: "#fff",
  under: DARK,
});

/** The main wheel's colours, with the album's own in the picked wedge. */
export const flatBlack = paint({
  wedges: ["#1b1922", "#2a2733"],
  rim: "#e4e3ea",
  edge: "#0b0a0f",
  picked: (f) => `rgb(${f.light.map((v) => Math.round(v * 255)).join(",")})`,
  shake: 0,
  bulbs: null,
  ring: "#34333a",
  under: "#0b0a0f",
});

function pointer(c: Ctx, f: Frame) {
  const size = 0.5;
  c.strokeStyle = "#000";
  c.lineWidth = line(f, 3) / size;
  for (const [drop, fill] of [[4, DARK], [0, "#fff"]] as const) {
    c.save();
    c.translate(0, drop);
    if (f.side) c.rotate(Math.PI / 2);
    c.translate(0, R + 22); // the tip just reaches the picked wedge
    c.rotate(-clamp(f.vel * 2, -0.35, 0.35));
    c.scale(size, size);
    c.beginPath();
    c.moveTo(-3, -66);
    c.quadraticCurveTo(0, -71, 3, -66);
    c.lineTo(34, -7);
    c.quadraticCurveTo(36, 0, 29, 1);
    c.lineTo(-29, 1);
    c.quadraticCurveTo(-36, 0, -34, -7);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.stroke();
    c.restore();
  }
}
