// Live from the "Top 50 of 2026" tab in the studio. Empty (so a 404) until the first one is published.
export const query2026 = `*[_type == "yearEndAlbum" && year == 2026 && defined(slug.current) && defined(album.albumArt)]
    | order(album.releaseDate asc, album.albumArtist asc) {
      "slug": slug.current, "artist": album.albumArtist, "album": album.albumName,
      "released": album.releaseDate, reviewer, "art": album.albumArt, "color": null,
      "url": album.spotifyUrl, "appleUrl": album.appleMusicUrl, "body": review
    }`;
