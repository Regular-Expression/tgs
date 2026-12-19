import { sanityFetch } from "./client";
import Home from "./Home";

type WheelAlbum = { slug: string; album: string; art: string };

// The homepage: the song of the day, and the wheel that leads into the Top 50 of 2026.
export default async function Page() {
  const albums = await sanityFetch<WheelAlbum[]>({
    query: `*[_type == "yearEndAlbum" && year == 2026 && defined(slug.current) && defined(album.albumArt)]
      | order(album.releaseDate asc, album.albumArtist asc) { "slug": slug.current, "album": album.albumName, "art": album.albumArt }`,
    revalidate: 600,
  }).catch(() => []);
  return <Home albums={albums} />;
}
