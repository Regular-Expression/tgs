export type Review = {
  slug: string;
  artist: string;
  album: string;
  released: string;
  reviewer: string;
  art: string;
  /** Cover colour as #rrggbb, or null to read it from the art in the browser. */
  color: string | null;
  url: string | null;
  appleUrl: string | null;
};

type RGB = [number, number, number];
type Name = { lines: { words: { text: string; w: number }[]; w: number }[]; px: number };
type Glide = { from: number; to: number; t0: number; ms: number; land: () => void };
type Drag = { at: number; v: number; t: number };

const SLOTS = 20;
const STEP = (Math.PI * 2) / SLOTS;
// The wheel is drawn in its own units around its hub; `k` scales them to the screen. It's drawn with
// the pointer at the bottom, then the whole thing is turned a quarter for the side-on desktop layout.
const R = 262;
const HUB = 42;
const RIM_COVER = 34; // how far outside the rim the covers hang
const REST = 70; // px of scroll spent at the end of a review before the wheel moves
const TURN = 320; // px of scroll for one turn of the wheel
// How far into a turn (px) before letting go carries on rather than springs back. Going back takes a
// firmer pull, so reaching the top of a review doesn't tip you out of it.
const NUDGE_ON = 24;
const NUDGE_BACK = 80;
const FLING = 850; // ms a flung desktop wheel takes to lose most of its speed
const CARRY = 130; // ms of a flick's speed that counts toward the pull above

const DARK = "#3D3564";
const PURPLE = "#7366b4"; // brand purple, a fifth less saturated
// Unpicked wedges: a deepened brand pink (toned down to match) and the purple, dark enough for white names
const WEDGES = ["#9655a9", PURPLE];
const FONT = "TGS Bitcount Wheel";
const NAME_OUTER = 234; // where names meet the rim
const NAME_LEADING = 0.92;
const WORD_GAP = 0.34; // em. Bitcount's own space is nearly twice this and breaks names apart

