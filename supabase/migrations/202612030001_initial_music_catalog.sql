create extension if not exists pgcrypto;

create table public.artists (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  slug text not null unique,
  biography text,
  created_at timestamptz not null default now()
);

create table public.music_contributors (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  slug text not null unique,
  profile_id uuid references auth.users(id) on delete set null,
  avatar_path text,
  biography text,
  is_verified boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.contributor_roles (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  is_system_role boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.contributor_roles (name, slug) values
  ('Primary Artist', 'primary-artist'),
  ('Featured Artist', 'featured-artist'),
  ('Composer', 'composer'),
  ('Lyricist', 'lyricist'),
  ('Music Producer', 'music-producer'),
  ('Mixing Engineer', 'mixing-engineer'),
  ('Mastering Engineer', 'mastering-engineer'),
  ('Executive Producer', 'executive-producer'),
  ('Arranger', 'arranger'),
  ('Instrumentalist', 'instrumentalist'),
  ('Vocalist', 'vocalist'),
  ('Background Vocalist', 'background-vocalist'),
  ('Recording Engineer', 'recording-engineer'),
  ('Sound Designer', 'sound-designer'),
  ('Beatmaker', 'beatmaker'),
  ('Session Musician', 'session-musician'),
  ('Photographer', 'photographer'),
  ('Artwork Designer', 'artwork-designer'),
  ('Music Video Director', 'music-video-director'),
  ('Other Contributor', 'other-contributor');

create table public.tracks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  artist_id uuid not null references public.artists(id) on delete restrict,
  description text,
  genre text,
  language text,
  release_date date,
  is_explicit boolean not null default false,
  duration_seconds integer check (duration_seconds is null or duration_seconds >= 0),
  cover_path text,
  audio_path text,
  status text not null default 'draft' check (status in ('draft', 'pending', 'published', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.track_credits (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks(id) on delete cascade,
  contributor_id uuid not null references public.music_contributors(id) on delete restrict,
  role_id uuid references public.contributor_roles(id) on delete restrict,
  custom_role_name text,
  contribution_description text,
  credit_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint track_credits_role_required check (
    role_id is not null or nullif(trim(custom_role_name), '') is not null
  ),
  constraint track_credits_identity_role_unique unique (track_id, contributor_id, role_id)
);

create table public.artist_collaborations (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks(id) on delete cascade,
  artist_id uuid not null references public.artists(id) on delete restrict,
  collaboration_type text not null,
  created_at timestamptz not null default now(),
  constraint artist_collaborations_unique unique (track_id, artist_id, collaboration_type)
);

create table public.contributor_links (
  id uuid primary key default gen_random_uuid(),
  contributor_id uuid not null references public.music_contributors(id) on delete cascade,
  platform text not null,
  url text not null,
  constraint contributor_links_unique unique (contributor_id, platform, url)
);

create table public.contributor_claims (
  id uuid primary key default gen_random_uuid(),
  contributor_id uuid not null references public.music_contributors(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint contributor_claims_once unique (contributor_id, user_id)
);

create index tracks_published_created_idx on public.tracks (created_at desc) where status = 'published';
create index tracks_artist_idx on public.tracks (artist_id);
create index track_credits_contributor_idx on public.track_credits (contributor_id, track_id);
create index track_credits_role_idx on public.track_credits (role_id, track_id);
create index artist_collaborations_artist_idx on public.artist_collaborations (artist_id, track_id);

alter table public.artists enable row level security;
alter table public.tracks enable row level security;
alter table public.music_contributors enable row level security;
alter table public.contributor_roles enable row level security;
alter table public.track_credits enable row level security;
alter table public.artist_collaborations enable row level security;
alter table public.contributor_links enable row level security;
alter table public.contributor_claims enable row level security;

create policy "Artists are visible to everyone"
  on public.artists for select to anon, authenticated using (true);
create policy "Published tracks are visible to everyone"
  on public.tracks for select to anon, authenticated using (status = 'published');
create policy "Contributors are visible to everyone"
  on public.music_contributors for select to anon, authenticated using (true);
create policy "Contributor roles are visible to everyone"
  on public.contributor_roles for select to anon, authenticated using (true);
create policy "Credits for published tracks are visible to everyone"
  on public.track_credits for select to anon, authenticated
  using (exists (
    select 1 from public.tracks
    where tracks.id = track_credits.track_id and tracks.status = 'published'
  ));
create policy "Collaborations for published tracks are visible to everyone"
  on public.artist_collaborations for select to anon, authenticated
  using (exists (
    select 1 from public.tracks
    where tracks.id = artist_collaborations.track_id and tracks.status = 'published'
  ));
create policy "Contributor links are visible to everyone"
  on public.contributor_links for select to anon, authenticated using (true);

insert into storage.buckets (id, name, public)
values ('track-audio', 'track-audio', false), ('track-artwork', 'track-artwork', false)
on conflict (id) do nothing;

create policy "Published track audio can be signed"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'track-audio'
    and exists (
      select 1 from public.tracks
      where tracks.audio_path = objects.name and tracks.status = 'published'
    )
  );
create policy "Published track artwork can be signed"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'track-artwork'
    and exists (
      select 1 from public.tracks
      where tracks.cover_path = objects.name and tracks.status = 'published'
    )
  );
