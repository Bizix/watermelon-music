import { romanize } from "es-hangul";

import artistNames from "../../frontend/src/data/artistNames.json" with { type: "json" };

const HANGUL = /\p{Script=Hangul}/u;
const MIN_CONSONANTS = 2;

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
  const appleNames = splitNames(appleArtist);
  const spelled = new Set(appleNames.map(plainLetters).filter(Boolean));
  const sounded = new Set(appleNames.map(consonants).filter((sound) => sound.length >= MIN_CONSONANTS));

  return splitNames(melonArtist).some((name) => {
    const forms = nameForms(name);
    const known = forms.filter((form) => Object.hasOwn(artistNames, form)).map((form) => artistNames[form]);
    const latin = [...forms.filter((form) => !HANGUL.test(form)), ...known];
    if (latin.some((form) => spelled.has(plainLetters(form)))) return true;

    // Sound is only a guess, so a known English name rules it out.
    return !known.length && forms.some((form) => HANGUL.test(form) && soundsOf(form).some((sound) => sounded.has(sound)));
  });
}

/** The whole text too, because a separator can be part of one name, such as "A X B". */
function splitNames(text) {
  const whole = text.normalize("NFKC").trim();
  return [whole, ...whole.split(/\s*(?:,|&|\sx\s|\bfeat\.|\bwith\b)\s*/i)].filter(Boolean);
}

/** The name itself, and the parts inside and outside its brackets. */
function nameForms(name) {
  const inside = [...name.matchAll(/\(([^)]+)\)/g)].map((match) => match[1].trim());
  const outside = name.replace(/\([^)]*\)/g, " ").trim();
  return [name, outside, ...inside].filter(Boolean);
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
  return text.normalize("NFKD").toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, "");
}
