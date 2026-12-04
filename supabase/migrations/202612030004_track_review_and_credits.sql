alter table public.tracks
  add column if not exists credits_confirmed_at timestamptz,
  add column if not exists credits_confirmed_by uuid references auth.users(id) on delete set null;

create table if not exists public.track_credit_exceptions (
  id uuid primary key default gen_random_uuid(),
  track_id uuid not null references public.tracks(id) on delete cascade,
  role_id uuid not null references public.contributor_roles(id) on delete restrict,
  reason text not null check (length(trim(reason)) between 1 and 500),
  created_at timestamptz not null default now(),
  constraint track_credit_exceptions_unique unique (track_id, role_id)
);

alter table public.track_credit_exceptions enable row level security;

drop policy if exists "Published credit exceptions are visible to everyone"
  on public.track_credit_exceptions;
create policy "Published credit exceptions are visible to everyone"
  on public.track_credit_exceptions for select to anon, authenticated
  using (exists (
    select 1 from public.tracks
    where tracks.id = track_credit_exceptions.track_id and tracks.status = 'published'
  ));
drop policy if exists "Artists read exceptions for their own tracks"
  on public.track_credit_exceptions;
create policy "Artists read exceptions for their own tracks"
  on public.track_credit_exceptions for select to authenticated
  using (exists (
    select 1 from public.tracks
    join public.artists on artists.id = tracks.artist_id
    where tracks.id = track_credit_exceptions.track_id and artists.owner_id = auth.uid()
  ));

grant select on table public.track_credit_exceptions to anon, authenticated;

drop policy if exists "Artists update their draft tracks" on public.tracks;
drop policy if exists "Artists update draft tracks only" on public.tracks;
create policy "Artists update draft tracks only"
  on public.tracks for update to authenticated
  using (
    status = 'draft'
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  )
  with check (
    status = 'draft'
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  );

