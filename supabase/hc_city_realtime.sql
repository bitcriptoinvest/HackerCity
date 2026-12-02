-- Execute once in the Supabase SQL Editor. Restricted to the HackerCity Devnet channel.
begin;
alter table realtime.messages enable row level security;
drop policy if exists hc_city_read_v2 on realtime.messages;
drop policy if exists hc_city_write_v2 on realtime.messages;
create policy hc_city_read_v2 on realtime.messages
for select to authenticated
using (
  (select realtime.topic()) = 'hackercity-devnet-global-v2'
  and extension in ('broadcast','presence')
  and (select auth.jwt()->'app_metadata'->>'provider') = 'web3'
);
create policy hc_city_write_v2 on realtime.messages
for insert to authenticated
with check (
  (select realtime.topic()) = 'hackercity-devnet-global-v2'
  and extension in ('broadcast','presence')
  and (select auth.jwt()->'app_metadata'->>'provider') = 'web3'
);
commit;
