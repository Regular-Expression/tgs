import { notFound } from "next/navigation";
import { sanityFetch } from "@/app/client";
import CardMaker from "@/app/(wheel)/_wheel/CardMaker";
import type { CardAlbum } from "@/app/(wheel)/_wheel/card";
import { query2026 } from "@/app/(wheel)/_wheel/query2026";
import type { Row } from "@/app/(wheel)/_wheel/wheelPage";

export const metadata = { title: "TGS card maker", robots: { index: false } };

// Makes the Instagram cards for the 2026 list. Not linked from anywhere, and kept out of search engines.
export default async function Page() {
  const rows = await sanityFetch<Row[]>({ query: query2026 });
  if (!rows.length) notFound();
  const albums: CardAlbum[] = rows.map((r) => ({
    slug: r.slug,
    album: r.album,
    artist: r.artist,
    reviewer: r.reviewer,
    art: r.art,
    released: new Date(r.released).toLocaleDateString("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }),
    // paragraphs of plain and italic runs; editors leave empty blocks between them
    paras: (r.body ?? [])
      .map((b) =>
        (b.children ?? []).map((c: any) => ({ text: (c.text ?? "") as string, em: !!c.marks?.includes("em") })),
      )
      .filter((p) => p.some((run: { text: string }) => run.text.trim())),
  }));
  return <CardMaker albums={albums} />;
}
