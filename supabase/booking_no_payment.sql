-- Barbearia De Andrade: agendamento sem pagamento online.
-- Funcionamento de segunda a sábado, 08:00 às 22:00.
-- Novos horários são oferecidos em intervalos de 50 minutos.
-- Cada reserva bloqueia exatamente a duração total dos serviços escolhidos.
-- Execute este arquivo inteiro no Supabase SQL Editor.

update public.services set allow_free_booking = true;

-- Aplica o horário informado a todos os barbeiros ativos.
delete from public.working_hours
where barber_id in (select id from public.barbers where active = true);

insert into public.working_hours(barber_id, weekday, opens_at, closes_at, active)
select b.id, d.weekday, time '08:00', time '22:00', true
from public.barbers b
cross join (values (1),(2),(3),(4),(5),(6)) as d(weekday)
where b.active = true;

-- A grade segue de 50 em 50 minutos, mas o bloqueio usa a duração real
-- dos serviços selecionados (ex.: Luzes = 180 minutos).
create or replace function public.available_slots(p_barber_id uuid,p_day date,p_duration_minutes integer)
returns table(slot text)
language sql stable security definer set search_path=public as $$
  with hours as (
    select * from public.working_hours
    where barber_id=p_barber_id and weekday=extract(dow from p_day)::int and active
  ), candidates as (
    select gs as starts_at,
      gs + make_interval(mins=>greatest(p_duration_minutes,1)) as blocked_until,
      h.*
    from hours h,
    lateral generate_series(
      (p_day + h.opens_at) at time zone 'America/Sao_Paulo',
      ((p_day + h.closes_at) at time zone 'America/Sao_Paulo') - make_interval(mins=>greatest(p_duration_minutes,1)),
      interval '50 minutes'
    ) gs
  )
  select to_char(c.starts_at at time zone 'America/Sao_Paulo','HH24:MI')
  from candidates c
  where (c.break_start is null or not (
      c.starts_at < ((p_day+c.break_end) at time zone 'America/Sao_Paulo')
      and c.blocked_until > ((p_day+c.break_start) at time zone 'America/Sao_Paulo')
    ))
    and not exists(
      select 1 from public.appointments a
      where a.barber_id=p_barber_id and a.status in ('pending','confirmed')
        and tstzrange(a.starts_at,a.ends_at,'[)') &&
            tstzrange(c.starts_at,c.blocked_until,'[)')
    )
    and not exists(
      select 1 from public.blocked_times b
      where b.barber_id=p_barber_id
        and tstzrange(b.starts_at,b.ends_at,'[)') &&
            tstzrange(c.starts_at,c.blocked_until,'[)')
    )
    and c.starts_at > now()
  order by 1;
$$;

-- Registra a reserva sem cobrar online. Pagamento presencial.
create or replace function public.create_booking(
  p_barber_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_service_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path=public
as $$
declare
  new_id uuid;
  total integer;
  duration integer;
begin
  if auth.uid() is null then raise exception 'Faça login para agendar.'; end if;
  if p_ends_at <= p_starts_at then raise exception 'Intervalo inválido.'; end if;

  select coalesce(sum(price_cents),0),coalesce(sum(duration_minutes),0)
    into total,duration
  from public.services
  where id=any(p_service_ids) and active;

  if duration is null or duration=0 then raise exception 'Selecione serviços ativos.'; end if;
  if extract(epoch from (p_ends_at-p_starts_at))/60 <> duration then
    raise exception 'Duração incompatível com os serviços.';
  end if;
  if not exists(select 1 from public.barbers where id=p_barber_id and active) then
    raise exception 'Profissional indisponível.';
  end if;
  if not exists(
    select 1 from public.available_slots(
      p_barber_id,
      (p_starts_at at time zone 'America/Sao_Paulo')::date,
      duration
    ) s
    where s.slot=to_char(p_starts_at at time zone 'America/Sao_Paulo','HH24:MI')
  ) then
    raise exception 'Este horário não está mais disponível.';
  end if;

  insert into public.appointments(client_id,barber_id,starts_at,ends_at,total_cents,duration_minutes)
  values(auth.uid(),p_barber_id,p_starts_at,p_ends_at,total,duration)
  returning id into new_id;

  insert into public.appointment_services(appointment_id,service_id,price_cents,duration_minutes)
  select new_id,id,price_cents,duration_minutes
  from public.services
  where id=any(p_service_ids) and active;

  return new_id;
exception when exclusion_violation then
  raise exception 'Este horário acabou de ser reservado. Escolha outro.';
end;
$$;
