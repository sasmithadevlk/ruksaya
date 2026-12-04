alter table public.artists
  add column if not exists avatar_path text;

drop policy if exists "Public artist and contributor avatars can be signed"
  on storage.objects;
create policy "Public artist and contributor avatars can be signed"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'track-artwork'
    and (
      exists (
        select 1 from public.artists
        where artists.avatar_path = objects.name
      )
      or exists (
        select 1 from public.music_contributors
        where music_contributors.avatar_path = objects.name
      )
    )
  );

create or replace function public.submit_track_for_review_with_avatars(
  p_track_id uuid,
  p_credits jsonb,
  p_exceptions jsonb,
  p_credits_confirmed boolean,
  p_avatar_updates jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_artist_id uuid;
  v_avatar_entry jsonb;
  v_contributor_name text;
  v_avatar_path text;
  v_contributor_id uuid;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting a track.';
  end if;
  if coalesce(jsonb_typeof(p_avatar_updates), '') <> 'array'
    or jsonb_array_length(p_avatar_updates) > 100 then
    raise exception 'Invalid contributor avatar data.';
  end if;

  select artists.id into v_artist_id
  from public.tracks
  join public.artists on artists.id = tracks.artist_id
  where tracks.id = p_track_id
    and artists.owner_id = v_user_id
    and tracks.status = 'draft'
  for update of tracks;

  if not found then
    raise exception 'Draft track not found or you are not authorized to submit it.';
  end if;

  perform public.submit_track_for_review(
    p_track_id,
    p_credits,
    p_exceptions,
    p_credits_confirmed
  );

  for v_avatar_entry in
    select value from jsonb_array_elements(p_avatar_updates)
  loop
    if jsonb_typeof(v_avatar_entry->'name') is distinct from 'string'
      or jsonb_typeof(v_avatar_entry->'path') is distinct from 'string' then
      raise exception 'Contributor avatar entries must include a name and path.';
    end if;

    v_contributor_name := trim(v_avatar_entry->>'name');
    v_avatar_path := trim(v_avatar_entry->>'path');
    if length(v_contributor_name) not between 2 and 100 then
      raise exception 'Contributor avatar name is invalid.';
    end if;
    if v_avatar_path !~ (
      '^' || v_artist_id::text || '/contributors/[A-Za-z0-9._-]+[.](jpg|jpeg|png|webp)$'
    ) then
      raise exception 'Contributor avatar path is invalid.';
    end if;
    if not exists (
      select 1 from storage.objects
      where bucket_id = 'track-artwork' and name = v_avatar_path
    ) then
      raise exception 'Contributor avatar file was not uploaded.';
    end if;

    select contributors.id into v_contributor_id
    from public.music_contributors as contributors
    join public.track_credits as credits
      on credits.contributor_id = contributors.id
    where credits.track_id = p_track_id
      and lower(contributors.display_name) = lower(v_contributor_name)
    order by credits.credit_order
    limit 1;

    if v_contributor_id is null then
      raise exception 'Avatar does not match a contributor on this track.';
    end if;

    update public.music_contributors
    set avatar_path = v_avatar_path
    where id = v_contributor_id;
    v_contributor_id := null;
  end loop;
end;
$$;

revoke all on function public.submit_track_for_review_with_avatars(uuid, jsonb, jsonb, boolean, jsonb)
  from public, anon;
grant execute on function public.submit_track_for_review_with_avatars(uuid, jsonb, jsonb, boolean, jsonb)
  to authenticated;
