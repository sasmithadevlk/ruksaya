create table public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null,
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint blog_posts_author_name_length check (char_length(trim(author_name)) between 1 and 80),
  constraint blog_posts_title_length check (char_length(trim(title)) between 1 and 120),
  constraint blog_posts_body_length check (char_length(trim(body)) between 1 and 20000)
);

create index blog_posts_created_idx on public.blog_posts (created_at desc);
create index blog_posts_author_created_idx on public.blog_posts (author_id, created_at desc);

alter table public.blog_posts enable row level security;
revoke all on table public.blog_posts from public, anon, authenticated;
grant select (id, author_id, author_name, title, body, created_at, updated_at)
  on table public.blog_posts to anon, authenticated;
grant insert (title, body) on table public.blog_posts to authenticated;
grant update (title, body) on table public.blog_posts to authenticated;
grant delete on table public.blog_posts to authenticated;

create policy "Blog posts are public"
  on public.blog_posts for select to anon, authenticated
  using (true);

create policy "Signed-in users publish their own blog posts"
  on public.blog_posts for insert to authenticated
  with check (author_id = auth.uid());

create policy "Authors update their own blog posts"
  on public.blog_posts for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

create policy "Authors delete their own blog posts"
  on public.blog_posts for delete to authenticated
  using (author_id = auth.uid());

create or replace function public.set_blog_post_author()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_artist_name text;
  v_user_name text;
begin
  if auth.uid() is null then
    raise exception 'Sign in before publishing a blog post.';
  end if;

  new.title := trim(new.title);
  new.body := trim(new.body);

  if tg_op = 'INSERT' then
    new.author_id := auth.uid();

    select artists.display_name
    into v_artist_name
    from public.artists
    where artists.owner_id = auth.uid();

    select coalesce(
      nullif(trim(users.raw_user_meta_data ->> 'display_name'), ''),
      nullif(trim(users.raw_user_meta_data ->> 'full_name'), ''),
      nullif(split_part(coalesce(users.email, ''), '@', 1), '')
    )
    into v_user_name
    from auth.users as users
    where users.id = auth.uid();

    new.author_name := left(coalesce(
      nullif(trim(v_artist_name), ''),
      nullif(trim(v_user_name), ''),
      'RUSKAYA member'
    ), 80);
    new.created_at := now();
    new.updated_at := new.created_at;
  else
    if new.author_id is distinct from old.author_id then
      raise exception 'Blog post authors cannot be changed.';
    end if;

    new.author_id := old.author_id;
    new.author_name := old.author_name;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;

  return new;
end;
$$;

revoke all on function public.set_blog_post_author() from public, anon, authenticated;
create trigger set_blog_post_author
  before insert or update on public.blog_posts
  for each row execute function public.set_blog_post_author();
