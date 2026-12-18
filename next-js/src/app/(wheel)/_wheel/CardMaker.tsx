"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CardAlbum, CardOptions, CardPainter, CardResult, H, MAX_TEXT, MIN_TEXT, W, WheelSize } from "./card";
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
  const bySlug = useMemo(() => new Map(albums.map((a) => [a.slug, a])), [albums]);
  const [slug, setSlug] = useState(albums[0]?.slug ?? "");
  const [saved, setSaved] = useState<Saved>({});
  const [loaded, setLoaded] = useState(false);
  const [counter, setCounter] = useState(false);
  const [find, setFind] = useState("");
  const [result, setResult] = useState<CardResult | null>(null);
  const [busy, setBusy] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<CardPainter | null>(null);

  // The albums either side of one in the list, which is in release order.
  const defaults = (s: string): CardOptions => {
    const i = albums.findIndex((a) => a.slug === s);
    const at = (d: number) => albums[(i + d + albums.length) % albums.length].slug;
    return { wheel: "large", around: [at(-2), at(-1), at(1), at(2)], size: null, color: null };
  };
  const optionsFor = (s: string): CardOptions => ({ ...defaults(s), ...saved[s] });
  const album = bySlug.get(slug);
  const opts = optionsFor(slug);
  const set = (change: Partial<CardOptions>) => setSaved((all) => ({ ...all, [slug]: { ...all[slug], ...change } }));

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
    });
    return () => painter.current?.destroy();
  }, []);
  useEffect(() => {
    if (loaded) localStorage.setItem(STORE, JSON.stringify(saved));
  }, [saved, loaded]);

  const key = JSON.stringify([slug, opts, counter, loaded]);
  useEffect(() => {
    if (!album || !canvas.current || !painter.current) return;
    let stale = false;
    // drawn off screen first, so a slow cover never leaves the preview half painted
    const scratch = document.createElement("canvas");
    painter.current
      .draw(scratch, album, opts, bySlug, counter)
      .then((r) => {
        if (stale || !canvas.current) return;
        canvas.current.getContext("2d")!.drawImage(scratch, 0, 0);
        setResult(r);
      })
      .catch((e) => !stale && setBusy(`Couldn't draw this card: ${e?.message ?? e}`));
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const png = async (a: CardAlbum) => {
    const out = document.createElement("canvas");
    await painter.current!.draw(out, a, optionsFor(a.slug), bySlug); // never with the counter
    return new Promise<Blob>((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/png"));
  };
  const name = (a: CardAlbum) => `${String(albums.indexOf(a) + 1).padStart(2, "0")}-${a.slug}.png`;
  // Phones get the share sheet, which has Save Image, so a card goes straight to Photos.
  const share = async (list: CardAlbum[]) => {
    const files: File[] = [];
    for (const a of list) files.push(new File([await png(a)], name(a), { type: "image/png" }));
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
      if (matchMedia("(pointer: coarse)").matches && typeof navigator.share === "function") {
        setBusy("Getting it ready…");
        if (await share(list)) return setBusy("");
      }
      for (const [i, a] of list.entries()) {
        setBusy(list.length > 1 ? `Exporting ${i + 1} of ${list.length}…` : "Exporting…");
        save(await png(a), a);
        if (list.length > 1) await new Promise((r) => setTimeout(r, 350)); // browsers drop downloads fired together
      }
      setBusy(list.length > 1 ? `Exported ${list.length} cards.` : "");
    } catch (e: any) {
      setBusy(`Export failed: ${e?.message ?? e}`);
    }
  };

  if (!album) return <p className={styles.empty}>No 2026 reviews are published yet.</p>;
  const shown = albums.filter((a) => `${a.album} ${a.artist}`.toLowerCase().includes(find.toLowerCase()));
  const length = album.paras.reduce((n, p) => n + p.reduce((m, r) => m + r.text.length, 0), 0);

  return (
    <div className={styles.root}>
      <aside className={styles.list}>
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
              <button aria-current={a.slug === slug} onClick={() => setSlug(a.slug)}>
                <span>{a.album}</span>
                <small>{a.artist}</small>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <main className={styles.stage}>
        <canvas ref={canvas} width={W} height={H} className={styles.card} aria-label={`Card for ${album.album}`} />
      </main>

      <aside className={styles.panel}>
        <h1>{album.album}</h1>
        <p className={styles.note}>
          {album.artist} · {length.toLocaleString()} characters
        </p>
        <p className={styles.fit} data-cut={result?.cut}>
          {!result
            ? "Drawing…"
            : result.cut
              ? `Too long for one card at ${result.size}px, so it fades out with “Read the rest”.`
              : `The whole review fits at ${result.size}px.`}
        </p>

        <fieldset>
          <legend>Wheel</legend>
          <div className={styles.seg}>
            {SIZES.map(([id, label]) => (
              <button key={id} aria-pressed={opts.wheel === id} onClick={() => set({ wheel: id })}>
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
                  onChange={(e) => set({ around: opts.around.map((s, j) => (j === i ? e.target.value || null : s)) })}
                >
                  <option value="">Empty</option>
                  {albums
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
          <legend>Review text</legend>
          <div className={styles.seg}>
            <button aria-pressed={opts.size === null} onClick={() => set({ size: null })}>
              Auto
            </button>
            <button aria-pressed={opts.size !== null} onClick={() => set({ size: result?.size ?? MIN_TEXT })}>
              Set size
            </button>
          </div>
          {opts.size !== null && (
            <label className={styles.row}>
              <span>{opts.size}px</span>
              <input
                type="range"
                min={22}
                max={MAX_TEXT}
                value={opts.size}
                onChange={(e) => set({ size: Number(e.target.value) })}
              />
            </label>
          )}
          {opts.size !== null && opts.size < MIN_TEXT && (
            <p className={styles.warn}>Under {MIN_TEXT}px is hard to read on a phone.</p>
          )}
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
            <button className={styles.link} onClick={() => set({ color: null })}>
              Use the cover&rsquo;s colour
            </button>
          )}
        </fieldset>

        <label className={styles.check}>
          <input type="checkbox" checked={counter} onChange={(e) => setCounter(e.target.checked)} />
          Show Instagram&rsquo;s 1/X in the preview
        </label>

        <div className={styles.actions}>
          <button className={styles.primary} onClick={() => download([album])}>
            Download PNG
          </button>
          <button onClick={() => download(albums)}>Download all {albums.length}</button>
          <button
            className={styles.link}
            onClick={() => setSaved((all) => Object.fromEntries(Object.entries(all).filter(([s]) => s !== slug)))}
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
