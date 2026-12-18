import { glass } from "./glass";
import { Look, R, STEP, mod } from "./look";
import { pageColor, readColor } from "./wheel";

// Draws the video that opens each Top 50 carousel: the wheel ticking through that carousel's albums
// over a VHS background, one album per beat. Every frame is a function of time alone, and the film
// repeats exactly after albums x BEAT seconds. Used by the video maker at /feature/2026/export/video.

export type VideoAlbum = { slug: string; album: string; artist: string; art: string };
/** Where the wheel sits: part 1 has it at the left, part 2 at the bottom, part 3 at the right. */
export type Side = "left" | "bottom" | "right";
export const SIDES: Side[] = ["left", "bottom", "right"];

export const W = 1080;
export const H = 1440;
export const BEAT = 0.8; // seconds per album
/** A carousel holds 20 slides: this video, the reviews and an end card. */
export const MOST = 18;

const K = 2.62; // wheel units to px
const GL = 1100; // the lit wheel is drawn pointer-down at this size, then turned into place
const SPAN = 1760; // how much of the frame that drawing covers
const PLACE = {
  left: { hub: [-250, 720], turn: -Math.PI / 2 },
  right: { hub: [1330, 720], turn: Math.PI / 2 },
  bottom: { hub: [540, 1640], turn: Math.PI },
};
const LOGO = "https://cdn.sanity.io/images/fnvy29id/tgs/6e0d6fefaf95cf0e570f958d10c13cf66265735a-1266x750.png?h=300";
const TITLE = "TGS Card Title";

type Ctx = CanvasRenderingContext2D;
type RGB = number[];
type Chip = { px: number; padX: number; padTop: number; padBottom: number };

const rgb = (c: RGB, a = 1) => `rgba(${c.map(Math.round).join(",")},${a})`;
const mix = (a: RGB, b: RGB, t: number) => a.map((v, i) => v + (b[i] - v) * t);

export class VideoPainter {
  private gl = document.createElement("canvas");
  private spare = document.createElement("canvas").getContext("2d")!;
  private stamp = document.createElement("canvas");
  private look: Look;
  private off = new AbortController();
  private roc = "sans-serif";
  private fonts: Promise<unknown>;
  private images = new Map<string, HTMLImageElement>();
  private colors = new Map<string, RGB>();
  private loading = new Map<string, Promise<void>>();
  private logo: HTMLImageElement | null = null;

  constructor() {
    this.gl.width = this.gl.height = GL;
    this.look = glass(this.gl, () => {}, this.off.signal);
    // next/font hashes its family names; canvas text needs the real one, and our own copy of the title font
    this.roc = getComputedStyle(document.body).getPropertyValue("--font-roc").trim() || this.roc;
    const title = new FontFace(TITLE, "url(/fonts/bitcount-prop-single.ttf) format('truetype')");
    this.fonts = Promise.all([
      title.load().then((f) => document.fonts.add(f)),
      document.fonts.load(`400 28px ${this.roc}`),
      document.fonts.load(`500 28px ${this.roc}`),
      this.image(LOGO).then((img) => {
        this.logo = img;
      }),
    ]).catch(() => {});
  }

  destroy() {
    this.off.abort();
  }

