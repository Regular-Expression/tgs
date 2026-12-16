import { wheelPage } from "@/app/(wheel)/_wheel/wheelPage";

// The 2025 list on the wheel. Not linked from anywhere; /feature/2025 is still the real page.
const { Page, generateMetadata } = wheelPage({
  year: 2025,
  base: "/feature/2025/wheel",
  hidden: true,
  query: `*[_type == "albums" && year == 2025 && defined(slug.current) && defined(thumb.asset)]
    | order(datetime asc) {
      "slug": slug.current, artist, "album": name, "released": datetime, "reviewer": writer,
      "art": thumb.asset->url + "?w=320&h=320&fit=crop&auto=format",
      "color": thumb.asset->metadata.palette.dominant.background,
      "url": URL, "appleUrl": null, "body": content
    }`,
});

export { generateMetadata };
export default Page;