create or replace function public.submit_track_for_review(
  p_track_id uuid,
  p_credits jsonb,
  p_exceptions jsonb,
  p_credits_confirmed boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_track public.tracks%rowtype;
  v_required_slug text;
  v_credit_count integer;
  v_exception_count integer;
  v_credit_entry jsonb;
  v_exception_entry jsonb;
  v_name_entry jsonb;
  v_role_slug text;
  v_role_id uuid;
  v_contributor_id uuid;
  v_name text;
  v_names text[];
  v_seen_roles text[] := array[]::text[];
  v_slug_base text;
  v_order integer := 0;
begin
  if v_user_id is null then
    raise exception 'Sign in before submitting a track.';
  end if;
  if p_credits_confirmed is distinct from true then
    raise exception 'Confirm that the contributor credits are accurate and authorized.';
  end if;
  if coalesce(jsonb_typeof(p_credits), '') <> 'array'
    or coalesce(jsonb_typeof(p_exceptions), '') <> 'array' then
    raise exception 'Invalid contributor credit data.';
  end if;
  if jsonb_array_length(p_credits) > 20 or jsonb_array_length(p_exceptions) > 4 then
    raise exception 'Too many contributor credit entries.';
  end if;

  select tracks.* into v_track
  from public.tracks
  join public.artists on artists.id = tracks.artist_id
  where tracks.id = p_track_id
    and artists.owner_id = v_user_id
    and tracks.status = 'draft'
  for update of tracks;

  if not found then
    raise exception 'Draft track not found or you are not authorized to submit it.';
  end if;
  if nullif(trim(v_track.audio_path), '') is null
    or nullif(trim(v_track.cover_path), '') is null then
    raise exception 'Upload both audio and cover artwork before submitting for review.';
  end if;

  foreach v_required_slug in array array['composer', 'lyricist', 'mixing-engineer', 'mastering-engineer']
  loop
    select count(*) into v_credit_count
    from jsonb_array_elements(p_credits) as credit(item)
    where item->>'roleSlug' = v_required_slug
      and case
        when jsonb_typeof(item->'names') = 'array' then jsonb_array_length(item->'names') > 0
        else false
      end;

    select count(*) into v_exception_count
    from jsonb_array_elements(p_exceptions) as exceptions(item)
    where item->>'roleSlug' = v_required_slug
      and length(trim(coalesce(item->>'reason', ''))) between 1 and 500;

    if v_credit_count + v_exception_count <> 1 then
      raise exception 'Add contributors or a reasoned Not applicable response for %.', v_required_slug;
    end if;
  end loop;

  for v_credit_entry in
    select value from jsonb_array_elements(p_credits)
  loop
    v_role_slug := nullif(trim(v_credit_entry->>'roleSlug'), '');
    if v_role_slug is null or coalesce(jsonb_typeof(v_credit_entry->'names'), '') <> 'array' then
      raise exception 'Invalid contributor role entry.';
    end if;
    if v_role_slug not in ('composer', 'lyricist', 'mixing-engineer', 'mastering-engineer', 'music-producer') then
      raise exception 'Unsupported contributor role: %.', v_role_slug;
    end if;
    if v_role_slug = any(v_seen_roles) then
      raise exception 'Each contributor role can only be submitted once.';
    end if;
    v_seen_roles := array_append(v_seen_roles, v_role_slug);
    if jsonb_array_length(v_credit_entry->'names') > 20 then
      raise exception 'Add no more than 20 contributors to each role.';
    end if;
    v_names := array[]::text[];

    select id into v_role_id
    from public.contributor_roles
    where slug = v_role_slug and is_system_role;
    if v_role_id is null then
      raise exception 'Unknown contributor role: %.', v_role_slug;
    end if;

    for v_name_entry in
      select value from jsonb_array_elements(v_credit_entry->'names')
    loop
      if jsonb_typeof(v_name_entry) is distinct from 'string' then
        raise exception 'Contributor names must be text.';
      end if;
      v_name := trim(v_name_entry #>> '{}');
      if length(v_name) < 2 or length(v_name) > 100 then
        raise exception 'Contributor names must be between 2 and 100 characters.';
      end if;
      if lower(v_name) = any(v_names) then
        raise exception 'A contributor cannot be listed more than once for the same role.';
      end if;
      v_names := array_append(v_names, lower(v_name));

      select credits.contributor_id into v_contributor_id
      from public.track_credits as credits
      join public.music_contributors as contributors on contributors.id = credits.contributor_id
      where credits.track_id = p_track_id
        and lower(contributors.display_name) = lower(v_name)
      limit 1;

      if v_contributor_id is null then
        v_slug_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
        if v_slug_base = '' then
          v_slug_base := 'contributor';
        end if;
        insert into public.music_contributors (display_name, slug)
        values (v_name, v_slug_base || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
        returning id into v_contributor_id;
      end if;

      insert into public.track_credits (track_id, contributor_id, role_id, credit_order)
      values (p_track_id, v_contributor_id, v_role_id, v_order);
      v_order := v_order + 1;
      v_contributor_id := null;
    end loop;
  end loop;

  for v_exception_entry in
    select value from jsonb_array_elements(p_exceptions)
  loop
    v_role_slug := nullif(trim(v_exception_entry->>'roleSlug'), '');
    if v_role_slug is null
      or v_role_slug not in ('composer', 'lyricist', 'mixing-engineer', 'mastering-engineer') then
      raise exception 'Not applicable is only available for the required credit roles.';
    end if;
    if length(trim(coalesce(v_exception_entry->>'reason', ''))) not between 1 and 500 then
      raise exception 'Provide a reason of 1 to 500 characters for each Not applicable credit.';
    end if;

    select id into v_role_id
    from public.contributor_roles
    where slug = v_role_slug and is_system_role;
    if v_role_id is null then
      raise exception 'Unknown contributor role: %.', v_role_slug;
    end if;
    insert into public.track_credit_exceptions (track_id, role_id, reason)
    values (p_track_id, v_role_id, trim(v_exception_entry->>'reason'));
  end loop;

  update public.tracks
  set status = 'pending',
      credits_confirmed_at = now(),
      credits_confirmed_by = v_user_id,
      updated_at = now()
  where id = p_track_id;
end;
$$;

revoke all on function public.submit_track_for_review(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.submit_track_for_review(uuid, jsonb, jsonb, boolean) to authenticated;
