-- Run once in the project's Supabase SQL editor. No public client reads or writes.
create table if not exists public.cybercity_whitelist (
  campaign text not null,
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  discord_declared boolean not null check (discord_declared),
  telegram_declared boolean not null check (telegram_declared),
  x_declared boolean not null check (x_declared),
  registered_at timestamptz not null default now(),
  primary key (campaign, wallet)
);
alter table public.cybercity_whitelist enable row level security;
revoke all on table public.cybercity_whitelist from anon, authenticated;
grant select, insert on table public.cybercity_whitelist to service_role;
