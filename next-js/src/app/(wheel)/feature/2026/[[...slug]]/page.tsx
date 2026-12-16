import { wheelPage } from "@/app/(wheel)/_wheel/wheelPage";

// Live from the "Top 50 of 2026" tab in the studio. 404s until the first one is published.
const { Page, generateMetadata } = wheelPage({
  year: 2026,
  base: "/feature/2026",
  query: `*[_type == "yearEndAlbum" && year == 2026 && defined(slug.current) && defined(album.albumArt)]
    | order(album.releaseDate asc, album.albumArtist asc) {
      "slug": slug.current, "artist": album.albumArtist, "album": album.albumName,
      "released": album.releaseDate, reviewer, "art": album.albumArt, "color": null,
      "url": album.spotifyUrl, "appleUrl": album.appleMusicUrl, "body": review
    }`,
});

export { generateMetadata };
export default Page;
