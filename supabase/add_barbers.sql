-- Cadastro dos barbeiros Renan de Andrade e Talisson de Andrade
-- Execute este arquivo no Supabase > SQL Editor > Run.

insert into public.barbers (display_name, active)
select names.display_name, true
from (values ('Renan de Andrade'), ('Talisson de Andrade')) as names(display_name)
where not exists (
  select 1 from public.barbers b
  where lower(trim(b.display_name)) = lower(names.display_name)
);

-- Configura segunda a sábado, das 08:00 às 22:00, para os dois profissionais.
delete from public.working_hours wh
using public.barbers b
where wh.barber_id = b.id
  and lower(trim(b.display_name)) in ('renan de andrade', 'talisson de andrade');

insert into public.working_hours
  (barber_id, weekday, opens_at, closes_at, active)
select b.id, day_num, time '08:00', time '22:00', true
from public.barbers b
cross join generate_series(1, 6) as day_num
where lower(trim(b.display_name)) in ('renan de andrade', 'talisson de andrade')
  and b.active = true;