const mod = (a: number, b: number) => ((a % b) + b) % b;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const ease01 = (v: number) => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};
// Repeatable wobble per wedge, so the hand-drawn lines stay glued to the wheel.
const wobble = (s: number) => {
  const v = Math.sin(s * 127.1) * 43758.5;
  return (v - Math.floor(v)) * 2 - 1;
};
const luminance = (c: RGB) => {
  const [r, g, b] = c.map((x) => {
    const v = x / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * Keep the cover's hue but drop its lightness until white text clears `contrast`.
 * Pale covers turn rich rather than grey because saturation is kept.
 */
export function pageColor(hex: string, contrast = 5.4): RGB {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const d = hi - lo;
  const l0 = (hi + lo) / 2;
  const h = !d ? 0 : hi === r ? mod((g - b) / d, 6) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const s = !d ? 0 : Math.min(0.72, (1.15 * d) / (1 - Math.abs(2 * l0 - 1)));
  const at = (l: number) =>
    [0, 8, 4].map((n) => {
      const k = mod(n + h * 2, 12);
      return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
    }) as RGB;
  let l = Math.max(0.1, l0);
  while (l > 0.02 && 1.05 / (luminance(at(l)) + 0.05) < contrast) l -= 0.005;
  return at(l);
}

/** A new random order, with whatever is at `keep` left where it is. */
function mixed<T>(list: T[], keep: number): T[] {
  const rest = list.filter((_, i) => i !== keep);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  rest.splice(keep, 0, list[keep]);
  return rest;
}

export class Wheel {
  private reviews: Review[]; // in wheel order, which is different on every visit and every shuffle
  private opened: Review; // the album the page opened on
  private layers = new Map<Review, { head: HTMLElement; body: HTMLElement }>();
  private pos: number;
  private target: number;
  private vel = 0;
  private ease = 0.18;
  private calm = 1; // 1 while browsing, 0 in a fast spin: covers only leave the rim when calm
  private spin = false; // the wheel is being thrown; otherwise the page scroll drives everything
  private lap = 0;
  private v = 0; // smoothed scroll position
  private end = 0;
  private starts: number[] = [];
  private reads: number[] = [];
  private held: { review: Review | null; read: number } = { review: null, read: 0 };
  private drag: Drag | null = null;
  private seen = 0; // where `v` was last frame
  private back: number | null = null; // album being turned back to, shown from its top
  private touching = false;
  private touchAlbum = 0; // album under the finger when it went down
  private speed = 0; // native scroll speed, px/ms
  private lastMove = 0;
  private lastTop = 0;
  private lastWheel = 0;
  private hold = 0; // ignore what's left of a trackpad flick until this time
  // While a turn plays itself, native scrolling is off and `v` is ours. iOS keeps its own momentum
  // running and writes it over any scroll position we set, so the two must never run together.
  private frozen = false;
  private glide: Glide | null = null;
  private guard = { top: 0, until: 0 };
  private thawTimer: ReturnType<typeof setTimeout> | undefined;
  private beat = 0;
  private col: RGB | null = null;
  private colKey = "";
  private behind = [document.documentElement, document.body];
  private theme = document.querySelector('meta[name="theme-color"]');
  private themeBefore = this.theme?.getAttribute("content") ?? null;
  private themeTimer: ReturnType<typeof setTimeout> | undefined;

  private k = 1;
  private w = 0;
  private side = false; // wide screens: text on the left, wheel side-on at the right
  private hub = { x: 195, y: 36 }; // units
  private slot = { x: 76, y: 425, size: 106 }; // where the current cover rests, units
  private room = { before: 195, after: 195, behind: 36 }; // hub to the screen edges, units
  private window = 360;

  private raf = 0;
  private loopRaf = 0;
  private last = 0;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private urlTimer: ReturnType<typeof setTimeout> | undefined;
  private images = new Map<Review, HTMLImageElement>();
  private colors = new Map<Review, RGB>();
  private names = new Map<string, Name>();
  private off = new AbortController();
  private resize: ResizeObserver;
  private still = matchMedia("(prefers-reduced-motion: reduce)");

  private page: HTMLElement;
  private track: HTMLElement;
  private pad: HTMLElement;
  private canvas: HTMLCanvasElement;

  constructor(
    private root: HTMLElement,
    private base: string,
    reviews: Review[],
    /** Album to open on, or null for a random one. */
    start: number | null,
    private blink: boolean,
  ) {
    const el = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-${name}]`)!;
    this.page = el("page");
    this.track = el("track");
    this.pad = el("pad");
    this.canvas = el<HTMLCanvasElement>("canvas");
    const [heads, bodies] = [el("heads"), el("bodies")];
    reviews.forEach((review, i) =>
      this.layers.set(review, {
        head: heads.children[i] as HTMLElement,
        body: bodies.children[i] as HTMLElement,
      }),
    );
    // Shuffled here rather than on the server, so a cached page still differs from visit to visit.
    const first = start ?? Math.floor(Math.random() * reviews.length);
    this.reviews = mixed(reviews, first);
    this.opened = reviews[first];
    this.pos = this.target = first;

    this.layout(first);
    this.listen();
    this.resize = new ResizeObserver(() => this.layout(this.current()));
    this.resize.observe(root);
    this.loadFonts();

    let before = 0;
    const loop = (t: number) => {
      this.loopRaf = requestAnimationFrame(loop);
      if (t - before < 33) return;
      before = t;
      this.paintPage();
      const beat = this.blink && !this.still.matches ? Math.floor(t / 520) % 3 : 0;
      if (beat !== this.beat) {
        this.beat = beat;
        if (!this.raf) this.draw();
      }
    };
    this.loopRaf = requestAnimationFrame(loop);
  }

  destroy() {
    this.off.abort();
    this.resize.disconnect();
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.loopRaf);
    clearTimeout(this.idle);
    clearTimeout(this.urlTimer);
    clearTimeout(this.thawTimer);
    clearTimeout(this.themeTimer);
    for (const el of this.behind) el.style.backgroundColor = "";
    if (this.themeBefore) this.theme?.setAttribute("content", this.themeBefore);
  }

  shuffle() {
    clearTimeout(this.idle);
    this.grab();
    // Put the albums in a new order too. The wheel leaves at over a wedge a frame, which hides the swap.
    this.reviews = mixed(this.reviews, this.current());
    this.measure();
    const n = this.reviews.length;
    const from = Math.round(this.pos);
    let by = 18 + Math.floor(Math.random() * 30);
    if (by % n === 0) by++; // always land on something new
    this.ease = 0.05;
    this.target = from + by;
    this.wake();
  }

  private current() {
    return mod(Math.round(this.pos), this.reviews.length);
  }

  // ---- layout ---------------------------------------------------------------

  private async loadFonts() {
    // next/font hashes its family names, which canvas text can't use, so register our own.
    try {
      const face = new FontFace(FONT, "url(/fonts/bitcount-prop-single.ttf) format('truetype')");
      document.fonts.add(await face.load());
    } catch {
      // monospace fallback
    }
    await document.fonts.ready;
    this.names.clear();
    if (!this.off.signal.aborted) this.layout(this.current());
  }

  private layout(album: number) {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    this.glide?.land();
    // Where the reader is, as a distance into (or past the end of) the current review, so that
    // measuring again never moves them: late fonts or a resize can land mid-scroll.
    const place = this.starts.length ? this.at(this.page.scrollTop) : { i: album, read: 0, past: 0 };
    this.w = w;
    this.side = w >= 640 && w / h > 1.1;
    this.root.dataset.layout = this.side ? "side" : "stack";

    // Everything here is in px. Both layouts are measured from the Figma frames (390 and 1280 wide).
    let hubX, hubY, col, colX, headY, cover, bodyY, title: number;
    if (this.side) {
      const s = Math.min(w / 1280, h / 832);
      this.k = (517 / R) * s;
      hubX = w - 85 * s;
      hubY = h * 0.453;
      const free = hubX - (R + 50) * this.k; // left of the pointer
      col = Math.min(free - 2 * clamp(43 * s, 24, 60), 620);
      colX = (free - col) / 2;
      cover = 149 * clamp(s, 0.55, 1.2);
      headY = Math.max(64, h * 0.125);
      bodyY = headY + cover + 8;
      title = cover * 0.31;
    } else {
      this.k = clamp(Math.min(w / 390, h / 844), 0.82, 1.2);
      hubX = w / 2;
      hubY = 36 * this.k;
      col = Math.min(w - 44, 640);
      colX = (w - col) / 2;
      cover = 106 * this.k;
      headY = 372 * this.k;
      bodyY = headY + cover + 6 * this.k;
      title = 38 * this.k;
    }
    const { k } = this;
    this.hub = { x: hubX / k, y: hubY / k };
    this.slot = { x: (colX + cover / 2) / k, y: (headY + cover / 2) / k, size: cover / k };
    this.room = this.side
      ? { before: hubY / k, after: (h - hubY) / k, behind: (w - hubX) / k }
      : { before: hubX / k, after: hubX / k, behind: hubY / k };

    const set = (name: string, px: number) => this.root.style.setProperty(`--${name}`, `${px.toFixed(1)}px`);
    const reach = (R + 58) * k;
    set("pad-x", this.side ? hubX - reach : 0);
    set("pad-h", this.side ? h : hubY + reach);
    set("hub", HUB * 2 * k);
    set("hub-x", hubX);
    set("hub-y", hubY);
    set("head-y", headY);
    set("cover", cover);
    set("col", col);
    set("col-x", colX);
    set("body-y", bodyY);

    const dpr = Math.min(devicePixelRatio || 1, this.side ? 2 : 3);
    const ch = this.side ? h : Math.round(560 * k);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(ch * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${ch}px`;

    for (const { head } of this.layers.values()) this.fitTitle(head, cover, title);
    const measured = this.starts.length > 0;
    this.window = h - bodyY;
    this.measure();
    if (!this.spin) {
      const { i, past } = place;
      const read = past > 0 ? this.readOf(i) : Math.min(place.read, this.readOf(i));
      const behind = this.page.scrollTop - this.v;
      const to = this.from(i) + read + past;
      if (Math.abs(to - this.page.scrollTop) > 0.5) this.page.scrollTop = to;
      this.v = this.seen = this.page.scrollTop - (measured ? behind : 0);
    }
    this.draw();
  }

  /** Lay the reviews end to end down the scroll, in wheel order. */
  private measure() {
    // The list loops: the end of the last review sits above the first one, and the start of the
    // first sits below the last. Resting on either copy swaps it for the real thing (see `land`).
    let y = REST + TURN;
    this.reviews.forEach((review, i) => {
      this.starts[i] = y;
      this.reads[i] = Math.max(0, Math.ceil(this.layers.get(review)!.body.offsetHeight - this.window));
      y += this.reads[i] + REST + TURN;
    });
    this.end = y;
    this.track.style.height = `${y + REST + this.root.clientHeight}px`;
  }

  /** Biggest album name that keeps the whole title within the height of the cover. */
  private fitTitle(head: HTMLElement, height: number, max: number) {
    const title = head.lastElementChild as HTMLElement;
    const album = title.firstElementChild as HTMLElement;
    const fits = () => album.scrollWidth <= album.clientWidth;
    if (this.side) {
      // Desktop keeps to three sizes, so titles look the same from album to album.
      for (const scale of [1, 0.8, 0.64]) {
        album.style.fontSize = `${Math.round(max * scale)}px`;
        if (fits() && title.offsetHeight <= height) return;
      }
      return;
    }
    for (let px = Math.round(max); px >= 18; px--) {
      album.style.fontSize = `${px}px`;
      const oneLine = album.offsetHeight < px * 1.5;
      if (title.offsetHeight <= height && fits() && (oneLine || px <= max * 0.71)) break;
    }
  }

  private readOf(i: number) {
    return this.reads[mod(i, this.reviews.length)];
  }

  /** Where album i starts in the scroll. -1 and n are the looped copies at either end. */
  private from(i: number) {
    if (i < 0) return -this.readOf(i);
    return i < this.starts.length ? this.starts[i] : this.end;
  }

  /** Scroll position -> which album, how far into its review, how far through the turn. */
  private at(v: number) {
    const n = this.reviews.length;
    let i = -1;
    while (i < n && this.from(i + 1) <= v) i++;
    const read = this.readOf(i);
    const u = v - this.from(i);
    return {
      i,
      read: clamp(u, 0, read),
      past: Math.max(0, u - read),
      t: i < n ? Math.max(0, (u - read - REST) / TURN) : 0,
    };
  }

  private freeze() {
    clearTimeout(this.thawTimer);
    this.frozen = true;
    this.page.style.overflowY = "hidden"; // also the one thing that stops iOS momentum dead
  }

  /**
   * Come to rest on album i, `offset` px into its scroll, with all momentum gone. Looped copies and
   * reviews reached by going back are swapped for the real spot here, while nothing else is moving.
   */
  private land(i: number, offset: number) {
    const n = this.reviews.length;
    this.freeze();
    this.glide = null;
    this.back = null;
    this.speed = 0;
    this.lap += Math.floor(i / n);
    const top = Math.round(this.starts[mod(i, n)] + offset);
    this.page.scrollTop = top;
    this.v = this.seen = this.lastTop = top;
    this.hold = performance.now() + 900;
    this.thawTimer = setTimeout(() => {
      this.page.scrollTop = top;
      this.page.style.overflowY = "";
      this.frozen = false;
      this.guard = { top, until: performance.now() + 300 };
    }, 60);
    this.wake();
  }

  /**
   * The reader has let go partway through a turn: stop the native scroll and play the rest. A turn
   * carries on if it was pulled (or flicked) far enough, otherwise it springs back.
   */
  private takeOver() {
    const { i, t } = this.at(this.page.scrollTop);
    if (this.spin || this.frozen || t <= 0) return;
    const { back, goes } = this.pull(i, t);
    const ahead = back ? !goes : goes;
    const end = this.readOf(i) + REST;
    // Springing back to the end of a review keeps its end; going back to one starts at its top.
    if (ahead) this.glideTo(this.from(i + 1), () => this.land(i + 1, 0));
    else this.glideTo(this.from(i) + end, () => this.land(i, back ? 0 : end));
  }

  private glideTo(to: number, land: () => void) {
    const from = this.v;
    const ms = this.still.matches ? 1 : clamp((520 * Math.abs(to - from)) / TURN, 200, 600);
    this.freeze();
    this.glide = { from, to, t0: performance.now(), ms, land };
    this.wake();
  }

  /** Which way the turn after album i is being pulled, and whether that's hard enough. */
  private pull(i: number, t: number, speed = this.speed) {
    const back = this.cameBack(i);
    const depth = back ? (1 - t) * TURN - speed * CARRY : t * TURN + speed * CARRY;
    return { back, goes: depth > (back ? NUDGE_BACK : NUDGE_ON) };
  }

  /** Whether album i is being reached from the one after it. `v` trails the native scroll a little. */
  private cameBack(i: number) {
    return this.back === i || this.v >= this.from(i + 1) - 0.5;
  }

  /** Follow the scroll, noticing when it crosses back into an earlier album. */
  private follow() {
    const { i, t, past } = this.at(this.v);
    if (this.seen >= this.from(i + 1) && this.v < this.seen) this.back = i;
    else if (this.back !== i) this.back = null;
    this.seen = this.v;
    // Moving the scroll under a finger fights the browser, so that waits for it to lift.
    if (this.frozen || this.touching) return;
    if (this.back === i && t === 0) this.land(i, 0);
    else if (i >= this.reviews.length) this.land(i, past);
  }

  // ---- input ----------------------------------------------------------------

  private listen() {
    const { page, pad } = this;
    const { signal } = this.off;
    page.addEventListener(
      "scroll",
      () => {
        if (this.spin || this.frozen) return;
        const now = performance.now();
        const top = page.scrollTop;
        // A last write from momentum that was already in flight when we landed: put it back.
        if (now < this.guard.until && !this.touching && this.lastWheel < this.guard.until - 300) {
          if (Math.abs(top - this.guard.top) > 1) page.scrollTop = this.guard.top;
          return;
        }
        clearTimeout(this.idle);
        if (!this.touching) {
          this.idle = setTimeout(() => {
            this.speed = 0;
            this.takeOver();
          }, 150);
        }
        this.wake();
      },
      { passive: true, signal },
    );
    page.addEventListener(
      "touchstart",
      () => {
        this.touching = true;
        this.speed = 0;
        this.touchAlbum = this.at(page.scrollTop).i;
        clearTimeout(this.idle);
      },
      { passive: true, signal },
    );
    for (const end of ["touchend", "touchcancel"] as const) {
      page.addEventListener(
        end,
        () => {
          this.touching = false;
          if (this.spin || this.frozen) return;
          if (performance.now() - this.lastMove > 60) this.speed = 0;
          const { i, t, read, past } = this.at(page.scrollTop);
          if (t > 0) this.takeOver();
          // Dragged clean through a turn: stop here rather than flying on into the review.
          else if (i !== this.touchAlbum) {
            if (this.cameBack(i)) this.glideTo(this.from(i) + this.readOf(i) + REST, () => this.land(i, 0));
            else this.glideTo(page.scrollTop, () => this.land(i, read + past));
          }
          this.wake();
        },
        { passive: true, signal },
      );
    }

    let tail = 0; // how big recent wheel steps were
    let stamp = 0; // when the last one left the trackpad, which a busy page can't delay
    // Over the review, scrolling is the page's own. Over the wheel, it flips album to album.
    page.addEventListener(
      "wheel",
      (e) => {
        const over = pad.contains(e.target as Node);
        const now = performance.now();
        const size = Math.abs(e.deltaY);
        // After a landing, swallow the flick that caused it. A pause or a fresh push ends that.
        if (e.timeStamp - stamp > 160 || size > tail * 1.5 + 6) this.hold = 0;
        tail = 0.7 * tail + 0.3 * size;
        stamp = e.timeStamp;
        this.lastWheel = now;
        if (!over && !this.spin) {
          if (this.frozen || now < this.hold) e.preventDefault();
          return;
        }
        e.preventDefault();
        if (!over) return;
        this.grab();
        this.ease = 0.18;
        this.target += clamp((e.deltaY + e.deltaX) / 110, -1, 1);
        clearTimeout(this.idle);
        this.idle = setTimeout(() => this.settle(), 130);
        this.wake();
      },
      { passive: false, signal },
    );

    // How far round the wheel the pointer is, in albums. Up is next. Side-on, the wheel is big enough
    // to hold, so it stays under the cursor; on a phone a swipe in either direction turns it.
    const around = (e: PointerEvent, before: number) => {
      if (!this.side) return -(e.clientX + e.clientY) / (R * this.k * STEP * 0.8);
      const a = Math.atan2(e.clientY - this.hub.y * this.k, this.hub.x * this.k - e.clientX) / -STEP;
      return a + Math.round((before - a) / SLOTS) * SLOTS; // carry on past the half-way mark
    };

    pad.addEventListener(
      "pointerdown",
      (e) => {
        if (e.button > 0 || (e.target as Element).closest("button, a")) return;
        clearTimeout(this.idle);
        this.drag = { at: around(e, 0), v: 0, t: e.timeStamp };
        pad.setPointerCapture(e.pointerId);
        // catch a wheel that's still going round
        if (this.spin) this.target = this.pos;
      },
      { signal },
    );
    pad.addEventListener(
      "pointermove",
      (e) => {
        if (!this.drag) return;
        this.grab();
        const at = around(e, this.drag.at);
        const d = at - this.drag.at;
        const dt = Math.max(1, e.timeStamp - this.drag.t);
        this.drag = { at, v: 0.6 * this.drag.v + (0.4 * d) / dt, t: e.timeStamp };
        this.ease = this.side ? 0.7 : 0.45;
        this.target += d;
        this.wake();
      },
      { signal },
    );
    for (const end of ["pointerup", "pointercancel"] as const) {
      pad.addEventListener(
        end,
        (e) => {
          if (!this.drag) return;
          const v = e.timeStamp - this.drag.t > 90 ? 0 : this.drag.v; // held still before letting go
          this.drag = null;
          if (!this.spin) return;
          if (this.side && Math.abs(v) > 0.002) {
            // Let go at the speed it was moving and let friction do the rest.
            this.target = this.pos + clamp(v * FLING, -60, 60);
            this.ease = 16.67 / FLING;
          } else {
            this.target += clamp(v * 320, -12, 12);
            this.ease = 0.1;
          }
          this.settle();
        },
        { signal },
      );
    }
  }

  private grab() {
    if (this.spin) return;
    const { i, read } = this.at(this.v);
    this.held = { review: this.reviews[mod(i, this.reviews.length)], read };
    this.freeze();
    this.glide = null;
    this.spin = true;
    this.target = this.pos;
  }

  private settle() {
    this.target = Math.round(this.target);
    this.wake();
  }

  /** The thrown wheel has stopped: hand control back to the page scroll at that album. */
  private release() {
    const n = this.reviews.length;
    const i = mod(this.target, n);
    this.lap = Math.floor(this.target / n);
    this.spin = false;
    this.land(i, this.reviews[i] === this.held.review ? this.held.read : 0);
  }

  // ---- motion ---------------------------------------------------------------

  private wake() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    // h: frames elapsed at 60fps, so the wheel weighs the same on every screen
    const h = clamp(this.last ? (now - this.last) / 16.67 : 1, 0.1, 6);
    const moving = this.last > 0;
    this.last = now;
    const still = this.still.matches;
    const step = (e: number) => (still ? 1 : 1 - (1 - e) ** h);
    const before = this.pos;
    let busy: boolean;

    if (this.spin) {
      const gap = this.target - this.pos;
      // settle into the last album without a lurch
      const near = 0.08 * Math.max(0, 1 - Math.abs(gap) / 1.5);
      this.pos =
        Math.abs(gap) < 0.002
          ? this.target
          : this.pos + gap * step(Math.max(this.ease, near));
      if (this.pos === this.target && Number.isInteger(this.pos) && !this.drag) this.release();
      busy = this.pos !== this.target;
    } else {
      if (this.glide) {
        const { from, to, t0, ms, land } = this.glide;
        const p = clamp((now - t0) / ms, 0, 1);
        this.v = from + (to - from) * (1 - (1 - p) ** 3);
        this.follow();
        if (p === 1) land();
      } else if (!this.frozen) {
        const top = this.page.scrollTop;
        if (top !== this.lastTop) {
          this.speed = moving ? 0.5 * this.speed + (0.5 * (top - this.lastTop)) / (h * 16.67) : 0;
          this.lastTop = top;
          this.lastMove = performance.now();
        }
        const gap = top - this.v;
        this.v = Math.abs(gap) < 0.3 ? top : this.v + gap * step(0.3);
        this.follow();
        // Momentum (or a key) has run into a turn with no finger down. A trackpad may still be
        // pulling, so there the turn has to be pulled far enough first.
        const { i, t } = this.at(top);
        const pulling = now - this.lastWheel < 140;
        if (t > 0 && !this.touching && (!pulling || this.pull(i, t, 0).goes)) this.takeOver();
      }
      const { i, t } = this.at(this.v);
      this.pos = this.lap * this.reviews.length + i + ease01(t);
      busy = !!this.glide || (!this.frozen && this.v !== this.page.scrollTop);
    }

    this.vel = (this.pos - before) / h;
    const want = still ? 1 : 1 - ease01((Math.abs(this.vel) - 0.2) / 0.25);
    this.calm =
      Math.abs(want - this.calm) < 0.004
        ? want
        : this.calm + (want - this.calm) * step(want < this.calm ? 0.25 : 0.1);
    this.draw();
    if (busy || this.vel !== 0 || this.calm !== 1) this.wake();
    else {
      this.last = 0;
      this.syncUrl();
    }
  };

  /** Keep the address bar on the album being read, so any review can be shared. */
  private syncUrl() {
    clearTimeout(this.urlTimer);
    this.urlTimer = setTimeout(() => {
      const review = this.reviews[this.current()];
      const { slug, album } = review;
      const path = `${this.base}/${slug}`;
      // leave the bare path alone until the reader actually moves on
      const untouched = location.pathname === this.base && review === this.opened;
      if (this.spin || untouched || location.pathname === path) return;
      history.replaceState(history.state, "", path);
      document.title = `That Good Sh*t: ${album}`;
    }, 400);
  }

  // ---- drawing --------------------------------------------------------------

  private draw() {
    const c = this.canvas.getContext("2d");
    if (!c || !this.w) return;
    const s = (this.canvas.width / this.w) * this.k;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.setTransform(s, 0, 0, s, 0, 0);
    c.translate(this.hub.x, this.hub.y); // the hub is the origin from here on
    c.lineJoin = c.lineCap = "round";
    c.strokeStyle = "#000";
    c.save();
    if (this.side) c.rotate(Math.PI / 2);
    this.drawWheel(c);
    this.drawNames(c);
    c.restore();
    this.drawHub(c);
    this.drawCovers(c);
    this.drawPointer(c);
    this.placeText();
  }

  /** Outlines grow more slowly than the wheel, so a big desktop wheel isn't drawn in marker. */
  private line(units: number) {
    return units / Math.max(1, this.k) ** 0.45;
  }

  private rimPath(c: CanvasRenderingContext2D, r: number) {
    c.beginPath();
    for (let s = 0; s <= 96; s++) {
      const a = (s / 96) * Math.PI * 2 - this.pos * STEP;
      const q = r + wobble((s % 96) + 3) * 1.1;
      c.lineTo(Math.sin(a) * q, Math.cos(a) * q);
    }
    c.closePath();
  }

  private drawWheel(c: CanvasRenderingContext2D) {
    const { pos } = this;
    c.save();
    c.shadowColor = "rgba(20,12,44,0.5)";
    c.shadowBlur = 36 * this.k;
    c.shadowOffsetY = 14 * this.k;
    this.rimPath(c, R + 8);
    c.fillStyle = "#000";
    c.fill();
    c.restore();
    this.rimPath(c, R + 8);
    c.fillStyle = PURPLE;
    c.fill();
    c.lineWidth = this.line(3.5);
    c.stroke();

    const near = Math.round(pos);
    const order = Array.from({ length: SLOTS }, (_, n) => n - SLOTS / 2).filter(Boolean);
    for (const n of [...order, 0]) {
      const i = near + n;
      const s = mod(i, SLOTS);
      const a0 = (i - 0.5 - pos) * STEP + wobble(s) * 0.008;
      const a1 = (i + 0.5 - pos) * STEP + wobble((s + 1) % SLOTS) * 0.008;
      c.beginPath();
      c.moveTo(0, 0);
      for (let t = 0; t <= 8; t++) {
        const a = a0 + ((a1 - a0) * t) / 8;
        c.lineTo(Math.sin(a) * (R - 8), Math.cos(a) * (R - 8));
      }
      c.closePath();
      c.fillStyle = n === 0 ? "#fff" : WEDGES[mod(i, 2)];
      c.fill();
      c.lineWidth = this.line(2.5);
      c.stroke();
    }

    // Lights: every third bulb is lit, and the pattern runs round as the wheel turns.
    const beat = Math.floor(pos * 6) + this.beat;
    for (let n = 0; n < SLOTS * 3; n++) {
      const a = (n / 3 - 0.5 - pos) * STEP;
      const y = Math.cos(a) * R;
      if (y < -this.room.behind - 10) continue;
      const lit = mod(n + beat, 3) === 0;
      c.save();
      if (lit) {
        c.shadowColor = "#ffebff";
        c.shadowBlur = 20;
      }
      c.beginPath();
      c.arc(Math.sin(a) * R, y, lit ? 4.2 : 3, 0, 7);
      c.fillStyle = lit ? "#fff" : "#493e82";
      c.fill();
      c.restore();
    }
  }

  /**
   * Biggest size at which a name fits its wedge, on one line or split over two. The wedge narrows
   * toward the hub, so a taller block has to stop further out.
   */
  private fitName(c: CanvasRenderingContext2D, name: string, max: number): Name {
    const key = `${max}|${name}`;
    const known = this.names.get(key);
    if (known) return known;
    c.font = `100px "${FONT}", monospace`;
    const words = name.split(/\s+/).map((text) => ({ text, w: c.measureText(text).width / 100 }));
    const line = (ws: typeof words) => ({
      words: ws,
      w: ws.reduce((sum, { w }) => sum + w, 0) + (ws.length - 1) * WORD_GAP,
    });
    const options = [[line(words)]];
    for (let n = 1; n < words.length; n++) options.push([line(words.slice(0, n)), line(words.slice(n))]);

    let best: Name = { lines: options[0], px: 0 };
    for (const lines of options) {
      const w = Math.max(...lines.map((l) => l.w));
      const tall = 0.72 + (lines.length - 1) * NAME_LEADING;
      let px = max;
      const fits = () => {
        const inner = NAME_OUTER - w * px;
        return inner > HUB + 10 && 2 * inner * Math.tan(STEP / 2) > tall * px + 5;
      };
      while (px > 6 && !fits()) px -= 0.25;
      // a split has to earn its keep: one clean line reads better than two slightly bigger ones
      if (px > best.px * (lines.length > 1 && best.lines.length === 1 ? 1.06 : 1)) best = { lines, px };
    }
    this.names.set(key, best);
    return best;
  }

  private drawNames(c: CanvasRenderingContext2D) {
    const near = Math.round(this.pos);
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    for (let n = -7; n <= 7; n++) {
      const o = near + n - this.pos;
      const name = this.reviews[mod(near + n, this.reviews.length)].album;
      const { lines, px } = this.fitName(c, name, n === 0 ? 27 : 23);
      // Side-on, every name reads upright from the rim in. With the pointer at the bottom, the left
      // half reads in and the right half reads out so nothing hangs upside down, and names fade
      // through the swap as they cross the pointer.
      const flip = !this.side && o > 0.5;
      // Outlying wedges run off the screen, so slide their names in toward the hub while there's room.
      const tall = 0.72 + (lines.length - 1) * NAME_LEADING;
      const inner = Math.max(HUB + 10, (tall * px + 5) / (2 * Math.tan(STEP / 2)));
      const spare = NAME_OUTER - Math.max(...lines.map((l) => l.w)) * px - inner;
      const edge = ((o < 0 ? this.room.before : this.room.after) - 10) / Math.max(0.01, Math.abs(Math.sin(o * STEP)));
      const outer = NAME_OUTER - clamp(NAME_OUTER - edge, 0, Math.max(0, spare));
      c.save();
      c.rotate(Math.PI / 2 - o * STEP + (flip ? 0 : Math.PI));
      c.globalAlpha = this.side ? 1 : Math.min(1, Math.abs(o - 0.5) * 2.5);
      c.fillStyle = c.strokeStyle = n === 0 ? "#000" : "#fff";
      c.font = `${px}px "${FONT}", monospace`;
      c.lineWidth = 0.7 * clamp((26 - px) / 10, 0.4, 1); // dots thin out when small, so ink them in
      lines.forEach((line, i) => {
        let x = flip ? outer - line.w * px : -outer;
        const y = ((i - (lines.length - 1) / 2) * NAME_LEADING + 0.34) * px;
        for (const { text, w } of line.words) {
          c.fillText(text, x, y);
          c.strokeText(text, x, y);
          x += (w + WORD_GAP) * px;
        }
      });
      c.restore();
    }
  }

  private drawHub(c: CanvasRenderingContext2D) {
    c.lineWidth = this.line(3);
    for (const [dy, fill] of [[5, DARK], [0, "#fff"]] as const) {
      c.beginPath();
      c.arc(0, dy, HUB, 0, 7);
      c.fillStyle = fill;
      c.fill();
      c.stroke();
    }
  }

  private drawCovers(c: CanvasRenderingContext2D) {
    const near = Math.round(this.pos);
    // Worked out in the wheel's own frame (x along the rim, y out from the hub), then turned to face
    // the screen, so the covers themselves always stay upright.
    const dx = this.slot.x - this.hub.x;
    const dy = this.slot.y - this.hub.y;
    const slot = this.side ? { x: dy, y: -dx } : { x: dx, y: dy };
    const bunch = this.side ? 1 : 0.9; // pulled in a touch, to stay on a phone screen
    for (const n of [-7, 7, -6, 6, -5, 5, -4, 4, -3, 3, -2, 2, -1, 1, 0]) {
      const o = near + n - this.pos;
      const d = Math.abs(o);
      // e: 0 riding the rim, 1 resting beside the title. Arriving covers move out from the wheel
      // first, swing past the pointer, then across; leaving covers go straight back to the rim.
      const t = Math.max(0, 1 - d);
      const e = ease01(t) * this.calm;
      const rim = Math.max(40, 61 - 7 * d);
      const s = rim + (this.slot.size - rim) * e;
      const a = o * STEP * bunch;
      const rx = Math.sin(a) * (R + RIM_COVER);
      const ry = Math.cos(a) * (R + RIM_COVER);
      const ex = o > 0 ? e ** 1.7 : 1 - (1 - e) ** 2.2;
      const dip = o > 0 ? Math.sin(Math.PI * t) ** 2 * 34 * this.calm : 0;
      const lx = rx + (slot.x - rx) * ex;
      const ly = ry + (slot.y - ry) * e + dip;
      const x = (this.side ? -ly : lx) - s / 2;
      const y = (this.side ? lx : ly) - s / 2;

      c.lineWidth = this.line(3);
      c.fillStyle = DARK;
      c.beginPath();
      c.roundRect(x, y, s, s, 7);
      c.save();
      c.clip();
      const img = this.art(this.reviews[mod(near + n, this.reviews.length)]);
      if (img.complete && img.naturalWidth) c.drawImage(img, x, y, s, s);
      else c.fill();
      c.restore();
      // Black outline on the rim, turning to a thin white one as it comes to rest beside the title.
      c.globalAlpha = 1 - e;
      c.stroke();
      c.globalAlpha = e;
      c.strokeStyle = "#fff";
      c.lineWidth = this.line(2);
      c.stroke();
      c.globalAlpha = 1;
      c.strokeStyle = "#000";
    }
  }

  private drawPointer(c: CanvasRenderingContext2D) {
    const size = 0.5;
    c.lineWidth = this.line(3) / size;
    for (const [drop, fill] of [[4, DARK], [0, "#fff"]] as const) {
      c.save();
      c.translate(0, drop);
      if (this.side) c.rotate(Math.PI / 2);
      c.translate(0, R + 22); // the tip just reaches the picked wedge
      c.rotate(-clamp(this.vel * 2, -0.35, 0.35));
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

  /** Each review is its own layer: it rides up with the scroll, then fades as the wheel turns. */
  private placeText() {
    const n = this.reviews.length;
    const now = this.spin ? null : this.at(this.v);
    for (let i = 0; i < n; i++) {
      const o = mod(i - this.pos + n / 2, n) - n / 2; // + ahead, - behind
      const at = now ? mod(i - now.i + n / 2, n) - n / 2 : 0;
      const read = !now
        ? this.reviews[i] === this.held.review ? this.held.read : 0
        : at === 0 ? (this.back === now.i ? 0 : now.read) : at < 0 ? this.reads[i] : 0;
      const { head, body } = this.layers.get(this.reviews[i])!;
      this.place(head, o * 34, ease01(1 - Math.abs(o) / 0.3) * this.calm);
      this.place(body, o * 90 - read, ease01(1 - Math.abs(o) / (this.side ? 0.28 : 0.44)) * this.calm);
    }
  }

  private place({ style }: HTMLElement, y: number, alpha: number) {
    const shown = alpha > 0.004;
    style.visibility = shown ? "visible" : "hidden";
    if (!shown) return;
    style.opacity = String(alpha);
    style.transform = `translateY(${y.toFixed(2)}px)`;
  }

  // ---- cover art and colour ---------------------------------------------------

  private art(review: Review) {
    let img = this.images.get(review);
    if (!img) {
      img = new Image();
      img.onload = () => !this.off.signal.aborted && !this.raf && this.draw();
      img.src = review.art;
      this.images.set(review, img);
    }
    return img;
  }

  private color(review: Review): RGB {
    const known = this.colors.get(review);
    if (known) return known;
    const { color, art } = review;
    const first = pageColor(color ?? DARK);
    this.colors.set(review, first);
    if (!color) {
      readColor(art).then((hex) => hex && this.colors.set(review, pageColor(hex)));
    }
    return first;
  }

  /** The page takes the cover's colour and blends to the next one as the wheel turns. */
  private paintPage() {
    const n = this.reviews.length;
    const f = Math.floor(this.pos);
    const a = this.color(this.reviews[mod(f, n)]);
    const b = this.color(this.reviews[mod(f + 1, n)]);
    const want = a.map((x, i) => x + (b[i] - x) * ease01(this.pos - f)) as RGB;
    this.col =
      this.col && !this.still.matches
        ? (this.col.map((x, i) => x + (want[i] - x) * 0.14) as RGB)
        : want;
    const key = this.col.map(Math.round).join(",");
    if (key === this.colKey) return;
    this.colKey = key;
    this.root.style.backgroundColor = `rgb(${key})`;
    // The page behind it too: Safari paints its bars, and the Duo's surround, from the body.
    for (const el of this.behind) el.style.backgroundColor = `rgb(${key})`;
    // Older Safari and Chrome use this instead. It crosses into the browser's own UI, so go easy.
    this.themeTimer ??= setTimeout(() => {
      this.themeTimer = undefined;
      this.theme?.setAttribute("content", `rgb(${this.colKey})`);
    }, 80);
  }
}

/** Most common colour in a cover, favouring saturated ones over greys. */
async function readColor(src: string): Promise<string | null> {
  const load = (url: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  try {
    const img = await load(src).catch(() => load(`/api/image-proxy?url=${encodeURIComponent(src)}`));
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const c = canvas.getContext("2d", { willReadFrequently: true })!;
    c.drawImage(img, 0, 0, size, size);
    const { data } = c.getImageData(0, 0, size, size);
    const bins = new Map<number, [number, number, number, number]>();
    for (let p = 0; p < data.length; p += 4) {
      const [r, g, b] = [data[p], data[p + 1], data[p + 2]];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const weight = 0.25 + (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
      const bin = bins.get(key) ?? [0, 0, 0, 0];
      bins.set(key, [bin[0] + r * weight, bin[1] + g * weight, bin[2] + b * weight, bin[3] + weight]);
    }
    const [r, g, b, total] = [...bins.values()].sort((x, y) => y[3] - x[3])[0];
    return "#" + [r, g, b].map((x) => Math.round(x / total).toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}
