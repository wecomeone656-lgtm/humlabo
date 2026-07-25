-- =====================================================
-- Humlabo – planeringsverktyg för LSS-verksamheter
-- Kör detta i Supabase: SQL Editor -> New query -> klistra in -> Run
-- =====================================================

create table if not exists staff (
  code text primary key check (code ~ '^[0-9]{3}$'),
  name text not null,
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists activities (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  entity text not null check (entity in ('V','R1','R2','R3','R4','R5','R6','BIL')),
  date text not null,                -- startdatum, YYYY-MM-DD
  time_start text not null default '',
  time_end text not null default '',
  repeat text not null default 'once' check (repeat in ('once','weekly','biweekly')),
  days int[] not null default '{}',  -- 0 = måndag … 6 = söndag
  hur text not null default '',
  ansvarig text not null default '',
  transport text not null default 'ingen' check (transport in ('ingen','bil','annan')),
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists completions (
  activity_id uuid not null references activities(id) on delete cascade,
  date_key text not null,            -- YYYY-MM-DD för just den dagen
  code text not null,
  at text not null default '',
  note text,
  primary key (activity_id, date_key)
);

create table if not exists assignments (
  id uuid primary key default gen_random_uuid(),
  date_key text not null,
  code text not null,
  name text not null,
  clients text[] not null default '{}'
);
create index if not exists assignments_date_idx on assignments(date_key);

create table if not exists handovers (
  id uuid primary key default gen_random_uuid(),
  date_key text not null,
  code text not null,
  at text not null default '',
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists handovers_date_idx on handovers(date_key);

create table if not exists entities (
  code text primary key,
  label text not null,
  kind text not null check (kind in ('client','vehicle')),
  color text not null default '#5E6F69',
  active boolean not null default true,
  sort int not null default 0
);

-- Standarduppsättning (körs bara om raderna inte redan finns)
insert into entities (code, label, kind, color, active, sort) values
  ('R1','R1','client','#3E6E93',true,1),
  ('R2','R2','client','#4E8A5A',true,2),
  ('R3','R3','client','#7B5EA7',true,3),
  ('R4','R4','client','#B85C79',true,4),
  ('R5','R5','client','#2E8C8C',true,5),
  ('R6','R6','client','#C25B4E',true,6),
  ('BIL','Bilen','vehicle','#4A4E57',true,10)
on conflict (code) do nothing;

-- Nya kolumner/lättade regler (säkra att köra flera gånger)
alter table activities add column if not exists ibic text not null default '';
alter table staff add column if not exists phone text not null default '';
alter table activities drop constraint if exists activities_entity_check;
alter table activities drop constraint if exists activities_transport_check;

create table if not exists settings (
  key text primary key,
  value jsonb not null
);

-- ---------- Radnivåsäkerhet (RLS) ----------
-- PILOTLÄGE: öppna regler så att appen fungerar direkt med anon-nyckeln.
-- Läs säkerhetsavsnittet i GUIDE.md innan skarp drift med klientnära data.
alter table staff enable row level security;
alter table activities enable row level security;
alter table completions enable row level security;
alter table assignments enable row level security;
alter table handovers enable row level security;
alter table settings enable row level security;

do $$
declare t text;
begin
  foreach t in array array['staff','activities','completions','assignments','handovers','settings','entities'] loop
    execute format('drop policy if exists "pilot_all" on %I', t);
    execute format('create policy "pilot_all" on %I for all using (true) with check (true)', t);
  end loop;
end $$;

-- ---------- Realtid ----------
-- Gör att alla i personalen ser ändringar direkt utan att ladda om.
-- Säker att köra flera gånger: lägger bara till tabeller som inte redan är med.
do $$
declare t text;
begin
  foreach t in array array['staff','activities','completions','assignments','handovers','settings','entities'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;
