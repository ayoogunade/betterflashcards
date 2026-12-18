-- Shared folders. The owner publishes a snapshot of one folder (its decks and cards, no study data)
-- under a random code; anyone with the link reads it through bf_get_share, without an account.
-- Nobody can list shares: there is no select policy for other users, only the code lookup.

create table if not exists public.bf_shares (
  code       text        primary key check (length(code) >= 20),
  owner      uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id  text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.bf_shares enable row level security;

drop policy if exists "bf_shares own rows" on public.bf_shares;
create policy "bf_shares own rows" on public.bf_shares
  for all to authenticated
  using (owner = (select auth.uid()))
  with check (owner = (select auth.uid()));

create or replace function public.bf_shares_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists bf_shares_touch on public.bf_shares;
create trigger bf_shares_touch before insert or update on public.bf_shares
  for each row execute function public.bf_shares_touch();

-- One share by its code. `since` skips the snapshot when the caller already has this version,
-- so the frequent update checks cost a few bytes.
create or replace function public.bf_get_share(share_code text, since timestamptz default null)
returns table (data jsonb, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select case when since is null or s.updated_at > since then s.data end, s.updated_at
  from public.bf_shares s
  where s.code = share_code
$$;

revoke all on function public.bf_get_share(text, timestamptz) from public;
grant execute on function public.bf_get_share(text, timestamptz) to anon, authenticated;
