drop policy if exists "Listeners and artists comment on published tracks"
  on public.track_comments;

create policy "Listeners and artists comment on published tracks"
  on public.track_comments for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from public.tracks
      where tracks.id = track_comments.track_id and tracks.status = 'published'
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
