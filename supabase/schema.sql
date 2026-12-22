-- Diodebench: accounts and projects saved online.
-- Paste all of this into Supabase → SQL Editor → New query, then press Run. Running it again is safe.

-- One row per project. The whole project (board, parts, wires, code) is in "data".
-- One more row, with the id "_progress", holds the finished lessons and missions.
create table if not exists public.projects (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null check (char_length(id) between 1 and 64),
  name text not null default '' check (char_length(name) <= 200),
  data jsonb not null check (octet_length(data::text) <= 500000),
  updated_at timestamptz not null default now(),
  primary key (owner, id)
);

-- Row level security: every person reaches only their own projects.
alter table public.projects enable row level security;

drop policy if exists "Read own projects" on public.projects;
drop policy if exists "Add own projects" on public.projects;
drop policy if exists "Change own projects" on public.projects;
drop policy if exists "Delete own projects" on public.projects;
create policy "Read own projects" on public.projects for select to authenticated using ((select auth.uid()) = owner);
create policy "Add own projects" on public.projects for insert to authenticated with check ((select auth.uid()) = owner);
create policy "Change own projects" on public.projects for update to authenticated using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "Delete own projects" on public.projects for delete to authenticated using ((select auth.uid()) = owner);

revoke all on table public.projects from anon;
grant select, insert, update, delete on table public.projects to authenticated;

-- At most 300 projects online per person, so nobody can fill the free database.
create or replace function public.projects_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.projects where owner = new.owner) >= 300
     and not exists (select 1 from public.projects where owner = new.owner and id = new.id) then
    raise exception 'You can keep up to 300 projects online. Delete some you no longer need.';
  end if;
  return new;
end;
$$;
drop trigger if exists projects_limit on public.projects;
create trigger projects_limit before insert on public.projects for each row execute function public.projects_limit();
revoke all on function public.projects_limit() from public, anon, authenticated;

-- "Delete my account": deletes the logged-in person, and with them (on delete cascade) all their projects.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Not logged in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
