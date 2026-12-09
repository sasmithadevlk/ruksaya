alter table public.artists
  add column source text not null default 'ruskaya',
  add column source_artist_id text,
  add constraint artists_source_check
    check (source in ('ruskaya', 'youtube_music')),
  add constraint artists_source_identity_check
    check (
      (source = 'ruskaya' and source_artist_id is null)
      or (source = 'youtube_music' and source_artist_id is not null)
    );

create unique index artists_source_artist_id_unique
  on public.artists (source, source_artist_id)
  where source_artist_id is not null;

alter table public.tracks
  add column source text not null default 'ruskaya',
  add column external_id text,
  add column external_album text,
  add column external_cover_url text,
  add column external_url text,
  add constraint tracks_source_check
    check (source in ('ruskaya', 'youtube_music')),
  add constraint tracks_external_identity_check
    check (
      (
        source = 'ruskaya'
        and external_id is null
        and external_album is null
        and external_cover_url is null
        and external_url is null
      )
      or (
        source = 'youtube_music'
        and external_id is not null
        and external_id ~ '^[A-Za-z0-9_-]{11}$'
        and external_url = 'https://music.youtube.com/watch?v=' || external_id
        and audio_path is null
      )
    );

create unique index tracks_external_id_unique
  on public.tracks (source, external_id)
  where external_id is not null;

create or replace function public.import_youtube_music_track(
  p_video_id text,
  p_title text,
  p_artist_name text,
  p_artist_source_id text,
  p_album text,
  p_duration_seconds integer,
  p_is_explicit boolean,
  p_cover_url text
)
returns table (track_id uuid, artist_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_artist_source_id text;
  v_artist_slug text;
  v_artist_id uuid;
  v_track_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in before adding a YouTube Music song to RUSKAYA.';
  end if;

  if p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$' then
    raise exception 'The YouTube Music video ID is invalid.';
  end if;
  if p_title is null or length(trim(p_title)) not between 1 and 120 then
    raise exception 'Song titles must be between 1 and 120 characters.';
  end if;
  if p_artist_name is null or length(trim(p_artist_name)) not between 1 and 120 then
    raise exception 'Artist names must be between 1 and 120 characters.';
  end if;
  if p_album is not null and length(trim(p_album)) > 200 then
    raise exception 'Album names must be 200 characters or fewer.';
  end if;
  if p_duration_seconds is not null and p_duration_seconds not between 0 and 86400 then
    raise exception 'Song duration is invalid.';
  end if;
  if p_cover_url is not null
     and p_cover_url !~ '^https://(yt3|lh3)\.googleusercontent\.com/'
     and p_cover_url !~ '^https://i\.ytimg\.com/' then
    raise exception 'The YouTube Music cover URL is invalid.';
  end if;
  if p_artist_source_id is not null
     and p_artist_source_id !~ '^[A-Za-z0-9_-]{1,200}$' then
    raise exception 'The YouTube Music artist ID is invalid.';
  end if;

  v_artist_source_id := coalesce(
    nullif(trim(p_artist_source_id), ''),
    'name-' || md5(lower(trim(p_artist_name)))
  );
  v_artist_slug := 'youtube-music-'
    || coalesce(
      nullif(trim(both '-' from left(regexp_replace(lower(trim(p_artist_name)), '[^a-z0-9]+', '-', 'g'), 80)), ''),
      'artist'
    )
    || '-'
    || substr(md5(v_artist_source_id), 1, 12);

  insert into public.artists (display_name, slug, source, source_artist_id)
  values (trim(p_artist_name), v_artist_slug, 'youtube_music', v_artist_source_id)
  on conflict (source, source_artist_id) where source_artist_id is not null
  do update set display_name = excluded.display_name
  returning id into v_artist_id;

  insert into public.tracks (
    title,
    artist_id,
    is_explicit,
    duration_seconds,
    status,
    source,
    external_id,
    external_album,
    external_cover_url,
    external_url
  )
  values (
    trim(p_title),
    v_artist_id,
    coalesce(p_is_explicit, false),
    p_duration_seconds,
    'published',
    'youtube_music',
    p_video_id,
    nullif(trim(p_album), ''),
    p_cover_url,
    'https://music.youtube.com/watch?v=' || p_video_id
  )
  on conflict (source, external_id) where external_id is not null
  do update set
    title = excluded.title,
    artist_id = excluded.artist_id,
    is_explicit = excluded.is_explicit,
    duration_seconds = excluded.duration_seconds,
    external_album = excluded.external_album,
    external_cover_url = excluded.external_cover_url,
    external_url = excluded.external_url,
    updated_at = now()
  returning id into v_track_id;

  return query select v_track_id, v_artist_id;
end;
$$;

revoke all on function public.import_youtube_music_track(
  text, text, text, text, text, integer, boolean, text
) from public, anon, authenticated;
grant execute on function public.import_youtube_music_track(
  text, text, text, text, text, integer, boolean, text
) to authenticated;
