-- ============================================================================
-- Financi — Schema do Banco de Dados no Supabase (PostgreSQL + RLS)
-- ============================================================================
-- Como usar:
-- 1. Acesse seu projeto no Supabase (https://supabase.com/dashboard)
-- 2. Vá em "SQL Editor" no menu esquerdo e clique em "New query"
-- 3. Cole TODO este arquivo e clique em "Run"
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. Meses (ex: Janeiro/2027, Fevereiro/2027)
create table if not exists public.months (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  year integer not null check (year >= 2000 and year <= 2100),
  month integer not null check (month >= 1 and month <= 12),
  created_at timestamptz not null default now(),
  unique (user_id, year, month)
);

-- 2. Recebimentos (ex: Dia 5, Dia 20, Extras)
create table if not exists public.incomes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_id uuid not null references public.months(id) on delete cascade,
  title text not null,
  amount numeric(12, 2) not null default 0,
  day_of_month integer not null default 5 check (day_of_month >= 1 and day_of_month <= 31),
  date date,
  notes text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 3. Categorias de Gastos por Mês (com ordem personalizada sort_order)
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_id uuid not null references public.months(id) on delete cascade,
  name text not null,
  color text not null default '#3b82f6',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 4. Lançamentos de Gastos (múltiplos gastos com data dentro de cada categoria)
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  month_id uuid not null references public.months(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  description text not null default '',
  amount numeric(12, 2) not null default 0,
  date date not null,
  created_at timestamptz not null default now()
);

-- Índices para performance
create index if not exists idx_months_user_year on public.months (user_id, year, month);
create index if not exists idx_incomes_month on public.incomes (user_id, month_id, sort_order);
create index if not exists idx_categories_month on public.categories (user_id, month_id, sort_order);
create index if not exists idx_expenses_month on public.expenses (user_id, month_id, date);
create index if not exists idx_expenses_category on public.expenses (user_id, category_id, date);

-- Ativar Row Level Security (RLS) — cada usuário só vê e altera os próprios dados
alter table public.months enable row level security;
alter table public.incomes enable row level security;
alter table public.categories enable row level security;
alter table public.expenses enable row level security;

-- Políticas de acesso (seguro para idempotência)
drop policy if exists "months_own_data" on public.months;
create policy "months_own_data" on public.months
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "incomes_own_data" on public.incomes;
create policy "incomes_own_data" on public.incomes
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "categories_own_data" on public.categories;
create policy "categories_own_data" on public.categories
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "expenses_own_data" on public.expenses;
create policy "expenses_own_data" on public.expenses
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
