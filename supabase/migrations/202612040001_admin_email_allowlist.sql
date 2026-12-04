insert into public.ruskaya_admins (user_id)
values ('3bacf36b-d519-4ff7-bc67-6f0eb1931897')
on conflict (user_id) do nothing;
