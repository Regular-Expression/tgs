import { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortableText, PortableTextComponents } from "next-sanity";
import { sanityFetch } from "@/app/client";
import WheelReviews from "../WheelReviews";
import type { Review } from "../wheel";

type Row = {
  slug: string;
  artist: string;
  album: string;
  released: string;
  reviewer: string;
  art: string;
  color: string | null;
  url: string | null;
  appleUrl: string | null;
  body: any[];
};

const REVIEWS_Q = `*[_type == "yearEndAlbum" && defined(slug.current) && defined(album.albumArt)]
  | order(album.releaseDate asc, album.albumArtist asc) {
    "slug": slug.current, "artist": album.albumArtist, "album": album.albumName,
    "released": album.releaseDate, reviewer, "art": album.albumArt, "color": null,
    "url": album.spotifyUrl, "appleUrl": album.appleMusicUrl, "body": review
  }`;

// Stand-in content until the first 2026 review is published. Never used in production.
const STANDIN_Q = `*[_type == "albums" && year == 2025 && defined(slug.current)]
  | order(datetime asc) {
    "slug": slug.current, artist, "album": name, "released": datetime, "reviewer": writer,
    "art": thumb.asset->url + "?w=320&h=320&fit=crop&auto=format",
    "color": thumb.asset->metadata.palette.dominant.background,
    "url": URL, "appleUrl": null, "body": content
  }`;

async function getRows(): Promise<Row[]> {
  const rows = await sanityFetch<Row[]>({ query: REVIEWS_Q });
  if (rows.length || process.env.VERCEL_ENV === "production") return rows;
  return sanityFetch<Row[]>({ query: STANDIN_Q });
}

const releaseDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

const components: PortableTextComponents = {
  block: { normal: ({ children }) => <p>{children}</p> },
  marks: {
    em: ({ children }) => <em>{children}</em>,
    link: ({ children, value }) => (
      <a href={value?.href} target="_blank" rel="noreferrer noopener">
        {children}
      </a>
    ),
  },
};

// Editors leave empty blocks and trailing line breaks between paragraphs; the page does its own
// spacing, so drop them.
const tidy = (body: any[]) =>
  (body ?? [])
    .filter((b) => b.children?.some((c: any) => c.text?.trim()))
    .map((b) => ({
      ...b,
      children: b.children.map((c: any, i: number) => {
        let text: string = c.text ?? "";
        if (i === 0) text = text.trimStart();
        if (i === b.children.length - 1) text = text.trimEnd();
        return { ...c, text };
      }),
    }));

type Props = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = (await params).slug?.[0];
  const row = slug ? (await getRows()).find((r) => r.slug === slug) : null;
  const title = row
    ? `That Good Sh*t: ${row.album}`
    : "That Good Sh*t: Top 50 Albums of 2026";
  const description = row
    ? `${row.artist} - ${row.album}. TGS Top 50 Albums of 2026.`
    : "TGS Top 50 Albums of 2026. Curated album reviews and recommendations.";
  const images = row ? [{ url: row.art, alt: title }] : undefined;
  return {
    title,
    description,
    openGraph: { title, description, type: row ? "article" : "website", images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const rows = await getRows();
  if (!rows.length || (slug?.length ?? 0) > 1) notFound();

  const start = slug ? rows.findIndex((r) => r.slug === slug[0]) : 0;
  if (start < 0) notFound();

  const reviews: Review[] = rows.map((r) => ({
    slug: r.slug,
    artist: r.artist,
    album: r.album,
    released: releaseDate(r.released),
    reviewer: r.reviewer,
    art: r.art,
    color: r.color,
    url: r.url,
    appleUrl: r.appleUrl,
  }));

  return (
    <WheelReviews
      reviews={reviews}
      start={start}
      bodies={rows.map((r) => (
        <PortableText key={r.slug} value={tidy(r.body)} components={components} />
      ))}
    />
  );
}
