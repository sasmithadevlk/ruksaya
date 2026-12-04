create or replace function public.submit_track_for_review_with_contributors(
  p_track_id uuid,
  p_credits jsonb,
  p_exceptions jsonb,
  p_credits_confirmed boolean,
  p_avatar_updates jsonb,
  p_selected_contributors jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_artist_id uuid;
  v_entry jsonb;
  v_role_slug text;
  v_name text;
  v_contributor_id uuid;
  v_avatar_path text;
  v_updated_count integer;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting a track.';
  end if;
  if coalesce(jsonb_typeof(p_avatar_updates), '') <> 'array'
    or jsonb_array_length(p_avatar_updates) > 100 then
    raise exception 'Invalid contributor avatar data.';
  end if;
  if coalesce(jsonb_typeof(p_selected_contributors), '') <> 'array'
    or jsonb_array_length(p_selected_contributors) > 100 then
    raise exception 'Invalid selected contributor data.';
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

  for v_entry in
    select value from jsonb_array_elements(p_selected_contributors)
  loop
    if jsonb_typeof(v_entry->'id') is distinct from 'string'
      or jsonb_typeof(v_entry->'name') is distinct from 'string'
      or jsonb_typeof(v_entry->'roleSlug') is distinct from 'string' then
      raise exception 'Selected contributor entries must include an id, name, and role.';
    end if;

    v_name := trim(v_entry->>'name');
    v_role_slug := trim(v_entry->>'roleSlug');
    if length(v_name) not between 2 and 100
      or v_role_slug not in ('composer', 'lyricist', 'mixing-engineer', 'mastering-engineer', 'music-producer') then
      raise exception 'Selected contributor data is invalid.';
    end if;
    if (v_entry->>'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Selected contributor id is invalid.';
    end if;
    v_contributor_id := (v_entry->>'id')::uuid;

    if not exists (
      select 1 from public.music_contributors
      where id = v_contributor_id and lower(display_name) = lower(v_name)
    ) then
      raise exception 'Selected contributor does not match the contributor directory.';
    end if;

    update public.track_credits as credits
    set contributor_id = v_contributor_id
    from public.music_contributors as inserted_contributor,
      public.contributor_roles as roles
    where credits.track_id = p_track_id
      and credits.contributor_id = inserted_contributor.id
      and credits.role_id = roles.id
      and roles.slug = v_role_slug
      and lower(inserted_contributor.display_name) = lower(v_name);
    get diagnostics v_updated_count = row_count;
    if v_updated_count <> 1 then
      raise exception 'Could not link selected contributor "%" to the submitted credit.', v_name;
    end if;
  end loop;

  for v_entry in
    select value from jsonb_array_elements(p_avatar_updates)
  loop
    if jsonb_typeof(v_entry->'name') is distinct from 'string'
      or jsonb_typeof(v_entry->'path') is distinct from 'string'
      or jsonb_typeof(v_entry->'roleSlug') is distinct from 'string' then
      raise exception 'Contributor avatar entries must include a name, role, and path.';
    end if;

    v_name := trim(v_entry->>'name');
    v_role_slug := trim(v_entry->>'roleSlug');
    v_avatar_path := trim(v_entry->>'path');
    if length(v_name) not between 2 and 100
      or v_role_slug not in ('composer', 'lyricist', 'mixing-engineer', 'mastering-engineer', 'music-producer') then
      raise exception 'Contributor avatar data is invalid.';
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

    if jsonb_typeof(v_entry->'contributorId') = 'string' then
      if (v_entry->>'contributorId') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Contributor avatar id is invalid.';
      end if;
      v_contributor_id := (v_entry->>'contributorId')::uuid;
      if not exists (
        select 1
        from public.track_credits as credits
        join public.contributor_roles as roles on roles.id = credits.role_id
        join public.music_contributors as contributors on contributors.id = credits.contributor_id
        where credits.track_id = p_track_id
          and credits.contributor_id = v_contributor_id
          and roles.slug = v_role_slug
          and lower(contributors.display_name) = lower(v_name)
      ) then
        raise exception 'Avatar does not match the selected contributor on this track.';
      end if;
    else
      select contributors.id into v_contributor_id
      from public.music_contributors as contributors
      join public.track_credits as credits on credits.contributor_id = contributors.id
      join public.contributor_roles as roles on roles.id = credits.role_id
      where credits.track_id = p_track_id
        and roles.slug = v_role_slug
        and lower(contributors.display_name) = lower(v_name)
      order by credits.credit_order
      limit 1;
    end if;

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

revoke all on function public.submit_track_for_review_with_contributors(uuid, jsonb, jsonb, boolean, jsonb, jsonb)
  from public, anon;
grant execute on function public.submit_track_for_review_with_contributors(uuid, jsonb, jsonb, boolean, jsonb, jsonb)
  to authenticated;
