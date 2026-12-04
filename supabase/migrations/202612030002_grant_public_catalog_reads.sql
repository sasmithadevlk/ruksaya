grant usage on schema public to anon, authenticated;

grant select on table
  public.artists,
  public.tracks,
  public.music_contributors,
  public.contributor_roles,
  public.track_credits,
  public.artist_collaborations,
  public.contributor_links
to anon, authenticated;

grant usage on schema storage to anon, authenticated;
grant select on table storage.objects to anon, authenticated;
