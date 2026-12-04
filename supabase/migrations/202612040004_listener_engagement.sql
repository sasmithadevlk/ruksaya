create table public.track_likes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

alter table public.track_likes enable row level security;
revoke all on table public.track_likes from public, anon, authenticated;
grant select (track_id, created_at), insert (track_id) on table public.track_likes to authenticated;
grant delete on table public.track_likes to authenticated;

create index track_likes_user_created_idx on public.track_likes (user_id, created_at desc);

create policy "Listeners read their own track likes"
  on public.track_likes for select to authenticated
  using (user_id = auth.uid());
create policy "Listeners like published tracks"
  on public.track_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.tracks
      where tracks.id = track_likes.track_id and tracks.status = 'published'
    )
  );
create policy "Listeners remove their own track likes"
  on public.track_likes for delete to authenticated
  using (user_id = auth.uid());

create table public.artist_follows (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  artist_id uuid not null references public.artists(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, artist_id)
);

alter table public.artist_follows enable row level security;
revoke all on table public.artist_follows from public, anon, authenticated;
grant select (artist_id, created_at), insert (artist_id) on table public.artist_follows to authenticated;
grant delete on table public.artist_follows to authenticated;

create index artist_follows_user_created_idx on public.artist_follows (user_id, created_at desc);

create policy "Listeners read their own artist follows"
  on public.artist_follows for select to authenticated
  using (user_id = auth.uid());
create policy "Listeners follow artists with published music"
  on public.artist_follows for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.tracks
      where tracks.artist_id = artist_follows.artist_id and tracks.status = 'published'
    )
  );
create policy "Listeners unfollow their own artists"
  on public.artist_follows for delete to authenticated
  using (user_id = auth.uid());

create table public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now()
);

alter table public.playlists enable row level security;
revoke all on table public.playlists from public, anon, authenticated;
grant select (id, name, created_at), insert (name) on table public.playlists to authenticated;
grant delete on table public.playlists to authenticated;

create index playlists_user_created_idx on public.playlists (user_id, created_at desc);

create policy "Listeners manage their own playlists"
  on public.playlists for select to authenticated
  using (user_id = auth.uid());
create policy "Listeners create their own playlists"
  on public.playlists for insert to authenticated
  with check (user_id = auth.uid());
create policy "Listeners delete their own playlists"
  on public.playlists for delete to authenticated
  using (user_id = auth.uid());

create table public.playlist_tracks (
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (playlist_id, track_id)
);

alter table public.playlist_tracks enable row level security;
revoke all on table public.playlist_tracks from public, anon, authenticated;
grant select (playlist_id, track_id, created_at), insert (playlist_id, track_id) on table public.playlist_tracks to authenticated;
grant delete on table public.playlist_tracks to authenticated;

create policy "Listeners read tracks in their own playlists"
  on public.playlist_tracks for select to authenticated
  using (
    exists (
      select 1 from public.playlists
      where playlists.id = playlist_tracks.playlist_id and playlists.user_id = auth.uid()
    )
  );
create policy "Listeners add published tracks to their own playlists"
  on public.playlist_tracks for insert to authenticated
  with check (
    exists (
      select 1 from public.playlists
      where playlists.id = playlist_tracks.playlist_id and playlists.user_id = auth.uid()
    )
    and exists (
      select 1 from public.tracks
      where tracks.id = playlist_tracks.track_id and tracks.status = 'published'
    )
  );
create policy "Listeners remove tracks from their own playlists"
  on public.playlist_tracks for delete to authenticated
  using (
    exists (
      select 1 from public.playlists
      where playlists.id = playlist_tracks.playlist_id and playlists.user_id = auth.uid()
    )
  );

create table public.track_comments (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks(id) on delete cascade,
  parent_comment_id uuid,
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 1000),
  is_artist boolean not null default false,
  created_at timestamptz not null default now(),
  constraint track_comments_id_track_unique unique (id, track_id),
  constraint track_comments_parent_same_track_fk
    foreign key (parent_comment_id, track_id)
    references public.track_comments(id, track_id)
    on delete cascade
);

create index track_comments_track_created_idx
  on public.track_comments (track_id, created_at);

alter table public.track_comments enable row level security;
revoke all on table public.track_comments from public, anon, authenticated;
grant select (id, track_id, parent_comment_id, body, is_artist, created_at)
  on table public.track_comments to anon, authenticated;
grant insert (track_id, parent_comment_id, body)
  on table public.track_comments to authenticated;

create policy "Published track comments are visible"
  on public.track_comments for select to anon, authenticated
  using (
    exists (
      select 1 from public.tracks
      where tracks.id = track_comments.track_id and tracks.status = 'published'
    )
  );
create policy "Listeners and artists comment on published tracks"
  on public.track_comments for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.tracks
      where tracks.id = track_comments.track_id and tracks.status = 'published'
    )
    and (
      parent_comment_id is null
      or exists (
        select 1
        from public.tracks
        join public.artists on artists.id = tracks.artist_id
        where tracks.id = track_comments.track_id
          and tracks.status = 'published'
          and artists.owner_id = auth.uid()
      )
    )
  );

create or replace function public.set_track_comment_artist_flag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before commenting on a track.';
  end if;

  new.author_id := auth.uid();
  select exists (
    select 1
    from public.tracks
    join public.artists on artists.id = tracks.artist_id
    where tracks.id = new.track_id
      and tracks.status = 'published'
      and artists.owner_id = auth.uid()
  )
  into new.is_artist;

  if new.parent_comment_id is not null then
    if not new.is_artist then
      raise exception 'Only the track artist can reply to comments.';
    end if;
    if not exists (
      select 1 from public.track_comments as parent
      where parent.id = new.parent_comment_id
        and parent.track_id = new.track_id
        and parent.parent_comment_id is null
    ) then
      raise exception 'Replies must be attached to a top-level comment on the same track.';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.set_track_comment_artist_flag() from public, anon, authenticated;
create trigger set_track_comment_artist_flag
  before insert on public.track_comments
  for each row execute function public.set_track_comment_artist_flag();
