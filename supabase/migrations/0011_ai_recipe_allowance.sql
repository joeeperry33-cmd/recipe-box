-- Free accounts can read up to 50 recipes with AI in total (photos, links, files, pasted text).
-- This is on top of the daily cap in 0003/0009. Typing a recipe in by hand is never limited.

-- How many AI-read recipes each person has used, ever. Only the server writes it.
create table public.ai_recipe_totals (
  user_id uuid primary key references auth.users on delete cascade,
  used int not null default 0
);
alter table public.ai_recipe_totals enable row level security;
-- No policies: people see their own count through my_ai_recipes().

-- Per-person allowances that replace the free one, for a paid plan later or a manual bump.
-- recipe_limit null means no limit. Only the database owner can change this table.
create table private.ai_recipe_plans (
  user_id uuid primary key references auth.users on delete cascade,
  recipe_limit int check (recipe_limit is null or recipe_limit > 0),
  plan text not null default 'paid',
  note text,
  updated_at timestamptz not null default now()
);
revoke all on private.ai_recipe_plans from public, anon, authenticated;

-- The free allowance, in one place.
create function private.free_ai_recipes() returns int language sql immutable as $$ select 50 $$;

-- A person's limit: their plan's, or the free one. Null means no limit.
create function private.ai_recipe_limit(uid uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when p.user_id is null then private.free_ai_recipes() else p.recipe_limit end
  from (select uid as id) u left join private.ai_recipe_plans p on p.user_id = u.id
$$;

-- How many more recipes a person may read with AI. Null means no limit.
create function private.ai_recipes_left(uid uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when lim is null then null else greatest(lim - coalesce((select t.used from public.ai_recipe_totals t where t.user_id = uid), 0), 0) end
  from (select private.ai_recipe_limit(uid) as lim) x
$$;

-- Counts recipes the reader returned. Returns the new total.
create function private.add_ai_recipes(uid uuid, n int) returns int
language plpgsql security definer set search_path = '' as $$
declare total int;
begin
  insert into public.ai_recipe_totals (user_id, used) values (uid, greatest(n, 0))
  on conflict (user_id) do update set used = public.ai_recipe_totals.used + greatest(n, 0)
  returning used into total;
  return total;
end $$;

revoke execute on function private.ai_recipe_limit(uuid), private.ai_recipes_left(uuid), private.add_ai_recipes(uuid, int) from public, anon, authenticated;

-- Server-only wrappers for the read-recipe function (service role).
create function public.ai_recipes_left(uid uuid) returns int
language sql security definer set search_path = '' as $$ select private.ai_recipes_left(uid) $$;
create function public.add_ai_recipes(uid uuid, n int) returns int
language sql security definer set search_path = '' as $$ select private.add_ai_recipes(uid, n) $$;
revoke execute on function public.ai_recipes_left(uuid), public.add_ai_recipes(uuid, int) from public, anon, authenticated;
grant execute on function public.ai_recipes_left(uuid), public.add_ai_recipes(uuid, int) to service_role;

-- For the app: your own count and limit (recipe_limit null = no limit).
create function public.my_ai_recipes() returns table (used int, recipe_limit int)
language sql stable security definer set search_path = '' as $$
  select coalesce((select t.used from public.ai_recipe_totals t where t.user_id = auth.uid()), 0),
         private.ai_recipe_limit(auth.uid())
  where auth.uid() is not null
$$;
revoke execute on function public.my_ai_recipes() from public, anon;
grant execute on function public.my_ai_recipes() to authenticated;

-- JP, the app owner, has no limit (the daily cap of 1000 still guards against runaways).
insert into private.ai_recipe_plans (user_id, recipe_limit, plan, note)
values ('1e9639f6-514d-41bb-a8e5-beea569cfdbd', null, 'owner', 'JP, the app owner');
