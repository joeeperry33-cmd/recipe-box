-- Friends who can see a recipe can also see its original card photos (the scans the AI read).
-- Same rule as the recipe itself: the owner, people it was shared with, and friends when the owner shares their whole box.
-- Shared links (get_shared_recipe) still don't include card photos.
create index if not exists recipes_photo_paths_idx on public.recipes using gin (photo_paths);

create or replace function private.can_see_card_photo(obj text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.recipes r
    where r.photo_paths @> array[obj] and private.can_see_recipe(r.id, r.owner_id));
$$;
grant execute on function private.can_see_card_photo(text) to authenticated;

create policy "photos read shared recipes" on storage.objects for select to authenticated
  using (bucket_id = 'recipe-photos' and private.can_see_card_photo(name));
