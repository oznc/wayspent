-- Newer Supabase projects don't give the API roles access to new tables
-- automatically. Signed-in users get access here; row-level security still
-- limits them to trips they are a member of. Anonymous visitors get nothing.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.trips, public.trip_members, public.currencies, public.locations,
  public.trip_stops, public.spending_types, public.spendings
  to authenticated;
grant execute on function public.is_trip_member(uuid) to authenticated;
grant execute on function public.join_trip(text, text) to authenticated;
