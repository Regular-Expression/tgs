import { glass } from "./glass";
import { Frame, Look, R, STEP } from "./look";
import { pageColor, readColor } from "./wheel";

// Draws one 1080x1440 Instagram card for a year-end review: the wheel across the top (optional), the
// cover and title, then the review. Used by the card maker at /feature/2026/export.

export type Run = { text: string; em?: boolean };
export type CardAlbum = {
  slug: string;
  album: string;
  artist: string;
  released: string;
  reviewer: string;
  art: string;
  paras: Run[][];
};
export type WheelSize = "off" | "thin" | "large";
export type CardOptions = {
  wheel: WheelSize;
  /** Albums in the slices either side of this one, left to right. Large wheel only. */
  around: (string | null)[];
  /** Review text in px, or null to use the biggest that fits. */
  size: number | null;
  /** Background as #rrggbb, or null to take it from the cover. */
  color: string | null;
};
export type CardResult = { size: number; cut: boolean; color: string };

export const W = 1080;
export const H = 1440;
export type Format = "post" | "story";
/** A story is the post moved down, with more wheel above and the review running on below. Sized for 19.5:9
 * phones (every iPhone since the X bar the SE), where the story's header overlaps about the top 125px of the
 * image and the reply bar sits underneath it, not over it. */
export const STORY = { height: 1920, down: 130, foot: 80 };
export const MAX_TEXT = 47;
export const MIN_TEXT = 28; // about 10pt on a phone; below this a review is cut short instead

const M = 60; // side margin
const K = 2.77; // wheel units to card px
const LOGO = "https://cdn.sanity.io/images/fnvy29id/tgs/6e0d6fefaf95cf0e570f958d10c13cf66265735a-1266x750.png?h=300";
const TITLE = "TGS Card Title";
const LEADING = 1.36;
// Where things sit for each wheel size: the wheel's lowest point, then the cover's top, its size and
// the biggest the title may be.
const LAYOUT = {
  off: { bottom: 0, top: 150, cover: 250, title: 104 },
  thin: { bottom: 160, top: 226, cover: 190, title: 92 },
  large: { bottom: 335, top: 473, cover: 210, title: 76 },
};
const FOOT = 112; // kept clear at the bottom for the footer
const FADE = [310, 160]; // a cut review fades out between these, measured up from the bottom

type Word = { pieces: { text: string; em: boolean; w: number }[]; w: number };
type Ctx = CanvasRenderingContext2D;

const hex = (rgb: number[]) => "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

export class CardPainter {
  private gl = document.createElement("canvas");
  private look: Look;
  private off = new AbortController();
  private roc = "sans-serif";
  private images = new Map<string, Promise<HTMLImageElement>>();
  private colors = new Map<string, Promise<string>>();
  private fonts: Promise<unknown>;

  constructor() {
    this.look = glass(this.gl, () => {}, this.off.signal);
    // next/font hashes its family names; canvas text needs the real one, and our own copy of the title font
    this.roc = getComputedStyle(document.body).getPropertyValue("--font-roc").trim() || this.roc;
    const title = new FontFace(TITLE, "url(/fonts/bitcount-prop-single.ttf) format('truetype')");
    this.fonts = Promise.all([
      title.load().then((f) => document.fonts.add(f)),
      document.fonts.load(`400 28px ${this.roc}`),
      document.fonts.load(`500 28px ${this.roc}`),
    ]).catch(() => {});
  }

  destroy() {
    this.off.abort();
  }

