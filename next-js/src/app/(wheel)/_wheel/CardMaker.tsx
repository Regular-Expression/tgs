"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CardAlbum,
  CardOptions,
  CardPainter,
  CardResult,
  Format,
  H,
  MAX_TEXT,
  MIN_TEXT,
  W,
  WheelSize,
} from "./card";
import styles from "./cards.module.css";

const STORE = "tgs-card-maker";
const SIZES: [WheelSize, string][] = [
  ["off", "Off"],
  ["thin", "Thin"],
  ["large", "Large"],
];
const SLOTS = ["Far left", "Left", "Right", "Far right"];

type Saved = Record<string, Partial<CardOptions>>;

export default function CardMaker({ albums }: { albums: CardAlbum[] }) {
  // every picker reads A to Z; which albums sit round the wheel by default is still random
  const sorted = useMemo(
    () =>
      [...albums].sort((a, b) =>
        a.album.localeCompare(b.album, "en", { sensitivity: "base" }),
      ),
    [albums],
  );
  const bySlug = useMemo(
    () => new Map(albums.map((a) => [a.slug, a])),
    [albums],
  );
  const [slug, setSlug] = useState(sorted[0]?.slug ?? "");
  const [saved, setSaved] = useState<Saved>({});
  const [loaded, setLoaded] = useState(false);
  const [counter, setCounter] = useState(false);
  const [format, setFormat] = useState<Format>("post");
  const [find, setFind] = useState("");
  const [listed, setListed] = useState(true); // the review list can be folded away
  const [result, setResult] = useState<CardResult | null>(null);
  const [busy, setBusy] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<CardPainter | null>(null);

  // Four other albums at random, the same four each time for a given album.
  const defaults = (s: string): CardOptions => {
    let seed = [...s].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const rest = albums.filter((a) => a.slug !== s).map((a) => a.slug);
    const around: (string | null)[] = [];
    while (around.length < 4) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      around.push(rest.splice(seed % rest.length, 1)[0] ?? null);
    }
    return { wheel: "large", around, size: null, color: null };
  };
  const optionsFor = (s: string): CardOptions => ({
    ...defaults(s),
    ...saved[s],
  });
  const album = bySlug.get(slug);
  const opts = optionsFor(slug);
  const set = (change: Partial<CardOptions>) =>
    setSaved((all) => ({ ...all, [slug]: { ...all[slug], ...change } }));

  useEffect(() => {
    painter.current = new CardPainter();
    // read after the first paint, so the server's page and the browser's first one match
    queueMicrotask(() => {
      try {
        setSaved(JSON.parse(localStorage.getItem(STORE) ?? "{}"));
      } catch {
        // start fresh
      }
      setLoaded(true);
      if (matchMedia("(max-width: 820px)").matches) setListed(false);
    });
    return () => painter.current?.destroy();
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(STORE, JSON.stringify(saved));
  }, [saved, loaded]);

  const key = JSON.stringify([slug, opts, counter, loaded, format]);
  useEffect(() => {
    if (!album || !canvas.current || !painter.current) return;
    let stale = false;
    // drawn off screen first, so a slow cover never leaves the preview half painted
    const scratch = document.createElement("canvas");
    painter.current
      .draw(scratch, album, opts, bySlug, counter, format)
      .then((r) => {
        if (stale || !canvas.current) return;
        canvas.current.width = scratch.width;
        canvas.current.height = scratch.height;
        canvas.current.getContext("2d")!.drawImage(scratch, 0, 0);
        setResult(r);
      })
      .catch(
        (e) => !stale && setBusy(`Couldn't draw this card: ${e?.message ?? e}`),
      );
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const png = async (a: CardAlbum) => {
    const out = document.createElement("canvas");
    await painter.current!.draw(
      out,
      a,
      optionsFor(a.slug),
      bySlug,
      false,
      format,
    ); // never with the counter
    return new Promise<Blob>((ok, no) =>
      out.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/png"),
    );
  };
  const name = (a: CardAlbum) =>
    `${String(albums.indexOf(a) + 1).padStart(2, "0")}-${a.slug}${format === "story" ? "-story" : ""}.png`;
  // Phones get the share sheet, which has Save Image, so a card goes straight to Photos.
  const share = async (list: CardAlbum[]) => {
    const files: File[] = [];
    for (const a of list)
      files.push(new File([await png(a)], name(a), { type: "image/png" }));
    if (!navigator.canShare?.({ files })) return false;
    try {
      await navigator.share({ files });
    } catch (e: any) {
      if (e?.name !== "AbortError") return false; // closing the sheet isn't a failure
    }
    return true;
  };
  const save = (blob: Blob, a: CardAlbum) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name(a);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  };
  const download = async (list: CardAlbum[]) => {
    try {
      if (
        matchMedia("(pointer: coarse)").matches &&
        typeof navigator.share === "function"
      ) {
        setBusy("Getting it ready…");
        if (await share(list)) return setBusy("");
      }
      for (const [i, a] of list.entries()) {
        setBusy(
          list.length > 1
            ? `Exporting ${i + 1} of ${list.length}…`
            : "Exporting…",
        );
        save(await png(a), a);
        if (list.length > 1) await new Promise((r) => setTimeout(r, 350)); // browsers drop downloads fired together
      }
      setBusy(list.length > 1 ? `Exported ${list.length} cards.` : "");
    } catch (e: any) {
      setBusy(`Export failed: ${e?.message ?? e}`);
    }
  };

  if (!album)
    return <p className={styles.empty}>No 2026 reviews are published yet.</p>;
  const shown = sorted.filter((a) =>
    `${a.album} ${a.artist} ${a.reviewer}`
      .toLowerCase()
      .includes(find.toLowerCase()),
  );
  const length = album.paras.reduce(
    (n, p) => n + p.reduce((m, r) => m + r.text.length, 0),
    0,
  );

  // text size: first thing in the settings on desktop, above everything on a phone
  const sizer = (where: string) => (
    <fieldset className={where}>
      <legend>Review text</legend>
      <label className={styles.row}>
        <span>{opts.size ?? result?.size ?? MIN_TEXT}px</span>
        <input
          type="range"
          min={22}
          max={MAX_TEXT}
          value={opts.size ?? result?.size ?? MIN_TEXT}
          onChange={(e) => set({ size: Number(e.target.value) })}
        />
      </label>
      <button
        className={styles.link}
        disabled={opts.size === null}
        onClick={() => set({ size: null })}
      >
        Auto size
      </button>
    </fieldset>
  );

  return (
    <div className={styles.root} data-listed={listed}>
      <aside className={styles.list}>
        {sizer(styles.phone)}
        <div className={styles.bar}>
          <div className={styles.seg} role="group" aria-label="Size to make">
            <button
              aria-pressed={format === "post"}
              onClick={() => setFormat("post")}
            >
              Post
            </button>
            <button
              aria-pressed={format === "story"}
              onClick={() => setFormat("story")}
            >
              Story
            </button>
          </div>
          <button
            className={styles.fold}
            aria-expanded={listed}
            onClick={() => setListed(!listed)}
          >
            <span>{listed ? "Hide reviews" : album.album}</span>
            <svg viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 4l4 4 4-4" />
            </svg>
          </button>
        </div>
        {listed && (
          <>
            <input
              className={styles.find}
              type="search"
              placeholder={`Find in ${albums.length} reviews`}
              aria-label="Find a review"
              value={find}
              onChange={(e) => setFind(e.target.value)}
            />
            <ul>
              {shown.map((a) => (
                <li key={a.slug}>
                  <button
                    aria-current={a.slug === slug}
                    onClick={() => {
                      setSlug(a.slug);
                      // on a phone the list is in the way once you've picked
                      if (matchMedia("(max-width: 820px)").matches)
                        setListed(false);
                    }}
                  >
                    <span>{a.album}</span>
                    <small>{a.artist}</small>
                    <small>Review by {a.reviewer}</small>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>

      <main className={styles.stage}>
        <canvas
          ref={canvas}
          width={W}
          height={H}
          className={styles.card}
          aria-label={`Card for ${album.album}`}
        />
      </main>

      <aside className={styles.panel}>
        <h1>{album.album}</h1>
        <p className={styles.note}>
          {album.artist} · {length.toLocaleString()} characters
          {result?.cut && (
            <span className={styles.warn}> · Full review only on site</span>
          )}
        </p>

        {sizer(styles.desk)}

        <fieldset>
          <legend>Wheel</legend>
          <div className={styles.seg}>
            {SIZES.map(([id, label]) => (
              <button
                key={id}
                aria-pressed={opts.wheel === id}
                onClick={() => set({ wheel: id })}
              >
                {label}
              </button>
            ))}
          </div>
          {opts.wheel === "large" &&
            SLOTS.map((label, i) => (
              <label key={label} className={styles.row}>
                <span>{label}</span>
                <select
                  value={opts.around[i] ?? ""}
                  onChange={(e) =>
                    set({
                      around: opts.around.map((s, j) =>
                        j === i ? e.target.value || null : s,
                      ),
                    })
                  }
                >
                  <option value="">Empty</option>
                  {sorted
                    .filter((a) => a.slug !== slug)
                    .map((a) => (
                      <option key={a.slug} value={a.slug}>
                        {a.album}
                      </option>
                    ))}
                </select>
              </label>
            ))}
        </fieldset>

        <fieldset>
          <legend>Background</legend>
          <label className={styles.row}>
            <span>{opts.color ? "Custom" : "From the cover"}</span>
            <input
              type="color"
              value={opts.color ?? result?.color ?? "#3d3564"}
              onChange={(e) => set({ color: e.target.value })}
            />
          </label>
          {opts.color && (
            <button
              className={styles.link}
              onClick={() => set({ color: null })}
            >
              Use the cover&rsquo;s colour
            </button>
          )}
        </fieldset>

        <label className={styles.check}>
          <input
            type="checkbox"
            checked={counter && format === "post"}
            disabled={format === "story"}
            onChange={(e) => setCounter(e.target.checked)}
          />
          Show Instagram&rsquo;s 1/X in the preview
        </label>

        <div className={styles.actions}>
          <button className={styles.primary} onClick={() => download([album])}>
            Download PNG
          </button>
          <button onClick={() => download(albums)}>
            Download all {albums.length}
          </button>
          <button
            className={styles.link}
            onClick={() =>
              setSaved((all) =>
                Object.fromEntries(
                  Object.entries(all).filter(([s]) => s !== slug),
                ),
              )
            }
          >
            Reset this card
          </button>
        </div>
        <p className={styles.note} role="status">
          {busy}
        </p>
      </aside>
    </div>
  );
}
