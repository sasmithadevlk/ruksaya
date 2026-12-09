import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const artistSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string(),
  avatar_path: z.string().nullable(),
});

const baseTrackSchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  artist_id: z.string().uuid(),
  is_explicit: z.boolean(),
  description: z.string().nullable(),
  genre: z.string().nullable(),
  language: z.string().nullable(),
  release_date: z.string().nullable(),
  duration_seconds: z.number().int().nonnegative().nullable(),
  cover_path: z.string().nullable(),
  audio_path: z.string().nullable(),
});

const trackSchema = baseTrackSchema.extend({
  source: z.enum(["ruskaya", "youtube_music"]),
  external_id: z.string().nullable(),
  external_album: z.string().nullable(),
  external_cover_url: z.string().nullable(),
  external_url: z.string().nullable(),
});

const trackCreditSchema = z.object({
  track_id: z.string().uuid(),
  contributor_id: z.string().uuid(),
  role_id: z.string().uuid().nullable(),
  custom_role_name: z.string().nullable(),
  contribution_description: z.string().nullable(),
  credit_order: z.number().int(),
});

const creditExceptionSchema = z.object({
  track_id: z.string().uuid(),
  role_id: z.string().uuid(),
  reason: z.string(),
});

const contributorSchema = z.object({
  id: z.string().uuid(),
  display_name: z.string(),
  is_verified: z.boolean(),
  avatar_path: z.string().nullable(),
});

const contributorRoleSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
});

export type CatalogTrack = {
  id: string;
  title: string;
  artistId: string;
  artist: string;
  artistAvatarUrl: string | null;
  source: "ruskaya" | "youtube_music";
  externalId: string | null;
  album: string | null;
  externalUrl: string | null;
  isExplicit: boolean;
  description: string | null;
  genre: string | null;
  language: string | null;
  releaseDate: string | null;
  durationSeconds: number | null;
  coverUrl: string | null;
  audioUrl: string | null;
  credits: {
    contributorId: string;
    contributor: string;
    avatarUrl: string | null;
    role: string;
    description: string | null;
    isVerified: boolean;
  }[];
  creditExceptions: {
    role: string;
    reason: string;
  }[];
};

