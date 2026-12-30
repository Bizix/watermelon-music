import { artistChannel, mentionsArtist, videoArtistNames, videoText } from "./artistMatch.js";
import { COVER, OTHER_CONTENT, versionNotes, videoTitles } from "./titles.js";

const MV = /\bm\/?v\b/gi;

function namePattern(names) {
  return names.sort((a, b) => b.length - a.length).map(titlePattern).filter(Boolean).join("|");
}

function titlePattern(title) {
  const letters = videoText(title).match(/[\p{L}\p{N}]/gu);
  if (!letters) return null;

  // Ignore punctuation and spacing inside a title, but protect each Latin or numeric edge.
  const boundary = (letter) => letters.length <= 4 || /[\p{Script=Latin}\p{N}]/u.test(letter);
  const start = boundary(letters[0]) ? "(?<![\\p{L}\\p{N}])" : "";
  const end = boundary(letters.at(-1)) ? "(?![\\p{L}\\p{N}])" : "";
  return start + letters.join("[^\\p{L}\\p{N}]*") + end;
}

/** null rejects the video. Lower ranks win, with live performances last. */
export function videoRank({ title, artist }, apple, { title: video, channelTitle }) {
  const text = videoText(video);
  const titles = videoTitles(title);
  if (typeof apple === "string") titles.push(apple);
  const identity = text.replace(MV, " ");
  // A collaboration credit such as “Mina x River” is not a song called X.
  const evidence = titles.some((name) => /^x$/i.test(name))
    ? identity.replace(/(?<=[\p{L}\p{N}]\s+)x(?=\s+(?!official\b|music video\b)[\p{L}\p{N}])/giu, " ")
    : identity;
  const pattern = namePattern(titles);
  if (!pattern) return null;

  // One occurrence proves the title. A second can name the artist on a self-titled song.
  const remaining = evidence.replace(new RegExp(pattern, "iu"), " ");
  if (remaining === evidence) return null;

  const uploader = channelTitle.replace(MV, " ");
  const channel = uploader.replace(/\s*-\s*Topic$/i, "");
  if (!mentionsArtist(artist, channel) && !mentionsArtist(artist, remaining)) return null;

  let labels = identity.replace(new RegExp(pattern, "giu"), " ");
  const artistPattern = namePattern(videoArtistNames(artist));
  if (artistPattern) labels = labels.replace(new RegExp(artistPattern, "iu"), " ");
  const notes = versionNotes(title);
  if (OTHER_CONTENT.some((pattern) => pattern.test(labels) && !pattern.test(notes))) return null;
  if (COVER.test(labels) && !COVER.test(notes) && !artistChannel(artist, channel)) return null;

  if (/\blive\b|라이브/i.test(labels)) return 2;
  const marked = channel !== uploader || identity !== text || /\b(?:official|music video)\b/i.test(labels);
  const lyrics = /\b(?:lyrics?|color[\s-]+coded)\b|가사/i.test(labels);
  return marked && !lyrics ? 0 : 1;
}
