create table if not exists public.cybercity_creator_submissions (
 id uuid primary key default gen_random_uuid(), wallet text not null unique check(wallet ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$'), channel_id text not null unique check(channel_id ~ '^UC[A-Za-z0-9_-]{22}$'), video_id text not null unique check(video_id ~ '^[A-Za-z0-9_-]{11}$'), subscriber_count bigint not null check(subscriber_count > 3000), duration_seconds integer not null check(duration_seconds >= 300), transcript text check(char_length(transcript) <= 18000), ai_consent boolean not null default false, ai_review jsonb, status text not null default 'pending' check(status in ('pending','approved','rejected')), reward_cc integer not null default 25000 check(reward_cc=25000), reviewer_wallet text, review_note text check(char_length(review_note)<=2000), reviewed_at timestamptz, created_at timestamptz not null default now()
);
alter table public.cybercity_creator_submissions enable row level security;
revoke all on public.cybercity_creator_submissions from anon, authenticated;
grant select,insert,update,delete on public.cybercity_creator_submissions to service_role;
