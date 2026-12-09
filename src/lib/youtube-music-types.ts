export type YouTubeMusicSong = {
  videoId: string;
  title: string;
  artist: string;
  artistSourceId: string | null;
  album: string | null;
  durationSeconds: number | null;
  explicit: boolean;
  thumbnailUrl: string | null;
  url: string;
};
