import "server-only";

import { cacheLife } from "next/cache";
import { z } from "zod";
import type { MusicBrainzContributor, MusicBrainzTrackCredits } from "@/lib/musicbrainz-types";

const MB_API = "https://musicbrainz.org/ws/2";
const MB_USER_AGENT = "RUSKAYA/0.1.0 (https://github.com/sasmithadevlk/ruksaya)";
const REQUEST_INTERVAL_MS = 1_100;

const artistCreditSchema = z.object({
  artist: z.object({
    id: z.string().uuid(),
    name: z.string(),
  }).optional(),
  name: z.string().optional(),
});

const integerSchema = z.union([
  z.number().int().nonnegative(),
  z.string().regex(/^\d+$/).transform(Number),
]);

const searchRecordingSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  score: integerSchema.optional(),
  length: integerSchema.nullable().optional(),
  "artist-credit": z.array(artistCreditSchema).optional(),
});

const recordingSearchResponseSchema = z.object({
  recordings: z.array(searchRecordingSchema),
});

const relationArtistSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  disambiguation: z.string().optional().nullable(),
  country: z.string().optional().nullable(),
  type: z.string().optional().nullable(),
});

const relationSchema = z.object({
  type: z.string(),
  "target-type": z.string().optional(),
  artist: relationArtistSchema.optional(),
  work: z.object({
    id: z.string().uuid(),
    title: z.string(),
  }).optional(),
  attributes: z.array(z.string()).optional(),
});

const recordingLookupSchema = z.object({
  title: z.string(),
  relations: z.array(relationSchema).optional(),
});

const workLookupSchema = z.object({
  relations: z.array(relationSchema).optional(),
});

let lastRequestAt = 0;
let requestQueue: Promise<void> = Promise.resolve();

async function requestMusicBrainz<T>(url: string, schema: z.ZodType<T>): Promise<T> {
  const request = requestQueue.then(async () => {
    const wait = Math.max(0, lastRequestAt + REQUEST_INTERVAL_MS - Date.now());
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastRequestAt = Date.now();

    const response = await fetch(url, {
      headers: { "User-Agent": MB_USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`MusicBrainz returned HTTP ${response.status}.`);
    }

    const parsed = schema.safeParse(await response.json());
    if (!parsed.success) {
      throw new Error("MusicBrainz returned data in an unexpected format.");
    }
    return parsed.data;
  });

  requestQueue = request.then(() => undefined, () => undefined);
  return request;
}

function normalizeForMatch(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .trim();
}

function quoteLucene(value: string) {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function addContributor(
  contributors: Map<string, MusicBrainzContributor>,
  relation: z.infer<typeof relationSchema>,
) {
  if (!relation.artist) return;

  const role = relation.attributes?.length
    ? `${relation.type} (${relation.attributes.join(", ")})`
    : relation.type;
  const existing = contributors.get(relation.artist.id) ?? {
    id: relation.artist.id,
    name: relation.artist.name,
    roles: [],
    disambiguation: relation.artist.disambiguation ?? null,
    country: relation.artist.country ?? null,
    entityType: relation.artist.type ?? null,
    url: `https://musicbrainz.org/artist/${relation.artist.id}`,
  };
  if (!existing.roles.includes(role)) existing.roles.push(role);
  contributors.set(relation.artist.id, existing);
}

async function loadMusicBrainzCredits(
  title: string,
  artist: string,
  durationSeconds: number | null,
): Promise<MusicBrainzTrackCredits> {
  "use cache";
  cacheLife("days");

  const query = `recording:${quoteLucene(title)} AND artist:${quoteLucene(artist)}`;
  const searchUrl = new URL(`${MB_API}/recording/`);
  searchUrl.searchParams.set("query", query);
  searchUrl.searchParams.set("fmt", "json");
  searchUrl.searchParams.set("limit", "10");

  const search = await requestMusicBrainz(searchUrl.toString(), recordingSearchResponseSchema);
  const normalizedTitle = normalizeForMatch(title);
  const normalizedArtist = normalizeForMatch(artist);
  let candidates = search.recordings.filter((recording) => {
    const artistNames = (recording["artist-credit"] ?? []).flatMap((credit) => [
      credit.name ?? "",
      credit.artist?.name ?? "",
    ]);
    return recording.score === 100
      && normalizeForMatch(recording.title) === normalizedTitle
      && artistNames.some((name) => normalizeForMatch(name) === normalizedArtist);
  });

  if (durationSeconds !== null) {
    candidates = candidates
      .filter((recording) => recording.length !== null && recording.length !== undefined)
      .filter((recording) => Math.abs((recording.length ?? 0) / 1000 - durationSeconds) <= 10)
      .sort((left, right) =>
        Math.abs((left.length ?? 0) / 1000 - durationSeconds)
        - Math.abs((right.length ?? 0) / 1000 - durationSeconds),
      );
  }

  if (!candidates.length) return { status: "unmatched", reason: "no-exact-match" };
  if (
    candidates.length > 1
    && (durationSeconds === null
      || Math.abs((candidates[0].length ?? 0) - (candidates[1].length ?? 0)) <= 1_000)
  ) {
    return { status: "unmatched", reason: "ambiguous-match" };
  }

  const recordingId = candidates[0].id;
  const recordingUrl = new URL(`${MB_API}/recording/${recordingId}`);
  recordingUrl.searchParams.set("inc", "artist-rels+work-rels+recording-rels");
  recordingUrl.searchParams.set("fmt", "json");
  const recording = await requestMusicBrainz(recordingUrl.toString(), recordingLookupSchema);
  const contributors = new Map<string, MusicBrainzContributor>();
  const workIds = new Set<string>();

  for (const relation of recording.relations ?? []) {
    if (relation["target-type"] === "artist") addContributor(contributors, relation);
    if (relation["target-type"] === "work" && relation.work) workIds.add(relation.work.id);
  }

  for (const workId of workIds) {
    const workUrl = new URL(`${MB_API}/work/${workId}`);
    workUrl.searchParams.set("inc", "artist-rels");
    workUrl.searchParams.set("fmt", "json");
    const work = await requestMusicBrainz(workUrl.toString(), workLookupSchema);
    for (const relation of work.relations ?? []) {
      if (relation["target-type"] === "artist") addContributor(contributors, relation);
    }
  }

  return {
    status: "matched",
    recordingTitle: recording.title,
    recordingUrl: `https://musicbrainz.org/recording/${recordingId}`,
    contributors: [...contributors.values()].sort((left, right) => left.name.localeCompare(right.name)),
  };
}

export function getMusicBrainzTrackCredits(title: string, artist: string, durationSeconds: number | null) {
  return loadMusicBrainzCredits(title, artist, durationSeconds);
}
