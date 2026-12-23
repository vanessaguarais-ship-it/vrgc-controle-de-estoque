create extension if not exists pgcrypto;

create table if not exists public.app_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  sku text unique,
  category text,
  unit text not null default 'un' check (length(trim(unit)) > 0),
  location text,
  quantity numeric(14,3) not null default 0 check (quantity >= 0),
  min_stock numeric(14,3) not null default 0 check (min_stock >= 0),
  unit_cost numeric(14,2) not null default 0 check (unit_cost >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  material_id uuid references public.materials(id) on delete set null,
  movement_type text not null check (movement_type in ('entrada', 'saida')),
  quantity numeric(14,3) not null check (quantity > 0),
  note text,
  actor_id uuid not null references auth.users(id),
  actor_email text,
  created_at timestamptz not null default now()
);

create index if not exists stock_movements_material_created_idx
  on public.stock_movements(material_id, created_at desc);

create or replace function public.is_spim_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_members m
    where m.user_id = (select auth.uid()) and m.active
  );
$$;

alter table public.app_members enable row level security;
alter table public.materials enable row level security;
alter table public.stock_movements enable row level security;

drop policy if exists "Members can read their own membership" on public.app_members;
create policy "Members can read their own membership"
  on public.app_members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Active members can manage materials" on public.materials;
create policy "Active members can manage materials"
  on public.materials for all to authenticated
  using ((select public.is_spim_member()))
  with check ((select public.is_spim_member()));

drop policy if exists "Active members can read movements" on public.stock_movements;
create policy "Active members can read movements"
  on public.stock_movements for select to authenticated
  using ((select public.is_spim_member()));

drop policy if exists "Active members can record their own movements" on public.stock_movements;
create policy "Active members can record their own movements"
  on public.stock_movements for insert to authenticated
  with check ((select public.is_spim_member()) and actor_id = (select auth.uid()));

grant select on public.app_members to authenticated;
grant select, insert, update, delete on public.materials to authenticated;
grant select, insert on public.stock_movements to authenticated;
grant execute on function public.is_spim_member() to authenticated;

create or replace function public.record_stock_movement(
  p_material_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_note text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_current numeric(14,3);
  v_actor uuid := (select auth.uid());
  v_actor_email text := (select auth.jwt() ->> 'email');
  v_movement_id uuid;
begin
  if not (select public.is_spim_member()) then
    raise exception 'Usuário sem acesso ao estoque';
  end if;
  if p_movement_type not in ('entrada', 'saida') then
    raise exception 'Tipo de movimentação inválido';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'A quantidade deve ser maior que zero';
  end if;

  select m.quantity into v_current
  from public.materials m
  where m.id = p_material_id
  for update;
  if not found then
    raise exception 'Material não encontrado';
  end if;
  if p_movement_type = 'saida' and v_current < p_quantity then
    raise exception 'Saldo insuficiente para essa saída';
  end if;

  update public.materials
  set quantity = case when p_movement_type = 'entrada'
      then quantity + p_quantity else quantity - p_quantity end,
      updated_at = now()
  where id = p_material_id;

  insert into public.stock_movements
    (material_id, movement_type, quantity, note, actor_id, actor_email)
  values
    (p_material_id, p_movement_type, p_quantity, nullif(trim(p_note), ''),
     v_actor, v_actor_email)
  returning id into v_movement_id;
  return v_movement_id;
end;
$$;

grant execute on function public.record_stock_movement(uuid, text, numeric, text) to authenticated;