  private image(src: string) {
    let img = this.images.get(src);
    if (!img) {
      const load = (url: string) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image();
          i.crossOrigin = "anonymous"; // or the canvas can't be exported
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = url;
        });
      img = load(src).catch(() => load(`/api/image-proxy?url=${encodeURIComponent(src)}`));
      this.images.set(src, img);
    }
    return img;
  }

  /** The colour the site gives this cover's page. */
  coverColor(art: string) {
    let color = this.colors.get(art);
    if (!color) {
      color = readColor(art).then((c) => hex(pageColor(c ?? "#3D3564")));
      this.colors.set(art, color);
    }
    return color;
  }

  private font(px: number, weight = 400, italic = false) {
    return `${italic ? "italic " : ""}${weight} ${px}px ${this.roc}`;
  }

  async draw(
    canvas: HTMLCanvasElement,
    album: CardAlbum,
    opts: CardOptions,
    albums: Map<string, CardAlbum>,
    counter = false,
    format: Format = "post",
  ): Promise<CardResult> {
    await this.fonts;
    const lay = LAYOUT[opts.wheel];
    const color = opts.color ?? (await this.coverColor(album.art));
    const [cover, logo] = await Promise.all([this.image(album.art), this.image(LOGO)]);
    const around = opts.wheel === "large" ? opts.around.map((s) => (s ? (albums.get(s) ?? null) : null)) : [];
    const rim = await Promise.all(around.map((a) => (a ? this.image(a.art) : null)));

    const story = format === "story";
    const down = story ? STORY.down : 0;
    canvas.width = W;
    canvas.height = story ? STORY.height : H;
    const c = canvas.getContext("2d")!;
    c.fillStyle = color;
    c.fillRect(0, 0, W, canvas.height);
    c.textBaseline = "alphabetic";

    // where the card ends, in the post's own coordinates
    const end = story ? STORY.height - down - STORY.foot : H;
    const fade = [end - FADE[0], end - FADE[1]];
    if (opts.wheel !== "off") this.wheel(c, lay.bottom + down, color, album, around, rim, story);
    c.translate(0, down); // everything else is laid out as on a post
    c.drawImage(logo, M - 4, 33, 122, 72);
    this.header(c, album, cover, lay);

    // the review: as big as fits, down to MIN_TEXT; past that it runs on and fades out
    const top = lay.top + lay.cover + 34;
    const room = end - FOOT - top;
    let size = opts.size ?? MAX_TEXT;
    let lines = this.wrap(c, album.paras, size);
    while (opts.size === null && size > MIN_TEXT && lines.height > room) lines = this.wrap(c, album.paras, --size);
    const cut = lines.height > room;
    c.fillStyle = "#fff";
    for (const line of lines.rows) {
      const y = top + line.y;
      if (y - size > (cut ? fade[1] : end)) break;
      let x = M;
      for (const word of line.words) {
        for (const piece of word.pieces) {
          c.font = this.font(size, 400, piece.em);
          c.fillText(piece.text, x, y);
          x += piece.w;
        }
        x += lines.space;
      }
    }
    if (cut) {
      const veil = c.createLinearGradient(0, fade[0], 0, fade[1]);
      veil.addColorStop(0, color + "00");
      veil.addColorStop(1, color);
      c.fillStyle = veil;
      c.fillRect(0, fade[0], W, fade[1] - fade[0]);
      c.fillStyle = color;
      c.fillRect(0, fade[1], W, canvas.height);
      c.fillStyle = "#fff";
      c.font = this.font(34, 700);
      c.textAlign = "center";
      c.fillText("Read the rest on thatgoodsht.com →", W / 2, end - 114);
    }
    c.fillStyle = "#fff";
    c.font = this.font(26, 500);
    c.textAlign = "left";
    c.fillText("Top 50 Albums of 2026", M, end - 59);
    c.textAlign = "right";
    c.fillText(`Written by ${album.reviewer}`, W - M, end - 59);
    c.textAlign = "left";

    if (counter && !story) {
      // Instagram's own 1/X, to check the logo lines up with it. Never exported.
      c.fillStyle = "rgba(0,0,0,0.62)";
      c.beginPath();
      c.roundRect(W - 33 - 112, 33, 112, 72, 36);
      c.fill();
      c.fillStyle = "#fff";
      c.font = "34px system-ui, sans-serif";
      c.textAlign = "center";
      c.fillText("1/4", W - 33 - 56, 81);
      c.textAlign = "left";
    }
    return { size, cut, color };
  }

  /** The site's wheel coming in from the top, this album's slice lit in its colour. */
  private wheel(c: Ctx, bottom: number, color: string, album: CardAlbum, around: (CardAlbum | null)[], rim: (HTMLImageElement | null)[], story = false) {
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    const hi = Math.max(...rgb, 1);
    const frame: Frame = {
      pos: 0,
      vel: 0,
      side: false,
      k: K,
      width: W,
      hub: { x: W / 2 / K, y: (bottom - (R + 13) * K) / K },
      beat: 0,
      press: 0,
      flick: 0,
      light: rgb.map((v) => v / hi + (1 - v / hi) * 0.42),
    };
    this.gl.width = W;
    this.gl.height = bottom + 320; // room for the shadow to fade out
    c.save();
    c.scale(K, K);
    c.translate(frame.hub.x, frame.hub.y);
    this.look.wheel(c, frame); // draws on the WebGL canvas, or straight here if there's no WebGL
    c.restore();
    c.drawImage(this.gl, 0, 0);
    if (!around.length) return;

    c.save();
    c.scale(K, K);
    c.translate(frame.hub.x, frame.hub.y);
    const slots = [around[0], around[1], album, around[2], around[3]];
    c.font = this.font(16, 500);
    slots.forEach((a, i) => {
      const n = i - 2;
      // on a story the logo sits where the far left name would be
      if (!a || (story && n === -2)) return;
      let name = a.album;
      if (c.measureText(name).width > 100) {
        while (name.length > 1 && c.measureText(name + "…").width > 100) name = name.slice(0, -1).trim();
        name += "…";
      }
      c.save();
      c.rotate(Math.PI / 2 - n * STEP + (n > 0 ? 0 : Math.PI));
      c.fillStyle = n ? "#e9e5f1" : "#160d1e";
      c.fillText(name, n > 0 ? 238 - c.measureText(name).width : -238, 6);
      c.restore();
    });
    for (const i of [0, 3, 1, 2]) {
      const img = rim[i];
      if (!img) continue;
      const n = i < 2 ? i - 2 : i - 1;
      const a = n * STEP * 0.92;
      const z = Math.abs(n) === 1 ? 56 : 50;
      this.look.cover(c, frame, img, Math.sin(a) * (R + 42) - z / 2, Math.cos(a) * (R + 42) - z / 2, z, 0);
    }
    c.restore();
  }

  private header(c: Ctx, album: CardAlbum, cover: HTMLImageElement, lay: (typeof LAYOUT)[WheelSize]) {
    const { top, cover: z } = lay;
    c.save();
    c.beginPath();
    c.roundRect(M, top, z, z, 16);
    c.clip();
    c.drawImage(cover, M, top, z, z);
    c.restore();
    c.strokeStyle = "#fff";
    c.lineWidth = 4;
    c.beginPath();
    c.roundRect(M + 2, top + 2, z - 4, z - 4, 14);
    c.stroke();

    // Title, artist and date as one block, centred on the cover. The title is as big as fits in two lines.
    const x = M + z + 34;
    const width = W - M - x;
    const words = album.album.split(/\s+/);
    const under = 10 + 36 * 1.15 + 10 + 28 * 1.2;
    let px = lay.title;
    let rows: string[][] = [words];
    for (; px > 36; px -= 2) {
      c.font = `${px}px "${TITLE}", monospace`;
      const gap = c.measureText(" ").width - 0.28 * px; // Bitcount's space is a full character wide
      const wide = (ws: string[]) => ws.reduce((s, w) => s + c.measureText(w).width, 0) + gap * (ws.length - 1);
      rows = [words];
      if (wide(words) > width) {
        let best = Infinity;
        for (let i = 1; i < words.length; i++) {
          const split = [words.slice(0, i), words.slice(i)];
          const most = Math.max(...split.map(wide));
          if (most < best) [best, rows] = [most, split];
        }
      }
      if (Math.max(...rows.map(wide)) <= width && rows.length * px * 0.96 + under <= z) break;
    }
    c.font = `${px}px "${TITLE}", monospace`;
    const gap = c.measureText(" ").width - 0.28 * px;
    let y = top + (z - (rows.length * px * 0.96 + under)) / 2;
    c.fillStyle = "#fff";
    for (const row of rows) {
      let at = x;
      for (const word of row) {
        c.fillText(word, at, y + px * 0.8);
        at += c.measureText(word).width + gap;
      }
      y += px * 0.96;
    }
    c.font = this.font(36, 500);
    let artist = album.artist;
    while (artist.length > 1 && c.measureText(artist).width > width) artist = artist.slice(0, -2).trim() + "…";
    c.fillText(artist, x, y + 10 + 33);
    c.font = this.font(28);
    c.fillText(album.released, x, y + 10 + 36 * 1.15 + 10 + 27);
  }

  /** Break the review into lines. Italics change a word's width, so each piece is measured in its own font. */
  private wrap(c: Ctx, paras: Run[][], px: number) {
    const width = W - 2 * M;
    c.font = this.font(px);
    const space = c.measureText(" ").width;
    const rows: { y: number; words: Word[] }[] = [];
    let y = (LEADING - 1) * px * 0.5 + px * 0.82; // first baseline
    for (const para of paras) {
      const words: Word[] = [];
      let word: Word | null = null;
      for (const run of para) {
        c.font = this.font(px, 400, !!run.em);
        for (const part of run.text.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) {
            word = null;
            continue;
          }
          if (!word) words.push((word = { pieces: [], w: 0 }));
          const w = c.measureText(part).width;
          word.pieces.push({ text: part, em: !!run.em, w });
          word.w += w;
        }
      }
      let line: Word[] = [];
      let used = 0;
      for (const w of words) {
        if (line.length && used + space + w.w > width) {
          rows.push({ y, words: line });
          y += px * LEADING;
          line = [];
          used = 0;
        }
        used += (line.length ? space : 0) + w.w;
        line.push(w);
      }
      if (line.length) {
        rows.push({ y, words: line });
        y += px * LEADING;
      }
      y += px * 0.6; // between paragraphs
    }
    return { rows, space, height: y - px * 0.6 - px * 0.82 - (LEADING - 1) * px * 0.5 };
  }
}
