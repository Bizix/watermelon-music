interface LyricsLinkSong {
  title: string;
  artist: string;
  melon_song_id?: number | string | null;
}

interface LyricsLink {
  label: string;
  name: string; // Read out by screen readers in place of the short label
  url: string;
}

export function buildLyricsLinks(song: LyricsLinkSong): LyricsLink[] {
  const songName = `${song.title} by ${song.artist}`;
  const search = `${song.title} ${song.artist} lyrics english translation`;
  const links: LyricsLink[] = [];

  // The database driver returns the Melon number as text.
  const melonSongId = String(song.melon_song_id ?? "");
  if (/^[1-9]\d*$/.test(melonSongId)) {
    links.push({
      label: "Melon",
      name: `Melon lyrics for ${songName} (opens in a new tab)`,
      url: `https://www.melon.com/song/detail.htm?songId=${melonSongId}`,
    });
  }

  links.push({
    label: "English",
    name: `English lyrics search for ${songName} (opens in a new tab)`,
    url: `https://www.google.com/search?q=${encodeURIComponent(search)}`,
  });

  return links;
}
