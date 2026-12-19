"use client";
import dynamic from "next/dynamic";
import * as React from "react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import HomeWheel, { REACH, type WheelAlbum, type WheelHandle } from "./ui/HomeWheel";
import { useSotData } from "./context/SotDataContext";
import Link from "next/link";

const DynamicComponentWithNoSSR = dynamic(
  () => import("./ui/LavaStaticBackground"),
  {
    ssr: false,
    loading: () => (
      <p className="font-title text-xl absolute top-1/4 left-1/2 transform -translate-x-1/2 +translate-y-3/4 text-tgs-dark-purple">
        Loading That Good Sh*t...
      </p>
    ),
  },
);

const DiagnosticOverlay = dynamic(() => import("./ui/DiagnosticOverlay"), {
  ssr: false,
});

let pendingPlay: Promise<void> | null = null;
async function catchClick() {
  const audio = document.getElementById("myAudio") as HTMLAudioElement & {
    __tgsAudioTap?: { ctx: AudioContext };
  };
  // If the waveform sketch has tapped the element, its AudioContext starts
  // suspended and audio will be silent until resumed. Resume synchronously
  // inside the user gesture before calling play().
  const ctx = audio.__tgsAudioTap?.ctx;
  if (ctx && ctx.state === "suspended") {
    ctx.resume().catch(() => {});
  }
  if (audio.paused) {
    try {
      pendingPlay = audio.play();
      await pendingPlay;
    } catch {
      // Pending play() was interrupted by a pause — expected.
    } finally {
      pendingPlay = null;
    }
  } else {
    if (pendingPlay) await pendingPlay.catch(() => {});
    audio.pause();
  }
}

const FEATURE = "/feature/2026";

export default function Home({ albums }: { albums: WheelAlbum[] }) {
  return (
    <Suspense fallback={null}>
      <PageInner albums={albums} />
    </Suspense>
  );
}

