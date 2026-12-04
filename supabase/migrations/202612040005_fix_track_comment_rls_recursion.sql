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
