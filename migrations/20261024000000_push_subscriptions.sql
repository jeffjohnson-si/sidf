-- Create push subscriptions table
create table if not exists public.push_subscriptions (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id) on delete cascade not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique(user_id, endpoint)
);

alter table public.push_subscriptions enable row level security;

create policy "Users can insert their own subscriptions"
  on public.push_subscriptions for insert
  with check (auth.uid() = user_id);

create policy "Users can view their own subscriptions"
  on public.push_subscriptions for select
  using (auth.uid() = user_id);

create policy "Users can delete their own subscriptions"
  on public.push_subscriptions for delete
  using (auth.uid() = user_id);

create policy "Service role can read all subscriptions"
  on public.push_subscriptions for select
  using (auth.jwt() ->> 'role' = 'service_role');

-- Idempotency table to prevent duplicate notifications
create table if not exists public.push_notification_log (
  id uuid default gen_random_uuid() primary key,
  post_id uuid references public.posts(id) on delete cascade not null,
  sent_at timestamp with time zone default timezone('utc'::text, now()) not null,
  unique(post_id)
);

alter table public.push_notification_log enable row level security;

create policy "Service role only"
  on public.push_notification_log for all
  using (auth.jwt() ->> 'role' = 'service_role');
