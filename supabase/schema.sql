-- ============================================================================
-- Taskwell database
-- Run the whole file once in the Supabase SQL editor.
-- WARNING: it drops and recreates Taskwell's tables, so existing rows are deleted.
--
-- Money never touches this database. The escrow contract on Stellar holds it.
-- The tasks table is a mirror of the contract that the app can search and show:
-- the browser creates a draft, then every status change after funding is
-- written by the server (app/api/tasks/[id]/sync) after it reads the contract.
-- ============================================================================

-- ---------- clean slate ----------
drop table if exists public.escrows cascade;
drop table if exists public.tasks cascade;
drop table if exists public.profiles cascade;
drop trigger if exists on_auth_user_created on auth.users;

-- ============================================================================
-- Profiles: one per signed-in user, created automatically on first sign-in
-- ============================================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  -- The Stellar account this person posts from and gets paid into
  stellar_address text unique check (
    stellar_address is null or stellar_address ~ '^G[A-Z2-7]{55}$'
  ),
  skills text check (skills is null or char_length(skills) <= 300),
  onboarded boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, name)
  values (
    new.id,
    left(
      coalesce(
        nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(btrim(new.raw_user_meta_data ->> 'name'), ''),
        nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
        'New member'
      ),
      60
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- Tasks
-- ============================================================================
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 6 and 90),
  description text not null check (char_length(description) between 20 and 4000),
  category text not null check (category in ('design', 'translation', 'tutoring', 'writing', 'other')),
  price_usdc numeric(12, 2) not null check (price_usdc between 1 and 10000),
  -- Work is due by the end of this day (UTC). The contract holds the same time.
  deadline date not null,
  -- Days the poster has to review a delivery before the freelancer can claim
  review_days integer not null default 3 check (review_days between 1 and 14),
  contact text not null check (char_length(contact) between 2 and 120),
  -- draft: saved but not funded yet, so only the poster sees it
  status text not null default 'draft'
    check (status in ('draft', 'open', 'in_progress', 'delivered', 'completed', 'cancelled', 'refunded')),

  poster_id uuid not null references public.profiles (id) on delete cascade,
  poster_name text not null,
  assignee_id uuid references public.profiles (id) on delete set null,
  assignee_name text,

  -- Written by the server from the contract
  chain_id bigint unique,
  poster_address text,
  freelancer_address text,
  -- Transactions that moved this task, newest last: [{ "fn", "hash", "at" }]
  txs jsonb not null default '[]'::jsonb,

  -- Written by the freelancer: a link to the work and a short note
  delivery_note text check (delivery_note is null or char_length(delivery_note) <= 2000),

  created_at timestamptz not null default now(),
  funded_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  completed_at timestamptz,
  closed_at timestamptz,

  -- The person who posts a task can never be the one who does it
  constraint poster_is_not_assignee check (assignee_id is null or assignee_id <> poster_id)
);

create index tasks_board_idx on public.tasks (status, created_at desc);
create index tasks_poster_idx on public.tasks (poster_id);
create index tasks_assignee_idx on public.tasks (assignee_id);

-- Keep names on tasks in step when someone renames themselves
create or replace function public.sync_task_names()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.tasks set poster_name = new.name where poster_id = new.id;
    update public.tasks set assignee_name = new.name where assignee_id = new.id;
  end if;
  return new;
end;
$$;

create trigger profiles_sync_names
  after update of name on public.profiles
  for each row execute function public.sync_task_names();

-- ============================================================================
-- Access: the browser can read the board and edit only its own profile.
-- Drafts are visible only to the person who posted them.
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.tasks enable row level security;

revoke all on public.profiles, public.tasks from anon, authenticated;
grant select on public.profiles, public.tasks to anon, authenticated;
grant update (name, stellar_address, skills, onboarded) on public.profiles to authenticated;

create policy "anyone can read profiles" on public.profiles for select using (true);
create policy "people edit their own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "anyone can read listed tasks" on public.tasks for select
  using (status <> 'draft' or poster_id = auth.uid());

-- ---------- helpers ----------
create or replace function public.current_member()
returns public.profiles
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = '28000';
  end if;
  select * into me from public.profiles where id = auth.uid();
  if not found then
    raise exception 'Your profile is missing. Sign out and sign in again.' using errcode = 'P0002';
  end if;
  return me;
end;
$$;

create or replace function public.lock_task(p_task uuid)
returns public.tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.tasks;
begin
  select * into t from public.tasks where id = p_task for update;
  if not found then
    raise exception 'This task is not on the board.' using errcode = 'P0002';
  end if;
  return t;
end;
$$;

-- ---------- post a task (as a draft; funding it on Stellar lists it) ----------
create or replace function public.create_task(
  p_title text,
  p_description text,
  p_category text,
  p_price_usdc numeric,
  p_deadline date,
  p_review_days integer,
  p_contact text
)
returns public.tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.profiles := public.current_member();
  t public.tasks;
begin
  if p_deadline < (now() at time zone 'utc')::date then
    raise exception 'Pick a deadline from today onwards.' using errcode = '22023';
  end if;
  if p_price_usdc <> round(p_price_usdc, 2) then
    raise exception 'Use at most two decimal places for the price.' using errcode = '22023';
  end if;
  insert into public.tasks (title, description, category, price_usdc, deadline, review_days, contact, poster_id, poster_name)
  values (
    btrim(p_title), btrim(p_description), p_category, p_price_usdc, p_deadline, p_review_days,
    btrim(p_contact), me.id, me.name
  )
  returning * into t;
  return t;
end;
$$;

-- ---------- poster deletes a draft that was never funded ----------
create or replace function public.delete_draft(p_task uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.profiles := public.current_member();
  t public.tasks := public.lock_task(p_task);
begin
  if t.poster_id <> me.id then
    raise exception 'Only the person who posted this task can delete it.' using errcode = '42501';
  end if;
  if t.status <> 'draft' or t.chain_id is not null then
    raise exception 'This task is funded. Cancel it to get your money back instead.' using errcode = '55000';
  end if;
  delete from public.tasks where id = p_task;
end;
$$;

-- ---------- freelancer adds a link to the work (before or after marking it delivered) ----------
create or replace function public.set_delivery_note(p_task uuid, p_note text)
returns public.tasks
language plpgsql
security definer
set search_path = public
as $$
declare
  me public.profiles := public.current_member();
  t public.tasks := public.lock_task(p_task);
begin
  if t.assignee_id is distinct from me.id or t.status not in ('in_progress', 'delivered') then
    raise exception 'Only the person doing this task can add the delivered work.' using errcode = '42501';
  end if;
  update public.tasks
     set delivery_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_task
  returning * into t;
  return t;
end;
$$;

-- ---------- who may call what ----------
revoke execute on function
  public.handle_new_user(), public.sync_task_names(), public.current_member(), public.lock_task(uuid),
  public.create_task(text, text, text, numeric, date, integer, text), public.delete_draft(uuid),
  public.set_delivery_note(uuid, text)
  from public, anon, authenticated;

grant execute on function
  public.create_task(text, text, text, numeric, date, integer, text), public.delete_draft(uuid),
  public.set_delivery_note(uuid, text)
  to authenticated;

-- ============================================================================
-- Realtime: screens update when tasks or profiles change
-- ============================================================================
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'tasks') then
    alter publication supabase_realtime add table public.tasks;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'profiles') then
    alter publication supabase_realtime add table public.profiles;
  end if;
end;
$$;
