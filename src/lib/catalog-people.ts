import type { CatalogTrack } from "@/lib/catalog";

export type CatalogPersonContribution = {
  trackId: string;
  trackTitle: string;
  artist: string;
  roles: string[];
  description: string | null;
  coverUrl: string | null;
};

export type CatalogPerson = {
  id: string;
  key: string;
  name: string;
  kind: "Artist" | "Contributor";
  avatarUrl: string | null;
  isVerified: boolean;
  contributions: CatalogPersonContribution[];
};

function addContribution(
  person: CatalogPerson,
  track: CatalogTrack,
  role: string,
  description: string | null,
) {
  const existing = person.contributions.find((contribution) => contribution.trackId === track.id);
  if (existing) {
    if (!existing.roles.includes(role)) existing.roles.push(role);
    if (!existing.description && description) existing.description = description;
    return;
  }

  person.contributions.push({
    trackId: track.id,
    trackTitle: track.title,
    artist: track.artist,
    roles: [role],
    description,
    coverUrl: track.coverUrl,
  });
}

export function buildCatalogPeople(tracks: CatalogTrack[]): CatalogPerson[] {
  const people = new Map<string, CatalogPerson>();

  for (const track of tracks) {
    const artistKey = `artist:${track.artistId}`;
    let artist = people.get(artistKey);
    if (!artist) {
      artist = {
        id: track.artistId,
        key: artistKey,
        name: track.artist,
        kind: "Artist",
        avatarUrl: track.artistAvatarUrl,
        isVerified: false,
        contributions: [],
      };
      people.set(artistKey, artist);
    }
    addContribution(artist, track, "Primary artist", null);

    for (const credit of track.credits) {
      const contributorKey = `contributor:${credit.contributorId}`;
      let contributor = people.get(contributorKey);
      if (!contributor) {
        contributor = {
          id: credit.contributorId,
          key: contributorKey,
          name: credit.contributor,
          kind: "Contributor",
          avatarUrl: credit.avatarUrl,
          isVerified: credit.isVerified,
          contributions: [],
        };
        people.set(contributorKey, contributor);
      }
      contributor.avatarUrl ||= credit.avatarUrl;
      contributor.isVerified ||= credit.isVerified;
      addContribution(contributor, track, credit.role, credit.description);
    }
  }

  return [...people.values()].sort((first, second) => first.name.localeCompare(second.name));
}