  private image(src: string) {
    const load = (url: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.crossOrigin = "anonymous"; // or the canvas can't be recorded
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = url;
      });
    return load(src).catch(() => load(`/api/image-proxy?url=${encodeURIComponent(src)}`));
  }

  /** Covers and their colours. A frame drawn before this settles leaves the missing ones blank. */
  load(albums: VideoAlbum[]) {
    const each = albums.map((a) => {
      let job = this.loading.get(a.art);
      if (!job) {
        job = Promise.all([
          this.image(a.art).then((img) => void this.images.set(a.art, img)),
          readColor(a.art).then((c) => void this.colors.set(a.art, pageColor(c ?? "#3D3564"))),
        ]).then(
          () => {},
          () => {},
        );
        this.loading.set(a.art, job);
      }
      return job;
    });
    return Promise.all([this.fonts, ...each]);
  }

  private font(px: number, weight = 400) {
    return `${weight} ${px}px ${this.roc}`;
  }

  /** One frame of the film for `albums`, `t` seconds in. */
  frame(c: Ctx, side: Side, part: number, albums: VideoAlbum[], t: number) {
    const n = albums.length;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    if (!n) {
      c.fillStyle = "#3D3564";
      c.fillRect(0, 0, W, H);
      return;
    }
    const col = (k: number) => this.colors.get(albums[mod(k, n)].art) ?? [61, 53, 100];
    const beat = t / BEAT;
    const i = Math.floor(beat);
    // each tick eases in and out over three quarters of the beat, then rests: the wheel has weight
    const u = Math.min(1, (beat - i) / 0.75);
    const back = u < 0.5 ? 4 * u ** 3 : 1 - (2 - 2 * u) ** 3 / 2;
    const pos = i + back;
    const vel = u < 1 ? Math.sin(Math.PI * u) * 0.3 : 0;
    // the big cover and its name fade out into the swap at the half-way point, and back in after
    const fade = Math.min(1, Math.abs(back - 0.5) / 0.3);
    const ground = mix(col(i), col(i + 1), back);
    const next = mix(col(i + 1), col(i + 2), back);
    const at = mod(Math.round(pos), n);
    const place = PLACE[side];

    c.fillStyle = rgb(ground);
    c.fillRect(0, 0, W, H);
    this.vhs(c, t / (n * BEAT), ground, next);

    c.translate(place.hub[0], place.hub[1]);
    c.scale(K, K);
    c.save();
    c.rotate(place.turn);
    this.wheel(c, pos, vel, ground);
    this.names(c, side, albums, pos);
    c.restore();
    this.covers(c, place.turn, albums, pos);
    c.setTransform(1, 0, 0, 1, 0, 0);
    this.words(c, side, part, albums[at], fade);
  }

  /** Rows of blocks pulled sideways, with a bright band rolling down. `T` runs 0 to 1 over the film. */
  private vhs(c: Ctx, T: number, ground: RGB, next: RGB) {
    const w = Math.PI * 2 * T;
    const roll = mod(T * 3, 1) * 1640 - 100;
    const tone = mix(ground, next, 0.6);
    for (let row = 0; row < 30; row++) {
      const y = row * 48;
      const near = Math.max(0, 1 - Math.abs(y - roll) / 140);
      const shift = Math.sin(row * 1.7 + w * (2 + (row % 3))) * 110 + near * 90;
      c.fillStyle = rgb(mix(tone, [255, 255, 255], near * 0.25));
      for (let b = -2; b < 13; b++) if (!mod(b + row, 2)) c.fillRect(b * 96 + shift, y + 4, 96, 40);
    }
  }

  private wheel(c: Ctx, pos: number, vel: number, ground: RGB) {
    const k = (K * GL) / SPAN;
    const hi = Math.max(...ground, 1);
    const span = SPAN / K;
    this.look.wheel(this.spare, {
      pos,
      vel,
      side: false,
      k,
      width: GL,
      hub: { x: GL / 2 / k, y: GL / 2 / k },
      beat: 0,
      press: 0,
      flick: Math.min(0.4, vel * 0.9),
      light: ground.map((v) => v / hi + (1 - v / hi) * 0.42),
    });
    c.drawImage(this.gl, -span / 2, -span / 2, span, span);
  }

  /** Names always read left to right, whichever side the wheel is on. */
  private names(c: Ctx, side: Side, albums: VideoAlbum[], pos: number) {
    const near = Math.round(pos);
    const start = side === "bottom" ? 90 : 104;
    const room = 236 - start;
    c.font = this.font(16, 500);
    c.textBaseline = "alphabetic";
    for (let n = -6; n <= 6; n++) {
      const o = near + n - pos;
      let name = albums[mod(near + n, albums.length)].album;
      if (c.measureText(name).width > room) {
        while (name.length > 1 && c.measureText(name + "…").width > room) name = name.slice(0, -1).trim();
        name += "…";
      }
      const out = side === "left" || (side === "bottom" && o < -0.5); // read from the hub out, or from the rim in
      c.save();
      c.rotate(Math.PI / 2 - o * STEP + (out ? 0 : Math.PI));
      c.fillStyle = n === 0 ? "#160d1e" : "#e9e5f1";
      c.fillText(name, out ? start : -start - c.measureText(name).width, 5.7);
      c.restore();
    }
  }

  private covers(c: Ctx, turn: number, albums: VideoAlbum[], pos: number) {
    const near = Math.round(pos);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    for (const n of [-6, 6, -5, 5, -4, 4, -3, 3, -2, 2, -1, 1, 0]) {
      const o = near + n - pos;
      const d = Math.abs(o);
      if (d < 0.5) continue; // the one at the pointer is shown big beside its name instead
      const z = Math.max(40, 64 - 6 * d);
      const fx = Math.sin(o * STEP) * (R + 48);
      const fy = Math.cos(o * STEP) * (R + 48);
      const x = fx * cos - fy * sin - z / 2;
      const y = fx * sin + fy * cos - z / 2;
      const img = this.images.get(albums[mod(near + n, albums.length)].art);
      c.save();
      c.beginPath();
      c.roundRect(x, y, z, z, 7);
      c.clip();
      c.fillStyle = "#3D3564";
      c.fillRect(x, y, z, z);
      if (img) c.drawImage(img, x, y, z, z);
      c.restore();
      c.beginPath();
      c.roundRect(x, y, z, z, 7);
      c.strokeStyle = "#fff";
      c.lineWidth = 1.6;
      c.stroke();
    }
  }

  /** The logo, the headline with its 1/3 chip, and the album at the pointer: cover, name, artist. */
  private words(c: Ctx, side: Side, part: number, album: VideoAlbum, fade: number) {
    const chip = `${part}/3`;
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    c.fillStyle = "#fff";
    if (side === "bottom") {
      if (this.logo) c.drawImage(this.logo, W / 2 - 61, 33, 122, 72);
      const small: Chip = { px: 32, padX: 18, padTop: 8, padBottom: 6 };
      const px = 112;
      const lines = ["OUR TOP 50", "ALBUMS OF 2026"];
      const tag = this.chipSize(c, chip, small);
      lines.forEach((line, j) => {
        const wide = this.titleWidth(c, line, px) + (j ? 22 + tag.w : 0);
        const base = this.baseline(c, `${px}px "${TITLE}"`, 135 + j * px * 0.98, px * 0.98);
        const x = W / 2 - wide / 2;
        this.title(c, line, px, x, base);
        // sits in the upper half of the capitals, like an inline tag
        if (j) this.chip(c, chip, small, x + wide - tag.w, base - px * 0.36 - tag.h / 2 - 7);
      });
      this.cover(c, album, 60, 404, 150, fade);
      this.named(c, album, 240, 479, 780, true, fade);
      return;
    }
    const x = side === "left" ? 660 : 60;
    if (this.logo) c.drawImage(this.logo, side === "left" ? 898 : 56, side === "left" ? 125 : 33, 122, 72);
    const px = 88;
    ["OUR", "TOP 50", "ALBUMS", "OF 2026"].forEach((line, j) =>
      this.title(c, line, px, x, this.baseline(c, `${px}px "${TITLE}"`, 323 + j * px * 0.98, px * 0.98)),
    );
    const big: Chip = { px: 44, padX: 24, padTop: 10, padBottom: 8 };
    this.chip(c, chip, big, x + 360 - this.chipSize(c, chip, big).w, 704);
    this.cover(c, album, x, 704, 200, fade);
    this.named(c, album, x, 924, 360, false, fade);
  }

  /** Where the baseline falls in a line box, the way a browser sets it. */
  private baseline(c: Ctx, font: string, top: number, height: number) {
    c.font = font;
    const m = c.measureText("H");
    return top + (height - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent;
  }

  // Bitcount's own word space is too wide for a headline, so words are set one at a time, closer.
  private titleWidth(c: Ctx, line: string, px: number) {
    c.font = `${px}px "${TITLE}"`;
    const space = c.measureText(" ").width - 0.28 * px;
    return line.split(" ").reduce((w, word) => w + c.measureText(word).width + space, -space);
  }

  private title(c: Ctx, line: string, px: number, x: number, y: number) {
    c.font = `${px}px "${TITLE}"`;
    c.fillStyle = "#fff";
    const space = c.measureText(" ").width - 0.28 * px;
    for (const word of line.split(" ")) {
      c.fillText(word, x, y);
      x += c.measureText(word).width + space;
    }
  }

  private chipSize(c: Ctx, text: string, s: Chip) {
    c.font = this.font(s.px, 500);
    return { w: Math.ceil(c.measureText(text).width) + s.padX * 2, h: s.px + s.padTop + s.padBottom };
  }

  /** A white pill with the text cut out of it, so the background shows through the numbers. */
  private chip(c: Ctx, text: string, s: Chip, x: number, y: number) {
    const { w, h } = this.chipSize(c, text, s);
    this.stamp.width = w;
    this.stamp.height = h;
    const p = this.stamp.getContext("2d")!;
    p.fillStyle = "#fff";
    p.beginPath();
    p.roundRect(0, 0, w, h, h / 2);
    p.fill();
    p.globalCompositeOperation = "destination-out";
    p.textBaseline = "alphabetic";
    p.fillText(text, s.padX, this.baseline(p, this.font(s.px, 500), s.padTop, s.px));
    c.drawImage(this.stamp, Math.round(x), Math.round(y));
  }

  private cover(c: Ctx, album: VideoAlbum, x: number, y: number, z: number, fade: number) {
    const img = this.images.get(album.art);
    c.save();
    c.globalAlpha = fade;
    c.beginPath();
    c.roundRect(x, y, z, z, 16);
    c.clip();
    if (img) c.drawImage(img, x, y, z, z);
    c.restore();
    c.beginPath();
    c.roundRect(x + 2, y + 2, z - 4, z - 4, 14);
    c.strokeStyle = "#fff";
    c.lineWidth = 4;
    c.stroke();
  }

  /** Name over artist, wrapped to `max`. `y` is the top, or the middle when `centred`. */
  private named(c: Ctx, album: VideoAlbum, x: number, y: number, max: number, centred: boolean, fade: number) {
    const name = this.wrap(c, album.album, this.font(44, 500), max, 3);
    const artist = this.wrap(c, album.artist, this.font(30), max, 2);
    const tall = name.length * 44 * 1.08 + 6 + artist.length * 30 * 1.2;
    let top = centred ? y - tall / 2 : y;
    c.save();
    c.globalAlpha = fade;
    c.fillStyle = "#fff";
    for (const [lines, font, px, leading] of [
      [name, this.font(44, 500), 44, 1.08],
      [artist, this.font(30), 30, 1.2],
    ] as const) {
      for (const line of lines) {
        c.fillText(line, x, this.baseline(c, font, top, px * leading));
        top += px * leading;
      }
      top += 6;
    }
    c.restore();
  }

  /** Lines of about the same length, as few as fit; anything past `most` lines is cut short. */
  private wrap(c: Ctx, text: string, font: string, max: number, most: number) {
    c.font = font;
    const greedy = (width: number) => {
      const lines: string[] = [];
      for (const word of text.split(/\s+/).filter(Boolean)) {
        const last = lines[lines.length - 1];
        if (last !== undefined && c.measureText(`${last} ${word}`).width <= width) lines[lines.length - 1] = `${last} ${word}`;
        else lines.push(word);
      }
      return lines;
    };
    let lines = greedy(max);
    if (lines.length > 1 && lines.length <= most) {
      // the narrowest column that still takes the same number of lines
      let lo = max / lines.length;
      let hi = max;
      for (let step = 0; step < 12; step++) {
        const mid = (lo + hi) / 2;
        if (greedy(mid).length > lines.length) lo = mid;
        else hi = mid;
      }
      lines = greedy(hi);
    }
    if (lines.length > most) lines = [...lines.slice(0, most - 1), lines.slice(most - 1).join(" ")];
    return lines.map((line) => {
      if (c.measureText(line).width <= max) return line;
      while (line.length > 1 && c.measureText(line + "…").width > max) line = line.slice(0, -1).trim();
      return line + "…";
    });
  }
}

