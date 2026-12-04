create table if not exists public.ruskaya_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.ruskaya_admins enable row level security;
revoke all on table public.ruskaya_admins from public, anon, authenticated;

create or replace function public.is_ruskaya_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.ruskaya_admins
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_ruskaya_admin() from public, anon;
grant execute on function public.is_ruskaya_admin() to authenticated;

alter table public.tracks
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists review_notes text;

drop policy if exists "Artists update draft tracks only" on public.tracks;
drop policy if exists "Artists update drafts and rejected tracks" on public.tracks;
create policy "Artists update drafts and rejected tracks"
  on public.tracks for update to authenticated
  using (
    status in ('draft', 'rejected')
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  )
  with check (
    status in ('draft', 'rejected')
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  );

revoke insert, update on table public.tracks from authenticated;
grant insert (id, title, artist_id, genre, release_date, is_explicit, audio_path, cover_path, status)
  on table public.tracks to authenticated;
grant update (title, genre, release_date)
  on table public.tracks to authenticated;

create table if not exists public.listener_library (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  track_id uuid not null references public.tracks(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

alter table public.listener_library enable row level security;
grant select, insert, delete on table public.listener_library to authenticated;

drop policy if exists "Listeners read their library" on public.listener_library;
create policy "Listeners read their library"
  on public.listener_library for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Listeners save published tracks" on public.listener_library;
create policy "Listeners save published tracks"
  on public.listener_library for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.tracks
      where tracks.id = listener_library.track_id and tracks.status = 'published'
    )
  );

drop policy if exists "Listeners remove their saved tracks" on public.listener_library;
create policy "Listeners remove their saved tracks"
  on public.listener_library for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "RUSKAYA admins read pending media" on storage.objects;
create policy "RUSKAYA admins read pending media"
  on storage.objects for select to authenticated
  using (
    bucket_id in ('track-audio', 'track-artwork')
    and public.is_ruskaya_admin()
  );

create or replace function public.get_admin_review_queue()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_ruskaya_admin() then
    raise exception 'You are not authorized to review tracks.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', queue.id,
        'title', queue.title,
        'genre', queue.genre,
        'created_at', queue.created_at,
        'artist', queue.artist,
        'cover_path', queue.cover_path,
        'audio_path', queue.audio_path,
        'credits', queue.credits,
        'exceptions', queue.exceptions
      ) order by queue.created_at desc
    ),
    '[]'::jsonb
  )
  into v_result
  from (
    select
      tracks.id,
      tracks.title,
      tracks.genre,
      tracks.created_at,
      artists.display_name as artist,
      tracks.cover_path,
      tracks.audio_path,
      coalesce((
        select jsonb_agg(
          jsonb_build_object(
            'role', coalesce(roles.name, credits.custom_role_name, 'Other credit'),
            'contributor', contributors.display_name
          ) order by credits.credit_order
        )
        from public.track_credits as credits
        join public.music_contributors as contributors
          on contributors.id = credits.contributor_id
        left join public.contributor_roles as roles
          on roles.id = credits.role_id
        where credits.track_id = tracks.id
      ), '[]'::jsonb) as credits,
      coalesce((
        select jsonb_agg(
          jsonb_build_object('role', roles.name, 'reason', exceptions.reason)
          order by roles.name
        )
        from public.track_credit_exceptions as exceptions
        join public.contributor_roles as roles
          on roles.id = exceptions.role_id
        where exceptions.track_id = tracks.id
      ), '[]'::jsonb) as exceptions
    from public.tracks
    join public.artists on artists.id = tracks.artist_id
    where tracks.status = 'pending'
  ) as queue;

  return v_result;
end;
$$;

create or replace function public.revise_rejected_track(
  p_track_id uuid,
  p_title text,
  p_genre text,
  p_release_date date
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before editing a rejected track.';
  end if;
  if length(trim(coalesce(p_title, ''))) not between 1 and 120 then
    raise exception 'Track titles must be between 1 and 120 characters.';
  end if;
  if p_genre is not null and length(trim(p_genre)) > 80 then
    raise exception 'Genres must be 80 characters or fewer.';
  end if;

  update public.tracks
  set title = trim(p_title),
      genre = nullif(trim(p_genre), ''),
      release_date = p_release_date,
      status = 'draft',
      review_notes = null,
      reviewed_at = null,
      reviewed_by = null,
      updated_at = now()
  where id = p_track_id
    and status = 'rejected'
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    );

  if not found then
    raise exception 'Rejected track not found or you are not authorized to revise it.';
  end if;

  delete from public.track_credits where track_id = p_track_id;
  delete from public.track_credit_exceptions where track_id = p_track_id;
end;
$$;

create or replace function public.review_pending_track(
  p_track_id uuid,
  p_decision text,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_track public.tracks%rowtype;
  v_credits_complete boolean;
begin
  if auth.uid() is null or not public.is_ruskaya_admin() then
    raise exception 'You are not authorized to review tracks.';
  end if;
  if p_decision is null or p_decision not in ('publish', 'reject') then
    raise exception 'Choose publish or reject.';
  end if;
  if p_decision = 'reject'
    and length(trim(coalesce(p_notes, ''))) not between 3 and 500 then
    raise exception 'Provide a rejection reason between 3 and 500 characters.';
  end if;
  if length(trim(coalesce(p_notes, ''))) > 500 then
    raise exception 'Review notes must be 500 characters or fewer.';
  end if;

  select * into v_track
  from public.tracks
  where id = p_track_id and status = 'pending'
  for update;

  if not found then
    raise exception 'Pending track not found; it may already have been reviewed.';
  end if;
  if nullif(trim(v_track.audio_path), '') is null
    or nullif(trim(v_track.cover_path), '') is null
    or v_track.credits_confirmed_at is null
    or v_track.credits_confirmed_by is null then
    raise exception 'Track is missing required media or credit authorization.';
  end if;

  select bool_and(
    exists (
      select 1
      from public.track_credits as credits
      join public.contributor_roles as roles on roles.id = credits.role_id
      where credits.track_id = v_track.id and roles.slug = required.role_slug
    )
    or exists (
      select 1
      from public.track_credit_exceptions as exceptions
      join public.contributor_roles as roles on roles.id = exceptions.role_id
      where exceptions.track_id = v_track.id and roles.slug = required.role_slug
    )
  )
  into v_credits_complete
  from unnest(array['composer', 'lyricist', 'mixing-engineer', 'mastering-engineer']) as required(role_slug);

  if v_credits_complete is distinct from true then
    raise exception 'Track is missing one or more required credits.';
  end if;

  update public.tracks
  set status = case when p_decision = 'publish' then 'published' else 'rejected' end,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      review_notes = case when p_decision = 'reject' then trim(p_notes) else null end,
      updated_at = now()
  where id = v_track.id;
end;
$$;

revoke all on function public.get_admin_review_queue() from public, anon;
grant execute on function public.get_admin_review_queue() to authenticated;
revoke all on function public.revise_rejected_track(uuid, text, text, date) from public, anon;
grant execute on function public.revise_rejected_track(uuid, text, text, date) to authenticated;
revoke all on function public.review_pending_track(uuid, text, text) from public, anon;
grant execute on function public.review_pending_track(uuid, text, text) to authenticated;