function PageInner({ albums }: { albums: WheelAlbum[] }) {
  const router = useRouter();
  // once clicked, where the wheel has to go to sit exactly where the feature keeps its own
  const [leaving, setLeaving] = useState<string | null>(null);
  const wheelRef = useRef<HTMLAnchorElement>(null);
  const spinner = useRef<WheelHandle>(null);
  const sotdata = useSotData();
  const discRef = useRef<HTMLImageElement>(null);
  const searchParams = useSearchParams();
  const isCapture = searchParams.get("capture") === "1";
  const hideTitleCard = searchParams.get("clean") === "1";
  const showLogo = searchParams.get("logo") === "1";
  const hideDisc = searchParams.get("disc") === "0";

  useEffect(() => {
    const audio = document.getElementById("myAudio") as HTMLAudioElement;
    if (!audio) return;

    const syncDisc = () => {
      const actuallyPlaying =
        !audio.paused && audio.readyState >= 3 && !audio.seeking;
      if (!discRef.current) return;
      discRef.current.className = actuallyPlaying
        ? "cd-disc-going animate-spin"
        : "cd-disc";
    };

    syncDisc();
    const events = [
      "playing",
      "waiting",
      "pause",
      "ended",
      "stalled",
      "seeking",
      "seeked",
    ];
    events.forEach((ev) => audio.addEventListener(ev, syncDisc));
    return () => {
      events.forEach((ev) => audio.removeEventListener(ev, syncDisc));
    };
  }, []);

  useEffect(() => {
    if (!isCapture) return;
    const audio = document.getElementById("myAudio") as HTMLAudioElement | null;
    audio?.play().catch(() => {});
  }, [isCapture]);

  // The Top 50 wheel takes the disc's place and leads into the feature. Captures of the song of the day keep the disc.
  const wheel = albums.length > 0 && !isCapture && !hideDisc;
  useEffect(() => {
    if (wheel) router.prefetch(FEATURE);
  }, [wheel, router]);
  // The wheel takes taps and drags itself. A click that reaches the link is the mouse or finger letting
  // go, which the wheel has already dealt with, or the keyboard, which gets a spin of its own.
  const enter = (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return; // a new tab is a new tab
    e.preventDefault();
    if (e.detail) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return router.push(FEATURE);
    spinner.current?.spin();
  };
  // It has landed: after a beat it travels, and the feature opens on that album.
  const land = (album: WheelAlbum) => {
    const to = `${FEATURE}/${album.slug}`;
    const el = wheelRef.current;
    if (!el) return router.push(to);
    setTimeout(() => {
      // The feature's own layout sums (wheel.ts, layout()): on a wide window its wheel is side-on at the
      // right with the pointer facing left, otherwise it hangs from the top with the pointer facing down.
      const w = innerWidth;
      const h = innerHeight;
      const side = w >= 640 && w / h > 1.1;
      const s = Math.min(w / 1280, h / 832);
      const k = side ? (517 / 262) * s : Math.max(0.82, Math.min(1.2, w / 390, h / 844));
      const hub = side ? { x: w - 85 * s, y: h * 0.453 } : { x: w / 2, y: 36 * k };
      const box = el.getBoundingClientRect();
      const scale = k / (box.width / (2 * REACH));
      const dx = hub.x - (box.left + box.width / 2);
      const dy = hub.y - (box.top + box.height / 2);
      setLeaving(`translate(${dx}px, ${dy}px) rotate(${side ? 90 : 0}deg) scale(${scale})`);
      setTimeout(() => router.push(to), 720);
    }, 350);
  };
  const fade = `transition-opacity duration-300 ${leaving ? "opacity-0" : ""}`;

  const todayDate = new Date().toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "long",
    day: "numeric",
  });
  return (
    <div>
      {/*{process.env.NODE_ENV === "development" && <DiagnosticOverlay />}*/}
      <div>
        {/* Graphic */}
        <DynamicComponentWithNoSSR />
      </div>

      {(!isCapture || showLogo) && (
        <Link className="" href={"/"} scroll={false}>
          <div className="absolute left-0 top-0">
            <img
              className="h-10 md:h-16 md:m-10 m-2 "
              src="https://cdn.sanity.io/images/fnvy29id/tgs/6e0d6fefaf95cf0e570f958d10c13cf66265735a-1266x750.png?h=200"
              alt=""
            />
          </div>
        </Link>
      )}
      {/* with the wheel up the page is only the wheel: the corner links come back with the disc */}
      {!isCapture && !wheel && (
        <div className={fade}>
          {/* Blog */}
          <Link className="" href={"/blog"} scroll={false}>
            <div className="absolute top-0 right-0">
              <img
                className="h-10 md:h-16 md:m-10 m-2"
                src="https://cdn.sanity.io/images/fnvy29id/tgs/9a5244d1c770d1e667006b7f54f5738745847917-1533x846.png?h=200"
                alt=""
              />
            </div>
          </Link>
          {/* Shop */}
          <Link className="" href={"/shop"} scroll={false}>
            <div className="absolute bottom-0 right-0">
              <img
                className="h-10 md:h-16 md:m-10 m-2"
                src="https://cdn.sanity.io/images/fnvy29id/tgs/7162c809beb7a870dfbb0127b72fc6359218b456-1874x954.png?h=200"
                alt=""
              />
            </div>
          </Link>
        </div>
      )}
      {/* The Top 50 wheel: click it and it spins, lands on an album, travels to where the feature keeps its wheel, and the feature opens there */}
      {wheel && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <a
            ref={wheelRef}
            href={FEATURE}
            onClick={enter}
            draggable={false}
            aria-label="Our Top 50 Albums of 2026"
            className="pointer-events-auto block size-[min(96vw,62vh)] md:size-[min(72vh,700px)] transition-transform duration-700 ease-in-out"
            style={leaving ? { transform: leaving } : undefined}
          >
            <HomeWheel ref={spinner} albums={albums} onLand={land} />
          </a>
        </div>
      )}
      {/* Disc */}
      {!hideDisc && !wheel && (
        <div onClick={catchClick} data-disc>
          <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 size-60 md:size-96">
            <img
              ref={discRef}
              className="cd-disc"
              src="https://cdn.sanity.io/images/fnvy29id/tgs/15c6bd4e378be982f1db27707caf618c07fd5a39-2048x2048.png?h=1000"
              alt=""
            />
          </div>
        </div>
      )}
      {/* Song Title and Artist */}
      {!hideTitleCard && !wheel && (
        <div>
          <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 translate-y-44 md:translate-y-52 lg:translate-y-64 max-w-72 md:max-w-96 lg:max-w-fit text-center rounded-md font-title flex bg-tgs-background ring ring-white text-white">
            <div className="min-w-0 truncate py-2 px-7 md:py-3 md:px-9 md:text-4xl text-xl">
              <div className="md:text-xl text-sm">{`${todayDate}`}</div>
              {sotdata.name}
              <div className="md:text-3xl text-lg">{`${sotdata.artist}`}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
