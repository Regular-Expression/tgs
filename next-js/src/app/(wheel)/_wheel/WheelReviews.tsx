"use client";

import { ReactNode, useEffect, useRef } from "react";
import MobileMenu from "@/app/ui/MobileMenu";
import { usePlatform } from "@/app/components/PlatformSwitcher";
import { Review, Wheel } from "./wheel";
import styles from "./wheel.module.css";

// One long scroll: read a review, turn the wheel, read the next one. The wheel stays pinned
// and everything on screen is driven by `Wheel` (see wheel.ts), so React renders this once.
export default function WheelReviews({
  base,
  reviews,
  bodies,
  start,
  blink = true,
}: {
  /** Path of this wheel; the album's slug is added as you scroll. */
  base: string;
  reviews: Review[];
  bodies: ReactNode[];
  /** Album to open on, or null for a random one. The rest are in a new order every visit. */
  start: number | null;
  /** Keep the rim lights stepping round while nothing is moving. */
  blink?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const wheel = useRef<Wheel | null>(null);
  const [platform] = usePlatform();

  useEffect(() => {
    const w = new Wheel(root.current!, base, reviews, start, blink);
    wheel.current = w;
    return () => w.destroy();
  }, [base, reviews, start, blink]);

  return (
    <div ref={root} className={styles.root}>
      <div data-page className={styles.page} tabIndex={0} aria-label="Album reviews">
        <div data-track className={styles.track}>
          <div className={styles.stage}>
            <canvas data-canvas className={styles.canvas} aria-hidden="true" />
            <div data-pad className={styles.pad}>
              <button
                className={styles.shuffle}
                onClick={() => wheel.current?.shuffle()}
                aria-label="Spin to a random album"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M3 6h3l10 12h4M3 18h3l3.5-4.2M12.5 10.2L16 6h4M18 3l3 3-3 3M18 15l3 3-3 3" />
                </svg>
              </button>
            </div>
            <div data-heads className={styles.heads}>
              {reviews.map((r) => {
                const href = platform === "apple" ? (r.appleUrl ?? r.url) : (r.url ?? r.appleUrl);
                return (
                  <header key={r.slug} className={styles.head}>
                    {href && (
                      <a
                        className={styles.cover}
                        href={href}
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label={`Listen to ${r.album} by ${r.artist}`}
                      />
                    )}
                    <div className={styles.title}>
                      <h2>{r.album}</h2>
                      <div className={styles.meta}>
                        <p className={styles.artist}>{r.artist}</p>
                        <p className={styles.date}>{r.released}</p>
                      </div>
                    </div>
                  </header>
                );
              })}
            </div>
            <div data-bodies className={styles.bodies}>
              {reviews.map((r, i) => (
                <article key={r.slug} className={styles.body}>
                  {bodies[i]}
                  <p className={styles.reviewer}>Written by {r.reviewer}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className={styles.menu}>
        <MobileMenu />
      </div>
    </div>
  );
}
