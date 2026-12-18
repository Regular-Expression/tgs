import { notFound } from "next/navigation";
import { sanityFetch } from "@/app/client";
import VideoMaker from "@/app/(wheel)/_wheel/VideoMaker";
import { query2026 } from "@/app/(wheel)/_wheel/query2026";
import type { Row } from "@/app/(wheel)/_wheel/wheelPage";

export const metadata = { title: "TGS video maker", robots: { index: false } };

// Makes the video that opens each of the three Top 50 carousels. Not linked from anywhere, and kept out of search engines.
export default async function Page() {
  const rows = await sanityFetch<Row[]>({ query: query2026 });
  if (!rows.length) notFound();
  return <VideoMaker albums={rows.map((r) => ({ slug: r.slug, album: r.album, artist: r.artist, art: r.art }))} />;
}