export async function getPublishedTracks(): Promise<CatalogTrack[]> {
  const supabase = await createSupabaseServerClient();
  const [artistsResult, tracksResult] = await Promise.all([
    supabase.from("artists").select("id,display_name,avatar_path"),
    supabase
      .from("tracks")
      .select("id,title,artist_id,source,external_id,external_album,external_cover_url,external_url,is_explicit,description,genre,language,release_date,duration_seconds,cover_path,audio_path")
      .eq("status", "published")
      .order("created_at", { ascending: false }),
  ]);

  if (artistsResult.error) {
    throw new Error(`Could not load artist catalog: ${artistsResult.error.message}`);
  }

  const artists = z.array(artistSchema).safeParse(artistsResult.data);
  if (!artists.success) {
    throw new Error("Supabase returned catalog data in an unexpected format.");
  }

  let trackRows: z.infer<typeof trackSchema>[];
  if (
    tracksResult.error
    && tracksResult.error.code === "42703"
    && /column tracks\.source does not exist/i.test(tracksResult.error.message)
  ) {
    console.warn("YouTube Music catalog migration is not applied; loading RUSKAYA tracks without external metadata.");
    const legacyTracksResult = await supabase
      .from("tracks")
      .select("id,title,artist_id,is_explicit,description,genre,language,release_date,duration_seconds,cover_path,audio_path")
      .eq("status", "published")
      .order("created_at", { ascending: false });
    if (legacyTracksResult.error) {
      throw new Error(`Could not load published tracks: ${legacyTracksResult.error.message}`);
    }

    const legacyTracks = z.array(baseTrackSchema).safeParse(legacyTracksResult.data);
    if (!legacyTracks.success) {
      throw new Error("Supabase returned catalog data in an unexpected format.");
    }
    trackRows = legacyTracks.data.map((track) => ({
      ...track,
      source: "ruskaya",
      external_id: null,
      external_album: null,
      external_cover_url: null,
      external_url: null,
    }));
  } else {
    if (tracksResult.error) {
      throw new Error(`Could not load published tracks: ${tracksResult.error.message}`);
    }
    const tracks = z.array(trackSchema).safeParse(tracksResult.data);
    if (!tracks.success) {
      throw new Error("Supabase returned catalog data in an unexpected format.");
    }
    trackRows = tracks.data;
  }

  if (!trackRows.length) return [];

  const trackIds = trackRows.map((track) => track.id);
  const [creditResult, exceptionResult] = await Promise.all([
    supabase
      .from("track_credits")
      .select("track_id,contributor_id,role_id,custom_role_name,contribution_description,credit_order")
      .in("track_id", trackIds)
      .order("credit_order"),
    supabase
      .from("track_credit_exceptions")
      .select("track_id,role_id,reason")
      .in("track_id", trackIds),
  ]);

  if (creditResult.error) {
    throw new Error(`Could not load published track credits: ${creditResult.error.message}`);
  }
  if (exceptionResult.error) {
    throw new Error(`Could not load published credit exceptions: ${exceptionResult.error.message}`);
  }

  const credits = trackCreditSchema.array().safeParse(creditResult.data);
  const exceptions = creditExceptionSchema.array().safeParse(exceptionResult.data);
  if (!credits.success || !exceptions.success) {
    throw new Error("Supabase returned published credit data in an unexpected format.");
  }

  const contributorIds = [...new Set(credits.data.map((credit) => credit.contributor_id))];
  const roleIds = [...new Set([
    ...credits.data.flatMap((credit) => credit.role_id ? [credit.role_id] : []),
    ...exceptions.data.map((exception) => exception.role_id),
  ])];
  const [contributorsResult, rolesResult] = await Promise.all([
    contributorIds.length
      ? supabase.from("music_contributors").select("id,display_name,is_verified,avatar_path").in("id", contributorIds)
      : Promise.resolve({ data: [], error: null }),
    roleIds.length
      ? supabase.from("contributor_roles").select("id,name").in("id", roleIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (contributorsResult.error) {
    throw new Error(`Could not load track contributors: ${contributorsResult.error.message}`);
  }
  if (rolesResult.error) {
    throw new Error(`Could not load contributor roles: ${rolesResult.error.message}`);
  }

  const contributors = contributorSchema.array().safeParse(contributorsResult.data);
  const roles = contributorRoleSchema.array().safeParse(rolesResult.data);
  if (!contributors.success || !roles.success) {
    throw new Error("Supabase returned contributor data in an unexpected format.");
  }

  const trackArtistIds = new Set(trackRows.map((track) => track.artist_id));
  const [contributorAvatarResults, artistAvatarResults] = await Promise.all([
    Promise.all(contributors.data.map(async (contributor) => {
      if (!contributor.avatar_path) return [contributor.id, null] as const;
      const { data, error } = await supabase.storage
        .from("track-artwork")
        .createSignedUrl(contributor.avatar_path, 3600);
      if (error) {
        throw new Error(`Could not prepare photo for contributor "${contributor.display_name}": ${error.message}`);
      }
      return [contributor.id, data.signedUrl] as const;
    })),
    Promise.all(artists.data
      .filter((artist) => trackArtistIds.has(artist.id) && artist.avatar_path)
      .map(async (artist) => {
        if (!artist.avatar_path) return [artist.id, null] as const;
        const { data, error } = await supabase.storage
          .from("track-artwork")
          .createSignedUrl(artist.avatar_path, 3600);
        if (error) {
          throw new Error(`Could not prepare photo for artist "${artist.display_name}": ${error.message}`);
        }
        return [artist.id, data.signedUrl] as const;
      })),
  ]);

  const contributorById = new Map(contributors.data.map((contributor) => [contributor.id, contributor]));
  const roleById = new Map(roles.data.map((role) => [role.id, role.name]));
  const contributorAvatarById = new Map(contributorAvatarResults);
  const artistAvatarById = new Map(artistAvatarResults);
  const creditsByTrack = new Map<string, CatalogTrack["credits"]>();
  const exceptionsByTrack = new Map<string, CatalogTrack["creditExceptions"]>();

  for (const credit of credits.data) {
    const contributor = contributorById.get(credit.contributor_id);
    if (!contributor) {
      throw new Error(`Track credit references a contributor that is missing or not visible.`);
    }

    const role = credit.role_id ? roleById.get(credit.role_id) : null;
    const roleName = role ?? credit.custom_role_name;
    if (!roleName) {
      throw new Error(`Track credit for "${contributor.display_name}" has no visible role.`);
    }

    const trackCredits = creditsByTrack.get(credit.track_id) ?? [];
    trackCredits.push({
      contributorId: contributor.id,
      contributor: contributor.display_name,
      avatarUrl: contributorAvatarById.get(contributor.id) ?? null,
      role: roleName,
      description: credit.contribution_description,
      isVerified: contributor.is_verified,
    });
    creditsByTrack.set(credit.track_id, trackCredits);
  }

  for (const exception of exceptions.data) {
    const role = roleById.get(exception.role_id);
    if (!role) {
      throw new Error("Published credit exception references a role that is missing or not visible.");
    }

    const trackExceptions = exceptionsByTrack.get(exception.track_id) ?? [];
    trackExceptions.push({ role, reason: exception.reason });
    exceptionsByTrack.set(exception.track_id, trackExceptions);
  }

  const artistNames = new Map(artists.data.map((artist) => [artist.id, artist.display_name]));

  return Promise.all(
    trackRows.map(async (track) => {
      const artistName = artistNames.get(track.artist_id);
      if (!artistName) {
        throw new Error(`Track "${track.title}" references an artist that is missing or not visible.`);
      }

      const [coverResult, audioResult] = await Promise.all([
        track.cover_path
          ? supabase.storage.from("track-artwork").createSignedUrl(track.cover_path, 3600)
          : Promise.resolve({ data: null, error: null }),
        track.audio_path
          ? supabase.storage.from("track-audio").createSignedUrl(track.audio_path, 3600)
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (coverResult.error) {
        throw new Error(`Could not prepare artwork for "${track.title}": ${coverResult.error.message}`);
      }
      if (audioResult.error) {
        throw new Error(`Could not prepare audio for "${track.title}": ${audioResult.error.message}`);
      }

      return {
        id: track.id,
        title: track.title,
        artistId: track.artist_id,
        artist: artistName,
        artistAvatarUrl: artistAvatarById.get(track.artist_id) ?? null,
        source: track.source,
        externalId: track.external_id,
        album: track.external_album,
        externalUrl: track.external_url,
        isExplicit: track.is_explicit,
        description: track.description,
        genre: track.genre,
        language: track.language,
        releaseDate: track.release_date,
        durationSeconds: track.duration_seconds,
        coverUrl: track.external_cover_url ?? coverResult.data?.signedUrl ?? null,
        audioUrl: audioResult.data?.signedUrl ?? null,
        credits: creditsByTrack.get(track.id) ?? [],
        creditExceptions: exceptionsByTrack.get(track.id) ?? [],
      };
    }),
  );
}
