-- Barbearia De Andrade — execute no SQL Editor do Supabase.
create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  role text not null default 'client' check (role in ('client','admin')),
  created_at timestamptz not null default now()
);
create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  price_cents integer not null default 0 check(price_cents >= 0),
  duration_minutes integer not null check(duration_minutes > 0),
  image_url text,
  active boolean not null default true,
  allow_free_booking boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists services_unique_name on public.services(name);
create table if not exists public.barbers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id),
  display_name text not null,
  active boolean not null default true
);
create table if not exists public.working_hours (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete cascade,
  weekday integer not null check(weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null,
  break_start time,
  break_end time,
  active boolean not null default true,
  check(closes_at > opens_at)
);
create table if not exists public.blocked_times (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  check(ends_at > starts_at)
);
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id),
  barber_id uuid not null references public.barbers(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  total_cents integer not null check(total_cents >= 0),
  duration_minutes integer not null check(duration_minutes > 0),
  status text not null default 'confirmed' check(status in ('pending','confirmed','completed','cancelled','no_show')),
  google_event_id text,
  created_at timestamptz not null default now(),
  check(ends_at > starts_at)
);
alter table public.appointments drop constraint if exists appointments_no_overlap;
alter table public.appointments add constraint appointments_no_overlap
  exclude using gist (barber_id with =, tstzrange(starts_at,ends_at,'[)') with &&)
  where (status in ('pending','confirmed'));
