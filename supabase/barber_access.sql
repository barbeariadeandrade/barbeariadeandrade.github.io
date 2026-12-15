-- Vincula os usuários de autenticação aos barbeiros e restringe a agenda por profissional.
-- IMPORTANTE: crie primeiro os dois usuários em Supabase > Authentication > Users.
-- Depois execute este arquivo no SQL Editor.

begin;

do $$
declare
  renan_id uuid;
  talisson_id uuid;
begin
  select id into renan_id from auth.users where lower(email) = lower('renanbarbearia7@gmail.com');
  select id into talisson_id from auth.users where lower(email) = lower('talissonbarbearia796@gmail.com');

  if renan_id is null then
    raise exception 'Crie primeiro o usuário Renan (renanbarbearia7@gmail.com) em Authentication > Users.';
  end if;
  if talisson_id is null then
    raise exception 'Crie primeiro o usuário Talisson (talissonbarbearia796@gmail.com) em Authentication > Users.';
  end if;
  if renan_id = talisson_id then
    raise exception 'Os e-mails dos barbeiros precisam pertencer a usuários diferentes.';
  end if;

  update public.barbers
  set user_id = renan_id
  where lower(display_name) = lower('Renan de Andrade');

  if not found then
    raise exception 'Barbeiro Renan de Andrade não encontrado na tabela public.barbers.';
  end if;

  update public.barbers
  set user_id = talisson_id
  where lower(display_name) = lower('Talisson de Andrade');

  if not found then
    raise exception 'Barbeiro Talisson de Andrade não encontrado na tabela public.barbers.';
  end if;
end $$;

create unique index if not exists barbers_user_id_unique
  on public.barbers(user_id)
  where user_id is not null;

create or replace function public.is_assigned_barber(p_barber_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.barbers b
    where b.id = p_barber_id
      and b.user_id = auth.uid()
  );
$$;

drop policy if exists "appointments client or admin read" on public.appointments;
drop policy if exists "appointments client admin or assigned barber read" on public.appointments;
create policy "appointments client admin or assigned barber read"
on public.appointments
for select
using (
  client_id = auth.uid()
  or public.is_admin()
  or public.is_assigned_barber(barber_id)
);

drop policy if exists "appointment services read" on public.appointment_services;
create policy "appointment services read"
on public.appointment_services
for select
using (
  exists (
    select 1
    from public.appointments a
    where a.id = appointment_id
      and (
        a.client_id = auth.uid()
        or public.is_admin()
        or public.is_assigned_barber(a.barber_id)
      )
  )
);

grant execute on function public.is_assigned_barber(uuid) to authenticated;

commit;
