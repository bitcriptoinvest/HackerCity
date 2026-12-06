-- Run once in the project's Supabase SQL editor. No public client reads or writes.
create table if not exists public.cybercity_whitelist (
  campaign text not null,
  wallet text not null check (wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'),
  discord_declared boolean not null default false,
  telegram_declared boolean not null default false,
  x_declared boolean not null default false,
  registered_at timestamptz not null default now(),
  primary key (campaign, wallet)
);
alter table public.cybercity_whitelist enable row level security;
revoke all on table public.cybercity_whitelist from anon, authenticated;
grant select, insert on table public.cybercity_whitelist to service_role;

-- Existing installs: remove old mandatory self-declarations.
alter table public.cybercity_whitelist drop constraint if exists cybercity_whitelist_discord_declared_check, drop constraint if exists cybercity_whitelist_telegram_declared_check, drop constraint if exists cybercity_whitelist_x_declared_check;
create table if not exists public.cybercity_whitelist_telegram_checks (
 code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'), campaign text not null, wallet text not null, expires_at timestamptz not null, verified_at timestamptz,
 foreign key (campaign,wallet) references public.cybercity_whitelist(campaign,wallet) on delete cascade
);
alter table public.cybercity_whitelist_telegram_checks enable row level security;
revoke all on public.cybercity_whitelist_telegram_checks from anon, authenticated;
grant select, insert, update, delete on public.cybercity_whitelist_telegram_checks to service_role;
-- Configure daily deletion of expired checks. No Telegram user ID is stored.