create table if not exists public.appointment_services (
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  service_id uuid not null references public.services(id),
  price_cents integer not null,
  duration_minutes integer not null,
  primary key(appointment_id,service_id)
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.profiles(id,full_name,phone)
  values(new.id,new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'phone')
  on conflict(id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin');
$$;

create or replace function public.available_slots(p_barber_id uuid,p_day date,p_duration_minutes integer)
returns table(slot text)
language sql stable security definer set search_path=public as $$
  with hours as (
    select * from public.working_hours
    where barber_id=p_barber_id and weekday=extract(dow from p_day)::int and active
  ), candidates as (
    select gs as starts_at, gs + make_interval(mins=>p_duration_minutes) as ends_at, h.*
    from hours h,
    lateral generate_series(
      (p_day + h.opens_at) at time zone 'America/Sao_Paulo',
      ((p_day + h.closes_at) at time zone 'America/Sao_Paulo') - make_interval(mins=>p_duration_minutes),
      interval '30 minutes'
    ) gs
  )
  select to_char(c.starts_at at time zone 'America/Sao_Paulo','HH24:MI')
  from candidates c
  where (c.break_start is null or not (c.starts_at < ((p_day+c.break_end) at time zone 'America/Sao_Paulo') and c.ends_at > ((p_day+c.break_start) at time zone 'America/Sao_Paulo')))
    and not exists(select 1 from public.appointments a where a.barber_id=p_barber_id and a.status in ('pending','confirmed') and tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(c.starts_at,c.ends_at,'[)'))
    and not exists(select 1 from public.blocked_times b where b.barber_id=p_barber_id and tstzrange(b.starts_at,b.ends_at,'[)') && tstzrange(c.starts_at,c.ends_at,'[)'))
    and c.starts_at > now()
  order by 1;
$$;

create or replace function public.create_booking(p_barber_id uuid,p_starts_at timestamptz,p_ends_at timestamptz,p_service_ids uuid[])
returns uuid language plpgsql security definer set search_path=public as $$
declare new_id uuid; total integer; duration integer; free_ok boolean;
begin
  if auth.uid() is null then raise exception 'Faça login para agendar.'; end if;
  if p_ends_at <= p_starts_at then raise exception 'Intervalo inválido.'; end if;
  select coalesce(sum(price_cents),0),coalesce(sum(duration_minutes),0),bool_and(price_cents>0 or allow_free_booking)
    into total,duration,free_ok
  from public.services where id=any(p_service_ids) and active;
  if duration is null or duration=0 then raise exception 'Selecione serviços ativos.'; end if;
  if not coalesce(free_ok,false) then raise exception 'Há serviço sem preço autorizado para agendamento.'; end if;
  if extract(epoch from (p_ends_at-p_starts_at))/60 <> duration then raise exception 'Duração incompatível com os serviços.'; end if;
  if not exists(select 1 from public.barbers where id=p_barber_id and active) then raise exception 'Profissional indisponível.'; end if;
  if not exists(select 1 from public.available_slots(p_barber_id,(p_starts_at at time zone 'America/Sao_Paulo')::date,duration) s where s.slot=to_char(p_starts_at at time zone 'America/Sao_Paulo','HH24:MI')) then
    raise exception 'Este horário não está mais disponível.';
  end if;
  insert into public.appointments(client_id,barber_id,starts_at,ends_at,total_cents,duration_minutes)
  values(auth.uid(),p_barber_id,p_starts_at,p_ends_at,total,duration) returning id into new_id;
  insert into public.appointment_services(appointment_id,service_id,price_cents,duration_minutes)
  select new_id,id,price_cents,duration_minutes from public.services where id=any(p_service_ids) and active;
  return new_id;
exception when exclusion_violation then
  raise exception 'Este horário acabou de ser reservado. Escolha outro.';
end; $$;

create or replace function public.cancel_booking(p_appointment_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare owner_id uuid;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  select client_id into owner_id from public.appointments where id=p_appointment_id;
  if owner_id is null then raise exception 'Agendamento não encontrado.'; end if;
  if owner_id <> auth.uid() and not public.is_admin() then raise exception 'Sem permissão.'; end if;
  update public.appointments set status='cancelled'
  where id=p_appointment_id and status in ('pending','confirmed');
end; $$;

alter table public.profiles enable row level security;
alter table public.services enable row level security;
alter table public.barbers enable row level security;
alter table public.working_hours enable row level security;
alter table public.blocked_times enable row level security;
alter table public.appointments enable row level security;
alter table public.appointment_services enable row level security;

drop policy if exists "profiles own or admin read" on public.profiles;
create policy "profiles own or admin read" on public.profiles for select using(id=auth.uid() or public.is_admin());
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update using(id=auth.uid()) with check(id=auth.uid() and role='client');
drop policy if exists "services public read" on public.services;
create policy "services public read" on public.services for select using(active or public.is_admin());
drop policy if exists "services admin manage" on public.services;
create policy "services admin manage" on public.services for all using(public.is_admin()) with check(public.is_admin());
drop policy if exists "barbers public read" on public.barbers;
create policy "barbers public read" on public.barbers for select using(active or public.is_admin());
drop policy if exists "barbers admin manage" on public.barbers;
create policy "barbers admin manage" on public.barbers for all using(public.is_admin()) with check(public.is_admin());
drop policy if exists "hours public read" on public.working_hours;
create policy "hours public read" on public.working_hours for select using(active or public.is_admin());
drop policy if exists "hours admin manage" on public.working_hours;
create policy "hours admin manage" on public.working_hours for all using(public.is_admin()) with check(public.is_admin());
drop policy if exists "blocks admin manage" on public.blocked_times;
create policy "blocks admin manage" on public.blocked_times for all using(public.is_admin()) with check(public.is_admin());
drop policy if exists "appointments client or admin read" on public.appointments;
create policy "appointments client or admin read" on public.appointments for select using(client_id=auth.uid() or public.is_admin());
drop policy if exists "appointments client insert" on public.appointments;
create policy "appointments client insert" on public.appointments for insert with check(client_id=auth.uid());
drop policy if exists "appointments admin update" on public.appointments;
create policy "appointments admin update" on public.appointments for update using(public.is_admin()) with check(public.is_admin());
drop policy if exists "appointment services read" on public.appointment_services;
create policy "appointment services read" on public.appointment_services for select using(
  exists(select 1 from public.appointments a where a.id=appointment_id and (a.client_id=auth.uid() or public.is_admin()))
);
drop policy if exists "appointment services admin manage" on public.appointment_services;
create policy "appointment services admin manage" on public.appointment_services for all using(public.is_admin()) with check(public.is_admin());

insert into public.services(name,price_cents,duration_minutes,sort_order) values
('Pezinho',1500,10,1),('Corte & Sobrancelha',5500,50,2),('Corte & Barba',7000,60,3),
('Luzes',0,180,4),('Platinado',0,180,5),('Corte Express Plano',2500,25,6),
('Barba Express Plano',2500,25,7),('Corte & Barba Express Plano',5000,50,8),
('Corte',4000,40,9),('Barba',3500,30,10),('Sobrancelha',1500,10,11)
on conflict(name) do nothing;

-- Após criar sua conta no site, promova-a manualmente pelo SQL Editor:
-- update public.profiles set role='admin' where id=(select id from auth.users where email='SEU_EMAIL');
-- Cadastre ao menos um barbeiro, dias e horários em barbers e working_hours.
