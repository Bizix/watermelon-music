import { romanize } from "es-hangul";

import artistNames from "../../frontend/src/data/artistNames.json" with { type: "json" };

const HANGUL = /\p{Script=Hangul}/u;
const VIDEO_WORD = /\b(?:channel|music|song|official|video|audio|lyrics|records|entertainment|the|then)\b/i;

/** Fold Latin accents, recompose Hangul and separate joined names such as 한서린Official. */
export function videoText(text) {
  return text.normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC")
    .replace(/(?<=\p{Script=Hangul})(?=\p{Script=Latin})|(?<=\p{Script=Latin})(?=\p{Script=Hangul})/gu, " ");
}

// A shared Latin spelling cannot identify a single Korean artist.
const koreanByLatin = new Map();
for (const [korean, latin] of Object.entries(artistNames)) {
  const key = plainLetters(latin);
  koreanByLatin.set(key, koreanByLatin.has(key) ? null : plainLetters(korean));
}

// Usual spellings of surnames that differ from the strict romanization in their consonants.
const SURNAMES = {
  이: ["lee", "rhee"],
  임: ["lim", "im"],
  박: ["park"],
  노: ["noh", "roh"],
  오: ["oh"],
  안: ["ahn"],
  유: ["yoo", "ryu"],
  류: ["ryu", "yoo"],
  양: ["yang", "ryang"],
  나: ["na", "ra"],
  허: ["huh", "heo"],
  주: ["joo", "chu"],
};

/** True when one of Melon's artists and one of Apple's are the same by name or by sound. */
export function sameArtist(melonArtist, appleArtist) {
  return matchesNames(melonArtist, splitNames(appleArtist), false, 2);
}

export function artistChannel(artist, channel) {
  const name = plainLetters(channel.replace(/\bofficial\b/gi, ""));
  if (matchesNames(artist, [name], true)) return true;

  // A channel can repeat the same name in Korean and Latin, in either order.
  const spellings = name.match(/\p{Script=Hangul}+|[^\p{Script=Hangul}]+/gu) ?? [];
  return spellings.length === 2 && spellings.every((part) => matchesNames(artist, [part], true));
}

/** A video can name the artist in Korean too. Compare whole words, including multi-word names. */
export function mentionsArtist(artist, text) {
  const words = videoText(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  const names = [];
  for (let i = 0; i < words.length; i++) {
    for (let size = 1; size <= 6 && i + size <= words.length; size++) {
      names.push(words.slice(i, i + size).join(" "));
    }
  }
  return matchesNames(artist, names, true, 3);
}

function matchesNames(melonArtist, names, allowHangul, minConsonants) {
  const spelled = new Set(names.map(plainLetters).filter(Boolean));
  // Metadata is weak evidence by sound, but can still be an exact name.
  const candidates = allowHangul ? names.filter((name) => !VIDEO_WORD.test(name)) : names;
  const sounded = minConsonants && new Set(candidates.map(consonants).filter((sound) => sound.length >= minConsonants));

  return splitNames(melonArtist).some((name) => {
    const forms = nameForms(name);
    const known = forms.filter((form) => Object.hasOwn(artistNames, form)).map((form) => artistNames[form]);
    const spellings = [...forms.filter((form) => allowHangul || !HANGUL.test(form)), ...known];
    if (spellings.some((form) => spelled.has(plainLetters(form)))) return true;
    if (allowHangul && forms.some((form) => spelled.has(koreanByLatin.get(plainLetters(form))))) return true;

    // Sound is only a guess, so a known English name rules it out.
    if (!sounded || known.length) return false;
    return forms.some((form) => HANGUL.test(form) && soundsOf(form).some((sound) => sounded.has(sound)));
  });
}

/** The whole text too, because a separator can be part of one name, such as "A X B". */
function splitNames(text) {
  const whole = text.normalize("NFKC").trim();
  return [whole, ...whole.split(/\s*(?:,|&|\sx\s|\bfeat\.|\bwith\b)\s*/i)].filter(Boolean);
}

/** Only trailing brackets introduce an alias. */
function nameForms(name) {
  const alias = name.match(/^.+\(([^()]+)\)$/)?.[1].trim();
  const outside = name.replace(/\([^)]*\)/g, " ").trim();
  return [name, outside, alias].filter(Boolean);
}

export function videoArtistNames(artist) {
  return splitNames(artist).flatMap(nameForms);
}

function soundsOf(name) {
  // Names are often spelled one syllable at a time, without the sound changes between them.
  const spellings = [romanize(name), bySyllable(name)];
  const letters = name.replace(/\s/g, "");
  if (/^[가-힣]{2,4}$/.test(letters)) {
    for (const surname of SURNAMES[letters[0]] ?? []) spellings.push(surname + bySyllable(letters.slice(1)));
  }
  return spellings.map(consonants);
}

function bySyllable(name) {
  return [...name].map((syllable) => romanize(syllable)).join("");
}

/** Only the consonants, with letters that spell the same Korean sound made equal. */
function consonants(name) {
  return plainLetters(name)
    .replace(/ch/g, "j")
    .replace(/sh/g, "s")
    .replace(/ck/g, "k")
    .replace(/l/g, "r")
    .replace(/[gcq]/g, "k")
    .replace(/d/g, "t")
    .replace(/b/g, "p")
    .replace(/(.)\1/g, "$1")
    .replace(/[aeiouwy]/g, "");
}

function plainLetters(text) {
  return text.normalize("NFKD").toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, "").normalize("NFC");
}
