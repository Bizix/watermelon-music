import { describe, expect, it } from "vitest";
import { buildLyricsLinks } from "@/lib/lyricsLinks";

const SEARCH = "https://www.google.com/search?q=";

function labels(melonSongId: unknown) {
  return buildLyricsLinks({
    title: "Whiplash",
    artist: "aespa",
    melon_song_id: melonSongId as number,
  }).map((link) => link.label);
}

describe("buildLyricsLinks", () => {
  it("links a Korean title to its Melon page and to an English translation search", () => {
    const [melon, english] = buildLyricsLinks({
      title: "봄날",
      artist: "방탄소년단",
      melon_song_id: 12345,
    });

    expect(melon).toEqual({
      label: "Melon",
      name: "Melon lyrics for 봄날 by 방탄소년단 (opens in a new tab)",
      url: "https://www.melon.com/song/detail.htm?songId=12345",
    });
    expect(english.label).toBe("English");
    expect(english.name).toBe(
      "English lyrics search for 봄날 by 방탄소년단 (opens in a new tab)"
    );
    expect(new URL(english.url).searchParams.get("q")).toBe(
      "봄날 방탄소년단 lyrics english translation"
    );
  });

  it("builds the exact search address for an English title", () => {
    const links = buildLyricsLinks({
      title: "Whiplash",
      artist: "aespa",
      melon_song_id: 1,
    });

    expect(links[1].url).toBe(
      `${SEARCH}Whiplash%20aespa%20lyrics%20english%20translation`
    );
  });

  it("keeps special characters inside the search text", () => {
    const [, english] = buildLyricsLinks({
      title: `Q&A #1? "100%" it's + more`,
      artist: "A=B & C/D",
      melon_song_id: 1,
    });
    const url = new URL(english.url);

    expect(url.searchParams.get("q")).toBe(
      `Q&A #1? "100%" it's + more A=B & C/D lyrics english translation`
    );
    expect([...url.searchParams.keys()]).toEqual(["q"]);
    expect(url.hash).toBe("");
  });

  it("accepts a Melon number that arrives as text", () => {
    const [melon] = buildLyricsLinks({
      title: "Whiplash",
      artist: "aespa",
      melon_song_id: "12345",
    });

    expect(melon.url).toBe("https://www.melon.com/song/detail.htm?songId=12345");
  });

  it.each([undefined, null, "", 0, "0", "000000", -5, 1.5, "abc", "12abc", "1&x=2", NaN])(
    "shows only the English link when the Melon number is %j",
    (melonSongId) => {
      expect(labels(melonSongId)).toEqual(["English"]);
    }
  );
});
