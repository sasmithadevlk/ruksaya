create table public.blog_post_likes (
  post_id uuid not null references public.blog_posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

alter table public.blog_post_likes enable row level security;
revoke all on table public.blog_post_likes from public, anon, authenticated;
grant select (post_id, user_id, created_at), insert (post_id), delete on table public.blog_post_likes to authenticated;

create index blog_post_likes_user_idx on public.blog_post_likes (user_id, post_id);
create index artist_follows_artist_idx on public.artist_follows (artist_id);

create policy "Readers see their own blog post likes"
  on public.blog_post_likes for select to authenticated
  using (user_id = auth.uid());

create policy "Listeners like public blog posts"
  on public.blog_post_likes for insert to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.blog_posts
      where blog_posts.id = blog_post_likes.post_id
    )
  );

create policy "Listeners remove their own blog post likes"
  on public.blog_post_likes for delete to authenticated
  using (user_id = auth.uid());

create or replace function public.get_blog_post_stats(p_post_ids uuid[])
returns table (
  post_id uuid,
  like_count bigint,
  author_follower_count bigint
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    posts.id,
    (
      select count(*)
      from public.blog_post_likes as likes
      where likes.post_id = posts.id
    ) as like_count,
    coalesce((
      select count(*)
      from public.artists as authors
      join public.artist_follows as follows on follows.artist_id = authors.id
      where authors.owner_id = posts.author_id
    ), 0) as author_follower_count
  from public.blog_posts as posts
  where posts.id = any(coalesce(p_post_ids, '{}'::uuid[]));
$$;

revoke all on function public.get_blog_post_stats(uuid[]) from public, anon, authenticated;
grant execute on function public.get_blog_post_stats(uuid[]) to anon, authenticated;
