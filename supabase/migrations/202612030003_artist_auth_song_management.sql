alter table public.artists
  add column owner_id uuid references auth.users(id) on delete set null;

create unique index artists_owner_id_unique on public.artists (owner_id) where owner_id is not null;

create policy "Users create their own artist profiles"
  on public.artists for insert to authenticated
  with check (owner_id = auth.uid());
create policy "Users update their own artist profiles"
  on public.artists for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());
create policy "Users delete their own artist profiles"
  on public.artists for delete to authenticated
  using (owner_id = auth.uid());

create policy "Artists read their own unpublished tracks"
  on public.tracks for select to authenticated
  using (
    exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  );
create policy "Artists create draft tracks"
  on public.tracks for insert to authenticated
  with check (
    status = 'draft'
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  );
create policy "Artists update their draft tracks"
  on public.tracks for update to authenticated
  using (
    exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  )
  with check (
    status in ('draft', 'pending')
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  );
create policy "Artists delete their tracks"
  on public.tracks for delete to authenticated
  using (
    status <> 'published'
    and exists (
      select 1 from public.artists
      where artists.id = tracks.artist_id and artists.owner_id = auth.uid()
    )
  );

grant insert, update, delete on table public.artists to authenticated;
grant insert, update, delete on table public.tracks to authenticated;

update storage.buckets
set file_size_limit = 104857600,
    allowed_mime_types = array['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/flac', 'audio/x-flac']
where id = 'track-audio';

update storage.buckets
set file_size_limit = 10485760,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id = 'track-artwork';

create policy "Artists upload their own audio"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'track-audio'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  );
create policy "Artists update their own audio"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'track-audio'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  )
  with check (
    bucket_id = 'track-audio'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  );
create policy "Artists delete their own audio"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'track-audio'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  );

create policy "Artists upload their own artwork"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'track-artwork'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  );
create policy "Artists update their own artwork"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'track-artwork'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  )
  with check (
    bucket_id = 'track-artwork'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  );
create policy "Artists delete their own artwork"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'track-artwork'
    and exists (
      select 1 from public.artists
      where artists.owner_id = auth.uid()
        and artists.id::text = (storage.foldername(objects.name))[1]
    )
  );

grant insert, update, delete on table storage.objects to authenticated;
