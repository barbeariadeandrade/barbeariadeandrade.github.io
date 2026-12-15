-- Execute este arquivo no Supabase SQL Editor para permitir agendamentos sem pagamento online.
-- Valores dos serviços são apenas informativos; o pagamento é feito presencialmente.
update public.services set allow_free_booking = true;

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
