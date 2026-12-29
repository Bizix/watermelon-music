const API = "https://www.googleapis.com/youtube/v3";
const TIMEOUT_MS = 20_000;
const LIMIT_REASONS = new Set([
  "quotaExceeded",
  "dailyLimitExceeded",
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "RATE_LIMIT_EXCEEDED",
]);
const KEY_REASONS = new Set(["keyInvalid", "keyExpired", "API_KEY_INVALID", "API_KEY_EXPIRED"]);

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
// A key with anything else, such as a line break, cannot be sent as a header.
const SENDABLE_KEY = /^[\x21-\x7E]+$/;
// This many videos never disappear together, so an empty answer is not believed.
const MIN_IDS_TO_DOUBT = 10;

/**
 * Says why YouTube gave no usable answer.
 * `kind` is `limit`, `key`, `question` (only this request was refused) or `unavailable`.
 * The message holds a status and a reason code only, so it can be logged.
 */
export class YouTubeError extends Error {
  constructor(kind, detail) {
    super(`YouTube ${kind}: ${detail}`);
    this.kind = kind;
  }
}

export function createYouTube({ key, fetch }) {
  async function ask(path, params) {
    if (!key) throw new YouTubeError("key", "not set");
    if (!SENDABLE_KEY.test(key)) throw new YouTubeError("key", "holds a character that no key has");

    let status;
    let body;
    try {
      const response = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, {
        headers: { "X-Goog-Api-Key": key },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      body = await response.json();
    } catch {
      throw new YouTubeError("unavailable", status ? `status ${status}` : "no answer");
    }

    if (status !== 200) throw refusal(status, body);
    if (!Array.isArray(body?.items)) throw new YouTubeError("unavailable", "unexpected answer");
    return body;
  }

  return {
    /** The video ID of the best match, or null. */
    async findVideo({ title, artist }) {
      const { items } = await ask("search", {
        part: "snippet",
        type: "video",
        maxResults: "1",
        q: `${title} ${artist} music video`,
      });
      const id = items[0]?.id?.videoId;
      return VIDEO_ID.test(id ?? "") ? id : null;
    },

    /** The IDs that still exist, out of at most 50. */
    async findExisting(ids) {
      const { items, pageInfo } = await ask("videos", { part: "id", maxResults: "50", id: ids.join(",") });
      // A partial answer would make living videos look dead.
      if (pageInfo?.totalResults !== items.length) throw new YouTubeError("unavailable", "partial answer");
      const existing = new Set(items.map((item) => item.id));
      if (ids.length >= MIN_IDS_TO_DOUBT && !ids.some((id) => existing.has(id))) {
        throw new YouTubeError("unavailable", `none of ${ids.length} videos found`);
      }
      return existing;
    },
  };
}

function refusal(status, body) {
  const error = body?.error ?? {};
  const reasons = [...(error.errors ?? []), ...(error.details ?? [])]
    .map((entry) => entry?.reason)
    .filter((reason) => /^[A-Za-z_]{1,60}$/.test(reason ?? ""));
  const detail = [`status ${status}`, ...new Set(reasons)].join(" ");

  if (status === 429 || reasons.some((reason) => LIMIT_REASONS.has(reason))) {
    return new YouTubeError("limit", detail);
  }
  if (status === 401 || status === 403 || reasons.some((reason) => KEY_REASONS.has(reason))) {
    return new YouTubeError("key", detail);
  }
  return new YouTubeError(status === 400 ? "question" : "unavailable", detail);
}
