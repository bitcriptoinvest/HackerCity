-- Allow Telegram checks before completed whitelist registration. No existing records are removed.
alter table public.cybercity_whitelist_telegram_checks drop constraint if exists cybercity_whitelist_telegram_checks_campaign_wallet_fkey;
