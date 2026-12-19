-- AI search: a per-user daily counter, so the free AI quota is shared fairly.
create table if not exists public.ai_search_usage (
  user_id uuid not null references auth.users on delete cascade,
  day date not null default current_date,
  count int not null default 0,
  primary key (user_id, day)
);
alter table public.ai_search_usage enable row level security;
drop policy if exists "own ai usage" on public.ai_search_usage;
create policy "own ai usage" on public.ai_search_usage for select to authenticated using (user_id = auth.uid());
grant select on public.ai_search_usage to authenticated;

-- Counts one AI search for the signed-in user. Returns the searches left today, or -1 when the limit is reached.
create or replace function public.ai_search_use(p_limit int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  insert into ai_search_usage (user_id, day, count) values (auth.uid(), current_date, 1)
  on conflict (user_id, day) do update set count = ai_search_usage.count + 1
    where ai_search_usage.count < p_limit
  returning count into n;
  if n is null then return -1; end if;
  return p_limit - n;
end $$;
revoke all on function public.ai_search_use(int) from public, anon;
grant execute on function public.ai_search_use(int) to authenticated;

