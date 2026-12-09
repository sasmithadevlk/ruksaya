import type { CatalogTrack } from "@/lib/catalog";

export const TASTE_CHANGE_EVENT = "ruskaya-taste-change";

export function getRecommendedTracks(
  tracks: readonly CatalogTrack[],
  likedTrackIds: ReadonlySet<string>,
  followedArtistIds: ReadonlySet<string>,
  currentTrackId: string | null,
): CatalogTrack[] {
  const likedTracks = tracks.filter((track) => likedTrackIds.has(track.id));
  const genreCounts = new Map<string, number>();
  const languageCounts = new Map<string, number>();
  const likedArtistIds = new Set<string>();

  for (const track of likedTracks) {
    likedArtistIds.add(track.artistId);
    if (track.genre) {
      const genre = track.genre.trim().toLocaleLowerCase();
      genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
    }
    if (track.language) {
      const language = track.language.trim().toLocaleLowerCase();
      languageCounts.set(language, (languageCounts.get(language) ?? 0) + 1);
    }
  }

  return tracks
    .map((track, index) => {
      const genre = track.genre?.trim().toLocaleLowerCase();
      const language = track.language?.trim().toLocaleLowerCase();
      const score =
        (followedArtistIds.has(track.artistId) ? 8 : 0)
        + (likedArtistIds.has(track.artistId) ? 4 : 0)
        + (genre ? (genreCounts.get(genre) ?? 0) * 3 : 0)
        + (language ? (languageCounts.get(language) ?? 0) : 0);

      return { track, index, score };
    })
    .filter(({ track }) => !likedTrackIds.has(track.id) && track.id !== currentTrackId)
    .sort((left, right) => right.score - left.score || left.index - right.index)
    .map(({ track }) => track);
}
