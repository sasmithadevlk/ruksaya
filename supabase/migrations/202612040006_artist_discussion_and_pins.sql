alter table public.track_comments
  add column if not exists author_name text not null default 'Listener';

update public.track_comments as comments
set author_name = coalesce(
  case
    when comments.is_artist then (
      select artists.display_name
      from public.tracks
      join public.artists on artists.id = tracks.artist_id
      where tracks.id = comments.track_id
    )
  end,
  nullif(split_part(coalesce((
    select users.email
    from auth.users as users
    where users.id = comments.author_id
  ), ''), '@', 1), ''),
  'Listener'
);

grant select (author_name) on table public.track_comments to anon, authenticated;

create table public.track_comment_pins (
  track_id uuid primary key references public.tracks(id) on delete cascade,
  comment_id uuid not null,
  pinned_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint track_comment_pins_comment_same_track_fk
    foreign key (comment_id, track_id)
    references public.track_comments(id, track_id)
    on delete cascade
);

create index track_comment_pins_comment_idx
  on public.track_comment_pins (comment_id, track_id);

alter table public.track_comment_pins enable row level security;
revoke all on table public.track_comment_pins from public, anon, authenticated;
grant select (track_id, comment_id, created_at)
  on table public.track_comment_pins to anon, authenticated;

create policy "Pinned comments for published tracks are visible"
  on public.track_comment_pins for select to anon, authenticated
  using (
    exists (
      select 1 from public.tracks
      where tracks.id = track_comment_pins.track_id and tracks.status = 'published'
    )
  );

create or replace function public.set_track_comment_artist_flag()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_artist_name text;
  v_listener_email text;
begin
  if auth.uid() is null then
    raise exception 'Sign in before commenting on a track.';
  end if;

  new.author_id := auth.uid();
  select artists.display_name
  into v_artist_name
  from public.tracks
  join public.artists on artists.id = tracks.artist_id
  where tracks.id = new.track_id
    and tracks.status = 'published'
    and artists.owner_id = auth.uid();

  new.is_artist := v_artist_name is not null;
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
  elsif new.is_artist then
    raise exception 'Artist comments must be posted as replies from Artist Studio.';
  end if;

  if new.is_artist then
    new.author_name := v_artist_name;
  else
    select users.email
    into v_listener_email
    from auth.users as users
    where users.id = auth.uid();
    new.author_name := coalesce(
      nullif(split_part(coalesce(v_listener_email, ''), '@', 1), ''),
      'Listener'
    );
  end if;

  return new;
end;
$$;

create or replace function public.pin_track_comment(
  p_track_id uuid,
  p_comment_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before pinning a comment.';
  end if;
  if not exists (
    select 1
    from public.tracks
    join public.artists on artists.id = tracks.artist_id
    where tracks.id = p_track_id
      and tracks.status = 'published'
      and artists.owner_id = auth.uid()
  ) then
    raise exception 'Only the artist who owns this published track can pin a comment.';
  end if;
  if not exists (
    select 1
    from public.track_comments
    where id = p_comment_id and track_id = p_track_id
  ) then
    raise exception 'Choose a comment from this track.';
  end if;

  insert into public.track_comment_pins (track_id, comment_id, pinned_by)
  values (p_track_id, p_comment_id, auth.uid())
  on conflict (track_id) do update
  set comment_id = excluded.comment_id,
      pinned_by = excluded.pinned_by,
      created_at = now();
end;
$$;

create or replace function public.unpin_track_comment(p_track_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before unpinning a comment.';
  end if;
  if not exists (
    select 1
    from public.tracks
    join public.artists on artists.id = tracks.artist_id
    where tracks.id = p_track_id
      and tracks.status = 'published'
      and artists.owner_id = auth.uid()
  ) then
    raise exception 'Only the artist who owns this published track can unpin a comment.';
  end if;

  delete from public.track_comment_pins
  where track_id = p_track_id;
end;
$$;

revoke all on function public.pin_track_comment(uuid, uuid) from public, anon;
grant execute on function public.pin_track_comment(uuid, uuid) to authenticated;
revoke all on function public.unpin_track_comment(uuid) from public, anon;
grant execute on function public.unpin_track_comment(uuid) to authenticated;
