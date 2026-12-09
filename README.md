# RUSKAYA

RUSKAYA is a Next.js music discovery platform. The homepage reads published tracks from Supabase; it does not substitute sample records when the backend is unavailable.

## Local setup

1. Create a Supabase project.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `.env.local`.
3. Apply the SQL migrations in `supabase/migrations/` to the project, in filename order.
4. Add `http://localhost:3000/auth/callback` and `http://localhost:3000/auth/recovery-callback` to Supabase Auth's allowed redirect URLs. Add the equivalent production callback URLs when deploying.
5. Start or restart the app with `npm run dev`.

The homepage shows an explicit setup message until the Supabase variables are present. Published track rows and storage assets are read using the publishable key and database/storage RLS. Never place a service-role key in the browser or a `NEXT_PUBLIC_` variable.

## Current implementation

- Supabase-backed published track catalog with database validation.
- Song detail popups with contributor photos, a connected DNA map, song metadata, and credits; listeners can open each contributor's published contribution history.
- Signed-in listeners can like songs, follow artists, create private playlists, and discuss published songs with their email username shown. Artists can reply and pin one comment per song from Artist Studio; artist replies are highlighted.
- Live catalog search that updates as listeners type and offers artist/contributor result popups.
- Debounced YouTube Music song search alongside local catalog results; signed-in listeners can import a result as a shared catalog entry and use the player, artist follow, comments, likes, saved library, and playlists. Its DNA view looks up exact recording matches in MusicBrainz and shows its community-maintained contributor relationships with source links; ambiguous matches are withheld. This uses unofficial YouTube Music search and the public MusicBrainz API. MusicBrainz access is for non-commercial use unless separately licensed, is limited to one request per second, and contributor coverage varies.
- Persistent light and dark themes, with smooth scrolling and hidden scrollbars.
- Site-wide black, white, and graphite design with blurred hover states and an in-app playback queue; listeners can add, reorder, play, and remove upcoming tracks.
- Taste-based song suggestions use your liked tracks and followed artists; play them as an auto-generated queue, enable autoplay after the queue, and set a sleep timer by duration or current track.
- Public community blog feed at `/blog`; signed-in listeners and artists can publish instantly and manage their own posts.
- Signed URLs for private track audio and artwork.
- Client-side catalog search and HTML5 audio playback.
- Responsive RUSKAYA shell with mobile navigation and a safe-area-aware player.
- Supabase SSR email/password signup, login, callback, session refresh, and sign-out.
- Email/password is the only sign-in method; social OAuth buttons are not used.
- Signup choice for Artist or Listener, with matching onboarding/dashboard redirects.
- Email password-reset links with callback verification and authenticated password updates.
- Owner-scoped artist profile creation/editing with photo uploads, plus draft track upload, edit, and delete.
- Optional contributor photo uploads during credit submission, shown in Song DNA.
- Private audio/artwork storage with owner-scoped RLS policies.
- Required composer, lyricist, mixing, and mastering credits with reasoned exceptions.
- Atomic track submission for review; artists cannot directly publish tracks.
- Admin review queue with approve/publish and rejection feedback.
- Signed-in listener library with per-user saved tracks.
- Listener dashboard with liked songs, followed artists, and private playlists containing published tracks.

There is no built-in admin password. Create or use a confirmed email/password account. Migration `202612040001_admin_email_allowlist.sql` allow-lists the provided Supabase Auth user ID. The unlinked, sign-in-only admin entry is `/admin/login`; the server and database still verify the account's admin allow-list membership before showing or changing review data. To disable previously configured social providers project-wide, turn them off under Supabase Authentication → Providers.

Apply `202612040002_artist_contributor_avatars.sql` after the earlier migrations to enable artist and contributor avatar storage and the avatar-aware track submission RPC.
Apply `202612040003_contributor_search_and_selection.sql` after it to enable searchable contributor cards and link selected directory entries to new track credits.
Apply `202612040004_listener_engagement.sql` after it to enable song likes, artist follows, private playlists, and artist-highlighted song discussions.
Apply `202612040005_fix_track_comment_rls_recursion.sql` after it to fix recursive row-level security during comment posting. This corrective migration is required if `202612040004_listener_engagement.sql` was already applied.
Apply `202612040006_artist_discussion_and_pins.sql` after it to show listener email usernames and allow each artist to pin one comment per song.
Apply `202612040007_listener_comment_replies.sql` after it to let listeners reply to top-level comments; listener and artist replies remain shown in separate roles, with artist reply controls in Artist Studio.
Apply `202612080001_youtube_music_catalog_items.sql` after it to enable authenticated imports of YouTube Music songs as shared catalog entries for likes, comments, follows, and playlists.
Until that migration is applied, the existing RUSKAYA catalog still loads, but YouTube Music imports are unavailable.
Apply `202612090001_public_blog_posts.sql` after it to enable the public community blog. Anyone can read posts; signed-in users can publish, edit, and delete their own posts.
Apply `202612090002_blog_ranking_and_likes.sql` after it to enable post likes and ranking by trending engagement, newest posts, likes, and artist follower reach.

To grant admin access from the Supabase SQL Editor (for example, if the migration has already been applied):

```sql
insert into public.ruskaya_admins (user_id)
values ('3bacf36b-d519-4ff7-bc67-6f0eb1931897')
on conflict (user_id) do nothing;
```

The admin panel is at `/admin`; the listener library is at `/listener-dashboard`. Contributor profile claiming and broader moderation workflows remain subsequent development phases.
