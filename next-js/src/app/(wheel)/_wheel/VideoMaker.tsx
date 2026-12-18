"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import styles from "./video.module.css";
import { BEAT, H, MOST, SIDES, VideoAlbum, VideoPainter, W, record, videoType } from "./video";

const STORE = "tgs-video-maker";
const WHERE = ["Wheel left", "Wheel bottom", "Wheel right"];

/** Every album in exactly one of the three parts: saved order first, anything new on the shortest. */
function sorted(saved: unknown, albums: VideoAlbum[]): string[][] {
  const known = new Set(albums.map((a) => a.slug));
  const groups: string[][] = [[], [], []];
  if (Array.isArray(saved))
    saved.slice(0, 3).forEach((list, g) => {
      for (const slug of Array.isArray(list) ? list : []) if (known.delete(slug)) groups[g].push(slug);
    });
  const even = Math.ceil(albums.length / 3);
  for (const a of albums) {
    if (!known.has(a.slug)) continue;
    const g = groups.findIndex((list) => list.length < even);
    groups[g < 0 ? 2 : g].push(a.slug);
  }
  return groups;
}

type Drop = { part: number; before: string | null };

export default function VideoMaker({ albums }: { albums: VideoAlbum[] }) {
  const bySlug = useMemo(() => new Map(albums.map((a) => [a.slug, a])), [albums]);
  const [groups, setGroups] = useState(() => sorted(null, albums));
  const [loaded, setLoaded] = useState(false);
  const [shown, setShown] = useState<number | null>(null); // the part whose video is open
  const [busy, setBusy] = useState("");
  const [recording, setRecording] = useState(false);
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useRef<VideoPainter | null>(null);
  const cancel = useRef<AbortController | null>(null);

  const lists = useMemo(() => groups.map((g) => g.map((s) => bySlug.get(s)!).filter(Boolean)), [groups, bySlug]);

  useEffect(() => {
    painter.current = new VideoPainter();
    // read after the first paint, so the server's page and the browser's first one match
    queueMicrotask(() => {
      try {
        setGroups(sorted(JSON.parse(localStorage.getItem(STORE) ?? "null"), albums));
      } catch {
        // start fresh
      }
      setLoaded(true);
    });
    return () => {
      cancel.current?.abort();
      painter.current?.destroy();
    };
  }, [albums]);
  useEffect(() => {
    if (loaded) localStorage.setItem(STORE, JSON.stringify(groups));
  }, [groups, loaded]);

  // The open video plays on a loop. A recording takes the canvas over while it runs.
  useEffect(() => {
    const c = canvas.current?.getContext("2d");
    if (shown === null || !c || !painter.current || recording) return;
    const list = lists[shown];
    painter.current.load(list);
    const from = performance.now();
    let raf = 0;
    const play = (now: number) => {
      painter.current!.frame(c, SIDES[shown], shown + 1, list, ((now - from) / 1000) % (list.length * BEAT || 1));
      raf = requestAnimationFrame(play);
    };
    raf = requestAnimationFrame(play);
    return () => cancelAnimationFrame(raf);
  }, [lists, shown, recording]);

  /** Puts `slug` in part `g` before `before`, or at its end. */
  const move = (slug: string, g: number, before: string | null) =>
    setGroups((all) => {
      if (slug === before) return all;
      const next = all.map((list) => list.filter((s) => s !== slug));
      const at = before ? next[g].indexOf(before) : -1;
      next[g].splice(at < 0 ? next[g].length : at, 0, slug);
      return next;
    });
  const shuffle = () => {
    const all = albums.map((a) => a.slug);
    for (let i = all.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [all[i], all[j]] = [all[j], all[i]];
    }
    const even = Math.ceil(all.length / 3);
    setGroups([all.slice(0, even), all.slice(even, even * 2), all.slice(even * 2)]);
  };

  // Dragging is by the handle and done with pointer events, so it works under a thumb as well as a mouse.
  const under = (x: number, y: number): Drop | null => {
    const el = document.elementFromPoint(x, y);
    const column = el?.closest<HTMLElement>("[data-part]");
    if (!column) return null;
    const row = el?.closest<HTMLElement>("[data-slug]");
    if (!row) return { part: Number(column.dataset.part), before: null };
    const box = row.getBoundingClientRect();
    // the lower half of a row means after it
    const after = y > box.top + box.height / 2;
    const next = after ? (row.nextElementSibling as HTMLElement | null)?.dataset.slug : row.dataset.slug;
    return { part: Number(column.dataset.part), before: next ?? null };
  };
  const grab = (e: React.PointerEvent<HTMLButtonElement>, slug: string) => {
    if (recording) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragged(slug);
  };
  const drag = (e: React.PointerEvent) => {
    if (!dragged) return;
    setDrop(under(e.clientX, e.clientY));
    // near the top or bottom edge the page follows
    const edge = e.clientY < 70 ? -1 : e.clientY > innerHeight - 70 ? 1 : 0;
    if (edge) (e.currentTarget.closest(`.${styles.root}`) as HTMLElement | null)?.scrollBy(0, edge * 18);
  };
  const let_go = (e: React.PointerEvent) => {
    if (!dragged) return;
    const to = under(e.clientX, e.clientY);
    if (to) move(dragged, to.part, to.before);
    setDragged(null);
    setDrop(null);
  };

  const film = async (g: number, n: number, of: number) => {
    const list = lists[g];
    if (!list.length) throw new Error(`Part ${g + 1} has no albums.`);
    await painter.current!.load(list);
    cancel.current = new AbortController();
    return record(
      (c, t) => {
        painter.current!.frame(c, SIDES[g], g + 1, list, t);
        canvas.current?.getContext("2d")?.drawImage(c.canvas, 0, 0);
      },
      list.length * BEAT,
      (done) => setBusy(`Recording part ${g + 1}${of > 1 ? ` (${n} of ${of})` : ""}: ${Math.round(done * 100)}%. Keep this tab in front.`),
      cancel.current.signal,
    );
  };
  const download = async (which: number[]) => {
    const kind = videoType();
    if (!kind) return setBusy("This browser can't record video. Try Chrome or Safari.");
    setRecording(true);
    try {
      const files: File[] = [];
      for (const [i, g] of which.entries()) {
        setShown(g);
        await new Promise((r) => setTimeout(r, 50)); // let the canvas mount
        files.push(new File([await film(g, i + 1, which.length)], `tgs-top-50-part-${g + 1}.${kind.ext}`, { type: kind.type.split(";")[0] }));
      }
      // Phones get the share sheet, which has Save Video, so it goes straight to Photos.
      if (matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files })) {
        try {
          await navigator.share({ files });
          return setBusy("");
        } catch (e: any) {
          if (e?.name === "AbortError") return setBusy(""); // closing the sheet isn't a failure
        }
      }
      for (const file of files) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(file);
        link.download = file.name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 5000);
        await new Promise((r) => setTimeout(r, 350)); // browsers drop downloads fired together
      }
      setBusy(`Saved ${files.length > 1 ? `${files.length} videos` : files[0].name}${kind.ext === "webm" ? ". This browser records WebM; use Safari or a recent Chrome for MP4." : "."}`);
    } catch (e: any) {
      setBusy(e?.message ?? String(e));
    } finally {
      setRecording(false);
    }
  };

  if (!albums.length) return <p className={styles.empty}>No 2026 reviews are published yet.</p>;

  return (
    <div className={styles.root} data-dragging={!!dragged}>
      <header className={styles.top}>
        <div>
          <h1>Carousels</h1>
          <p>Drag a review to another part or to a new spot. Each part&rsquo;s video updates to match.</p>
        </div>
        <div className={styles.tools}>
          <button disabled={recording} onClick={() => setGroups(sorted(null, albums))}>
            Split evenly by release date
          </button>
          <button disabled={recording} onClick={shuffle}>
            Shuffle
          </button>
          <button className={styles.primary} disabled={recording} onClick={() => download([0, 1, 2])}>
            Export all three videos
          </button>
        </div>
      </header>

      <div className={styles.parts}>
        {lists.map((list, g) => (
          <section key={g} className={styles.part} data-part={g}>
            <div className={styles.head}>
              <h2>Part {g + 1}</h2>
              <span>{WHERE[g]}</span>
            </div>
            <p className={list.length > MOST ? styles.warn : styles.count}>
              Video + {list.length} reviews + end card = {list.length + 2} of 20 slides
            </p>
            <ol>
              {list.map((a) => (
                <li
                  key={a.slug}
                  data-slug={a.slug}
                  data-dragged={dragged === a.slug}
                  data-drop={drop?.part === g && drop.before === a.slug && dragged !== a.slug}
                >
                  <button
                    className={styles.handle}
                    aria-label={`Drag ${a.album}`}
                    onPointerDown={(e) => grab(e, a.slug)}
                    onPointerMove={drag}
                    onPointerUp={let_go}
                    onPointerCancel={() => {
                      setDragged(null);
                      setDrop(null);
                    }}
                  >
                    <svg viewBox="0 0 10 16" aria-hidden="true">
                      {[3, 8, 13].map((y) => [2, 8].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.5" />))}
                    </svg>
                  </button>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={a.art} alt="" loading="lazy" draggable={false} />
                  <span className={styles.name}>
                    <span>{a.album}</span>
                    <small>{a.artist}</small>
                  </span>
                </li>
              ))}
            </ol>
            <div className={styles.end} data-drop={drop?.part === g && drop.before === null} />
            <div className={styles.foot}>
              <button className={styles.primary} disabled={recording} onClick={() => download([g])}>
                Export video
              </button>
              <button disabled={recording} onClick={() => setShown(g)}>
                Preview · {(list.length * BEAT).toFixed(1)}s
              </button>
            </div>
          </section>
        ))}
      </div>

      {shown !== null && (
        <div className={styles.viewer} role="dialog" aria-label={`Part ${shown + 1} video`}>
          <canvas ref={canvas} width={W} height={H} />
          <div className={styles.under}>
            <p role="status">{busy || `Part ${shown + 1}: ${lists[shown].length} albums, ${(lists[shown].length * BEAT).toFixed(1)} seconds, ${W}×${H}.`}</p>
            {recording ? (
              <button onClick={() => cancel.current?.abort()}>Cancel</button>
            ) : (
              <>
                <button className={styles.primary} onClick={() => download([shown])}>
                  Export video
                </button>
                <button
                  onClick={() => {
                    setShown(null);
                    setBusy("");
                  }}
                >
                  Close
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
