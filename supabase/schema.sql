-- ============================================================================
-- Financi — Schema do Banco de Dados no Supabase (PostgreSQL + RLS)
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

-- Índices para performance (cobrindo FK e filtros RLS por user_id)
create index if not exists idx_months_user_year on public.months (user_id, year, month);
create index if not exists idx_incomes_month on public.incomes (user_id, month_id, sort_order);
create index if not exists idx_incomes_month_fk on public.incomes (month_id);
create index if not exists idx_categories_month on public.categories (user_id, month_id, sort_order);
create index if not exists idx_categories_month_fk on public.categories (month_id);
create index if not exists idx_expenses_month on public.expenses (user_id, month_id, date);
create index if not exists idx_expenses_month_fk on public.expenses (month_id);
create index if not exists idx_expenses_category on public.expenses (user_id, category_id, date);
create index if not exists idx_expenses_category_fk on public.expenses (category_id);

-- Permissões explícitas na Data API: apenas usuários autenticados
revoke all on public.months from anon;
revoke all on public.incomes from anon;
revoke all on public.categories from anon;
revoke all on public.expenses from anon;

grant select, insert, update, delete on public.months to authenticated;
grant select, insert, update, delete on public.incomes to authenticated;
grant select, insert, update, delete on public.categories to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;

-- Ativar Row Level Security (RLS) em todas as tabelas expostas
alter table public.months enable row level security;
alter table public.incomes enable row level security;
alter table public.categories enable row level security;
alter table public.expenses enable row level security;

-- Políticas de acesso (somente o próprio usuário autenticado lê/altera seus dados)
drop policy if exists "months_own_data" on public.months;
create policy "months_own_data" on public.months
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "incomes_own_data" on public.incomes;
create policy "incomes_own_data" on public.incomes
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "categories_own_data" on public.categories;
create policy "categories_own_data" on public.categories
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "expenses_own_data" on public.expenses;
create policy "expenses_own_data" on public.expenses
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