/** The film's container: MP4 where the browser can record one (Safari, recent Chrome), else WebM. */
export function videoType() {
  if (typeof MediaRecorder === "undefined") return null;
  const types = ["video/mp4;codecs=avc1.640028", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  const type = types.find((t) => MediaRecorder.isTypeSupported(t));
  return type ? { type, ext: type.startsWith("video/mp4") ? "mp4" : "webm" } : null;
}

/**
 * Records `seconds` of `draw` at full size. It plays in real time, so it takes as long as the film,
 * and the tab has to stay in front: a hidden tab stops painting, which would freeze the picture.
 */
export function record(draw: (c: Ctx, t: number) => void, seconds: number, progress: (done: number) => void, signal: AbortSignal) {
  return new Promise<Blob>((resolve, reject) => {
    const kind = videoType();
    if (!kind) return reject(new Error("This browser can't record video."));
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const c = canvas.getContext("2d")!;
    draw(c, 0);
    const stream = canvas.captureStream(60);
    const recorder = new MediaRecorder(stream, { mimeType: kind.type, videoBitsPerSecond: 16_000_000 });
    const parts: Blob[] = [];
    let raf = 0;
    let failed: Error | null = null;
    const stop = (why?: Error) => {
      failed = why ?? null;
      cancelAnimationFrame(raf);
      if (recorder.state !== "inactive") recorder.stop();
    };
    const hidden = () => document.hidden && stop(new Error("Recording stopped because the tab went to the background. Keep it in front and try again."));
    document.addEventListener("visibilitychange", hidden);
    signal.addEventListener("abort", () => stop(new Error("Cancelled.")));
    recorder.ondataavailable = (e) => e.data.size && parts.push(e.data);
    recorder.onerror = () => stop(new Error("The browser stopped recording."));
    recorder.onstop = () => {
      document.removeEventListener("visibilitychange", hidden);
      stream.getTracks().forEach((track) => track.stop());
      if (failed) reject(failed);
      else resolve(new Blob(parts, { type: kind.type.split(";")[0] }));
    };
    recorder.onstart = () => {
      const from = performance.now();
      const step = (now: number) => {
        const t = (now - from) / 1000;
        if (t >= seconds) return stop();
        draw(c, t);
        progress(t / seconds);
        raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    };
    recorder.start();
  });
}
