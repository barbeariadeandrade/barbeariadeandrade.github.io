-- Permite que cada barbeiro veja somente os próprios agendamentos
-- e os dados mínimos dos clientes vinculados a esses atendimentos.
-- Execute este arquivo no Supabase SQL Editor.

create or replace function public.is_barber_for_appointment(p_appointment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.appointments a
    join public.barbers b on b.id = a.barber_id
    where a.id = p_appointment_id
      and b.user_id = auth.uid()
      and b.active = true
  );
$$;

create or replace function public.can_barber_read_client_profile(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.appointments a
    join public.barbers b on b.id = a.barber_id
    where a.client_id = p_client_id
      and b.user_id = auth.uid()
      and b.active = true
  );
$$;

revoke all on function public.is_barber_for_appointment(uuid) from public;
revoke all on function public.can_barber_read_client_profile(uuid) from public;
grant execute on function public.is_barber_for_appointment(uuid) to authenticated;
grant execute on function public.can_barber_read_client_profile(uuid) to authenticated;

drop policy if exists "appointments client or admin read" on public.appointments;
drop policy if exists "appointments client admin or assigned barber read" on public.appointments;
create policy "appointments client admin or assigned barber read"
on public.appointments
for select
to authenticated
using (
  client_id = auth.uid()
  or public.is_admin()
  or public.is_barber_for_appointment(id)
);

drop policy if exists "profiles own or admin read" on public.profiles;
drop policy if exists "profiles own admin or assigned barber read" on public.profiles;
create policy "profiles own admin or assigned barber read"
on public.profiles
for select
to authenticated
using (
  id = auth.uid()
  or public.is_admin()
  or public.can_barber_read_client_profile(id)
);

drop policy if exists "appointment services read" on public.appointment_services;
drop policy if exists "appointment services client admin or assigned barber read" on public.appointment_services;
create policy "appointment services client admin or assigned barber read"
on public.appointment_services
for select
to authenticated
using (
  exists (
    select 1
    from public.appointments a
    where a.id = appointment_services.appointment_id
      and (a.client_id = auth.uid() or public.is_admin())
  )
  or public.is_barber_for_appointment(appointment_id)
);
