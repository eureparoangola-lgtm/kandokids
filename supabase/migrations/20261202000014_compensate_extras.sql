-- =============================================================================
-- Kandokids — compensar os extras dos pais pelos dias sem serviço
-- Quando a empresa não renova o Pro, as crianças nas viaturas que não são a principal
-- ficam sem serviço — incluindo os extras que os pais pagaram à Kandokids (ex.: SMS).
-- Ao renovar, esses extras são prolongados pelo número de dias sem serviço.
-- =============================================================================

create table public.company_service_outages (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies (id) on delete cascade,
  started_on  date not null,
  ended_on    date,
  days        int generated always as (case when ended_on is null then null else (ended_on - started_on) + 1 end) stored,
  compensated_at timestamptz,
  created_at  timestamptz not null default now()
);
create unique index company_service_outages_open on public.company_service_outages (company_id) where ended_on is null;
alter table public.company_service_outages enable row level security;
create policy "plataforma vê períodos sem serviço" on public.company_service_outages for select to authenticated
  using (public.is_platform_admin());

-- Prolonga os extras ativos dos encarregados afetados (uma vez por extra, mesmo com vários filhos afetados).
create function public.compensate_guardian_addons(p_outage public.company_service_outages)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_days int := (p_outage.ended_on - p_outage.started_on) + 1;
  v_count int;
begin
  if p_outage.compensated_at is not null or v_days < 1 then
    return 0;
  end if;

  with affected as (
    select distinct sg.guardian_id
    from public.students s
    join public.vehicles v on v.id = (public.student_chat_vehicle(s.id) ->> 'id')::uuid
    join public.student_guardians sg on sg.student_id = s.id
    where s.company_id = p_outage.company_id and s.active and v.status <> 'removed' and not v.is_main
  ), extended as (
    update public.guardian_addons ga
    set ends_on = ga.ends_on + v_days
    from affected a
    where ga.guardian_id = a.guardian_id and ga.status = 'active' and ga.ends_on >= p_outage.started_on
    returning ga.guardian_id, ga.feature_key, ga.ends_on
  ), notified as (
    insert into public.notifications (recipient_id, company_id, type, title, body, data)
    select e.guardian_id, p_outage.company_id, 'addons_extended', 'Extras prolongados',
           'Como a viatura do seu filho esteve ' || v_days || case when v_days = 1 then ' dia' else ' dias' end
             || ' sem serviço, os seus extras foram prolongados ' || v_days || case when v_days = 1 then ' dia' else ' dias' end
             || ' (' || string_agg(f.name_pt || ' até ' || to_char(e.ends_on, 'DD/MM/YYYY'), ', ') || ').',
           jsonb_build_object('days', v_days)
    from extended e join public.features f on f.key = e.feature_key
    group by e.guardian_id
    returning 1
  )
  select count(*) into v_count from extended;

  update public.company_service_outages set compensated_at = now() where id = p_outage.id;
  return v_count;
end;
$$;

create or replace function public.notify_vehicle_service(p_company_id uuid, p_blocked boolean)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
  v_count int;
  v_outage public.company_service_outages;
  v_days int;
begin
  -- Registo do período sem serviço (para compensar os extras pagos pelos pais).
  if p_blocked then
    insert into public.company_service_outages (company_id, started_on)
    select p_company_id, public.luanda_today()
    where not exists (select 1 from public.company_service_outages where company_id = p_company_id and ended_on is null);
  else
    update public.company_service_outages set ended_on = public.luanda_today()
    where company_id = p_company_id and ended_on is null
    returning * into v_outage;
    if v_outage.id is not null then
      perform public.compensate_guardian_addons(v_outage);
    end if;
  end if;

  select name into v_name from public.companies where id = p_company_id;
  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select sg.guardian_id, p_company_id,
         case when p_blocked then 'service_paused' else 'service_restored' end,
         case when p_blocked then 'Serviço suspenso pela empresa' else 'Serviço restabelecido' end,
         case when p_blocked
              then 'A ' || v_name || ' não renovou o plano Kando Kids. Enquanto não renovar, não recebe a localização, '
                   || 'as mensagens nem os avisos da viatura ' || v.plate || ' de ' || split_part(s.full_name, ' ', 1)
                   || '. A viagem continua a ser feita normalmente. Fale com a empresa de transporte.'
              else 'A ' || v_name || ' renovou o plano: a localização, as mensagens e os avisos da viatura de '
                   || split_part(s.full_name, ' ', 1) || ' estão de volta.' end,
         jsonb_build_object('student_id', s.id, 'vehicle_id', v.id)
  from public.students s
  join public.vehicles v on v.id = (public.student_chat_vehicle(s.id) ->> 'id')::uuid
  join public.student_guardians sg on sg.student_id = s.id
  where s.company_id = p_company_id and s.active and v.status <> 'removed' and not v.is_main;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.compensate_guardian_addons(public.company_service_outages) from public, anon, authenticated;
grant select on public.company_service_outages to authenticated;
