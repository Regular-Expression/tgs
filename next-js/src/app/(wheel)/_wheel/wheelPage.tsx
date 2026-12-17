import { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortableText, PortableTextComponents } from "next-sanity";
import { sanityFetch } from "@/app/client";
import WheelReviews from "./WheelReviews";
import type { LookName, Review } from "./wheel";

/** What a year's query has to return for each album. The wheel shuffles them itself. */
export type Row = {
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

/** The album wheel for one year: `base` on its own, or `base/<slug>` to open on an album. */
export function wheelPage({
  year,
  base,
  query,
  hidden = false,
  look = "glass",
}: {
  year: number;
  base: string;
  query: string;
  /** Keep it out of search engines. */
  hidden?: boolean;
  look?: LookName;
}) {
  const getRows = () => sanityFetch<Row[]>({ query });

  async function generateMetadata({ params }: Props): Promise<Metadata> {
    const slug = (await params).slug?.[0];
    const row = slug ? (await getRows()).find((r) => r.slug === slug) : null;
    const title = row ? `That Good Sh*t: ${row.album}` : `That Good Sh*t: Top 50 Albums of ${year}`;
    const description = row
      ? `${row.artist} - ${row.album}. TGS Top 50 Albums of ${year}.`
      : `TGS Top 50 Albums of ${year}. Curated album reviews and recommendations.`;
    const images = row ? [{ url: row.art, alt: title }] : undefined;
    return {
      title,
      description,
      robots: hidden ? { index: false } : undefined,
      openGraph: { title, description, type: row ? "article" : "website", images },
      twitter: { card: "summary_large_image", title, description, images },
    };
  }

  async function Page({ params }: Props) {
    const { slug } = await params;
    const rows = await getRows();
    if (!rows.length || (slug?.length ?? 0) > 1) notFound();

    const start = slug ? rows.findIndex((r) => r.slug === slug[0]) : null;
    if (start === -1) notFound();

    const reviews: Review[] = rows.map(({ body: _body, released, ...r }) => ({
      ...r,
      released: releaseDate(released),
    }));

    return (
      <WheelReviews
        base={base}
        reviews={reviews}
        start={start}
        look={look}
        bodies={rows.map((r) => (
          <PortableText key={r.slug} value={tidy(r.body)} components={components} />
        ))}
      />
    );
  }

  return { Page, generateMetadata };
}
