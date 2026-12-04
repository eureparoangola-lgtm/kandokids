-- =============================================================================
-- Kandokids — substituições: equipa que falta e viatura avariada
--
-- 1. Substituir a equipa de uma viagem (só hoje ou a partir de hoje) no painel.
--    Opcional (funcionalidade "crew_takeover"): um assistente/motorista assume a viagem na app;
--    a gestão é avisada e pode desfazer.
-- 2. Trocar a viatura: todas as crianças passam para outra viatura num só passo
--    (só hoje, até uma data, ou de vez) e os pais recebem uma mensagem a explicar.
-- 3. Viatura de substituição temporária (até 14 dias): não conta para o limite do plano e,
--    enquanto substitui a viatura principal, herda o estatuto de principal.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Viaturas temporárias
-- ---------------------------------------------------------------------------
alter table public.vehicles add column temporary_until date;

-- Só a função add_temporary_vehicle cria viaturas temporárias; não podem ser a principal.
create function public.vehicle_temporary_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_trusted boolean := auth.uid() is null or public.is_platform_admin()
                       or coalesce(current_setting('kandokids.trusted_vehicle_change', true), '') = 'on';
begin
  if not v_trusted and new.temporary_until is distinct from (case when tg_op = 'UPDATE' then old.temporary_until end) then
    raise exception 'Use "Viatura de substituição" para adicionar uma viatura temporária.';
  end if;
  if new.temporary_until is not null and new.is_main then
    new.is_main := false;
  end if;
  return new;
end;
$$;
-- "zz_": corre depois de vehicle_guard (que define is_main nas viaturas novas).
create trigger zz_vehicles_temporary before insert or update on public.vehicles
  for each row execute function public.vehicle_temporary_guard();

create or replace function public.enforce_plan_limits()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  l record;
  n int;
begin
  if not new.active then
    return new;
  end if;
  if tg_table_name = 'vehicles' then
    if new.temporary_until is not null then
      return new;  -- viatura de substituição: não conta para o plano
    end if;
  end if;
  if tg_op = 'UPDATE' and old.active and old.company_id = new.company_id then
    return new;  -- já contava
  end if;
  select * into l from public.company_limits(new.company_id);

  if tg_table_name = 'vehicles' and l.max_vehicles is not null then
    select count(*) into n from public.vehicles
    where company_id = new.company_id and active and temporary_until is null and id <> new.id;
    if n >= l.max_vehicles then
      if l.is_pro then
        raise exception 'O plano Pro inclui até % viaturas. Peça mais viaturas à Kandokids na página Plano.', l.max_vehicles;
      end if;
      raise exception 'O plano gratuito inclui % viatura. Passe para o plano Pro para adicionar mais viaturas. Se uma viatura avariou, use "Viatura de substituição".', l.max_vehicles;
    end if;
  elsif tg_table_name = 'students' and l.max_students is not null then
    select count(*) into n from public.students where company_id = new.company_id and active and id <> new.id;
    if n >= l.max_students then
      raise exception 'O plano gratuito inclui até % alunos. Passe para o plano Pro para adicionar mais alunos.', l.max_students;
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Substituições de viatura (temporárias: até uma data)
-- ---------------------------------------------------------------------------
create table public.vehicle_replacements (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies (id) on delete cascade,
  from_vehicle_id  uuid not null references public.vehicles (id) on delete cascade,
  to_vehicle_id    uuid not null references public.vehicles (id) on delete cascade,
  starts_on        date not null,
  ends_on          date not null,
  reason           text,
  created_by       uuid references public.profiles (id),
  created_at       timestamptz not null default now(),
  ended_at         timestamptz,  -- terminada antes do prazo (viatura reparada)
  check (ends_on >= starts_on),
  check (from_vehicle_id <> to_vehicle_id)
);
create index on public.vehicle_replacements (from_vehicle_id, starts_on);
create index on public.vehicle_replacements (to_vehicle_id, starts_on);
alter table public.vehicle_replacements enable row level security;
create policy "empresa vê as substituições" on public.vehicle_replacements for select to authenticated
  using (public.is_staff_of(company_id));
grant select on public.vehicle_replacements to authenticated;

-- Viatura que faz o serviço desta viatura nesse dia (ela própria, ou a substituta).
create function public.effective_vehicle(p_vehicle_id uuid, p_date date)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select r.to_vehicle_id from public.vehicle_replacements r
    where r.from_vehicle_id = p_vehicle_id and r.ended_at is null and p_date between r.starts_on and r.ends_on
    order by r.created_at desc limit 1), p_vehicle_id)
$$;

-- A substituta da viatura principal tem serviço para os pais (como a principal).
create or replace function public.vehicle_in_service(p_vehicle_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select v.is_main
      or coalesce((select l.is_pro from public.company_limits(v.company_id) l), false)
      or exists (select 1 from public.vehicle_replacements r join public.vehicles m on m.id = r.from_vehicle_id
                 where r.to_vehicle_id = v.id and m.is_main and public.luanda_today() between r.starts_on and r.ends_on)
  from public.vehicles v where v.id = p_vehicle_id
$$;

-- Viatura do aluno para as mensagens: a da viagem de hoje, senão a da rota (ou a substituta).
create or replace function public.student_chat_vehicle(p_student_id uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', v.id, 'plate', v.plate, 'nickname', v.nickname)
  from public.vehicles v
  where v.id = coalesce(
    (select t.vehicle_id from public.trip_students ts join public.trips t on t.id = ts.trip_id
     where ts.student_id = p_student_id and t.service_date = public.luanda_today() and ts.status <> 'transferred'
     order by (t.status = 'in_progress') desc, t.started_at desc nulls last limit 1),
    (select public.effective_vehicle(r.default_vehicle_id, public.luanda_today())
     from public.route_stops rs join public.routes r on r.id = rs.route_id
     where rs.student_id = p_student_id and r.active and r.default_vehicle_id is not null
     order by (r.direction = 'to_school') desc limit 1))
$$;

create or replace function public.vehicle_crew_ids(p_vehicle_id uuid)
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p from (
    select unnest(array[t.assistant_id, t.driver_id]) p from public.trips t
    where t.vehicle_id = p_vehicle_id and t.service_date = public.luanda_today()
    union
    select unnest(array[r.default_assistant_id, r.default_driver_id]) from public.routes r
    where r.active and r.default_vehicle_id is not null
      and public.effective_vehicle(r.default_vehicle_id, public.luanda_today()) = p_vehicle_id
  ) x where p is not null
$$;

-- As viagens do dia usam a viatura substituta quando há substituição.
create or replace function public.generate_trips(p_company_id uuid default null, p_date date default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_date date := coalesce(p_date, public.luanda_today());
  r public.routes;
  v_trip uuid;
  v_count int := 0;
begin
  if auth.uid() is not null and not (
       public.is_platform_admin() or (p_company_id is not null and public.is_manager_of(p_company_id))) then
    raise exception 'Sem permissão.';
  end if;

  for r in
    select * from public.routes
    where active and default_vehicle_id is not null
      and public.company_is_active(company_id)
      and (p_company_id is null or company_id = p_company_id)
      and extract(isodow from v_date)::int = any (weekdays)
  loop
    insert into public.trips (company_id, route_id, vehicle_id, assistant_id, driver_id, direction, service_date)
    values (r.company_id, r.id, public.effective_vehicle(r.default_vehicle_id, v_date),
            r.default_assistant_id, r.default_driver_id, r.direction, v_date)
    on conflict (route_id, service_date) where route_id is not null do nothing
    returning id into v_trip;

    if v_trip is not null then
      insert into public.trip_students (trip_id, student_id, position, status)
      select v_trip, rs.student_id, rs.position,
             case when exists (select 1 from public.absences a
                               where a.student_id = rs.student_id and a.service_date = v_date
                                 and (a.direction is null or a.direction = r.direction))
                  then 'absent'::public.boarding_status else 'expected'::public.boarding_status end
      from public.route_stops rs join public.students s on s.id = rs.student_id
      where rs.route_id = r.id and s.active;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- Posições GPS: a viatura é sempre a da viagem (se a viatura mudar a meio, o GPS continua).
create or replace function public.vehicle_position_time()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.recorded_at is null or new.recorded_at > now() + interval '1 minute' then
    new.recorded_at := now();
  end if;
  if new.recorded_at < now() - interval '12 hours' then
    raise exception 'Posição demasiado antiga.';
  end if;
  select coalesce(t.vehicle_id, new.vehicle_id) into new.vehicle_id from public.trips t where t.id = new.trip_id;
  return new;
end;
$$;
alter function public.vehicle_position_time() security definer;

-- ---------------------------------------------------------------------------
-- Gestão: adicionar viatura temporária
-- ---------------------------------------------------------------------------
create function public.add_temporary_vehicle(p_plate text, p_until date, p_nickname text default null,
                                             p_model text default null, p_color text default null, p_capacity int default 15)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_company uuid := (select company_id from public.profiles where id = auth.uid());
  v_id uuid;
begin
  if v_company is null or not public.is_manager_of(v_company) then
    raise exception 'Sem permissão.';
  end if;
  if p_until is null or p_until < public.luanda_today() or p_until > public.luanda_today() + 14 then
    raise exception 'Uma viatura de substituição pode ficar até 14 dias (até %).', to_char(public.luanda_today() + 14, 'DD/MM/YYYY');
  end if;
  if (select count(*) from public.vehicles where company_id = v_company and temporary_until is not null and status <> 'removed') >= 3 then
    raise exception 'Já tem 3 viaturas de substituição. Termine uma substituição ou fale com a Kandokids.';
  end if;

  perform set_config('kandokids.trusted_vehicle_change', 'on', true);
  insert into public.vehicles (company_id, plate, nickname, model, color, capacity, temporary_until)
  values (v_company, p_plate, nullif(trim(p_nickname), ''), nullif(trim(p_model), ''), nullif(trim(p_color), ''),
          coalesce(p_capacity, 15), p_until)
  returning id into v_id;
  perform set_config('kandokids.trusted_vehicle_change', 'off', true);
  return v_id;
end;
$$;

-- Texto "Hiace Branca (LD-12-34-GS, branca)" para as mensagens aos pais.
create function public.vehicle_description(p_vehicle_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(nickname || ' (' || plate || coalesce(', ' || lower(color), '') || ')',
                  plate || coalesce(' (' || lower(color) || ')', ''))
  from public.vehicles where id = p_vehicle_id
$$;

-- ---------------------------------------------------------------------------
-- Gestão: trocar a viatura (todas as crianças de uma vez)
-- p_until: null = de vez (as rotas passam para a nova viatura); data = até esse dia (inclusive).
-- ---------------------------------------------------------------------------
create function public.replace_vehicle(p_from uuid, p_to uuid, p_until date default null, p_reason text default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_from public.vehicles;
  v_to public.vehicles;
  v_today date := public.luanda_today();
  v_reason text := nullif(trim(p_reason), '');
  v_trips int;
  v_notified int := 0;
  v_students uuid[];
  v_student uuid;
  v_name text;
begin
  select * into v_from from public.vehicles where id = p_from;
  select * into v_to from public.vehicles where id = p_to;
  if v_from.id is null or not public.is_manager_of(v_from.company_id) then
    raise exception 'Sem permissão.';
  end if;
  if v_to.id is null or v_to.company_id <> v_from.company_id or v_to.status <> 'active' or v_to.id = v_from.id then
    raise exception 'Escolha outra viatura ativa da sua empresa.';
  end if;
  if p_until is not null and p_until < v_today then
    raise exception 'A data tem de ser hoje ou depois.';
  end if;
  if v_to.temporary_until is not null and (p_until is null or p_until > v_to.temporary_until) then
    raise exception 'A viatura de substituição % só está registada até %.', v_to.plate, to_char(v_to.temporary_until, 'DD/MM');
  end if;

  -- Crianças afetadas (antes de mudar): rotas desta viatura e viagens de hoje nela.
  v_students := array(
    select rs.student_id from public.route_stops rs join public.routes r on r.id = rs.route_id
    where r.active and (r.default_vehicle_id = v_from.id
                        or public.effective_vehicle(r.default_vehicle_id, v_today) = v_from.id)
    union
    select ts.student_id from public.trip_students ts join public.trips t on t.id = ts.trip_id
    where t.vehicle_id = v_from.id and t.service_date = v_today and t.status in ('scheduled', 'in_progress')
      and ts.status not in ('transferred', 'delivered', 'absent'));

  -- Viagens de hoje (e as já criadas para os dias seguintes, dentro do prazo) passam para a nova viatura.
  update public.trips set vehicle_id = v_to.id
  where vehicle_id = v_from.id and status in ('scheduled', 'in_progress')
    and service_date between v_today and coalesce(p_until, 'infinity'::date);
  get diagnostics v_trips = row_count;

  -- Substituição anterior desta viatura deixa de valer.
  update public.vehicle_replacements set ended_at = now(), ends_on = greatest(starts_on, v_today)
  where from_vehicle_id = v_from.id and ended_at is null and ends_on >= v_today;

  if p_until is null then
    update public.routes set default_vehicle_id = v_to.id where default_vehicle_id = v_from.id;
    if v_from.is_main then
      perform set_config('kandokids.trusted_vehicle_change', 'on', true);
      update public.vehicles set is_main = false where id = v_from.id;
      update public.vehicles set is_main = true where id = v_to.id;
      perform set_config('kandokids.trusted_vehicle_change', 'off', true);
    end if;
  else
    insert into public.vehicle_replacements (company_id, from_vehicle_id, to_vehicle_id, starts_on, ends_on, reason, created_by)
    values (v_from.company_id, v_from.id, v_to.id, v_today, p_until, v_reason, auth.uid());
  end if;

  foreach v_student in array v_students loop
    v_name := public.first_name(v_student);
    v_notified := v_notified + public.notify_guardians(v_student, 'vehicle_changed',
      v_name || ' muda de viatura',
      case
        when p_until is null then 'A partir de hoje, ' || v_name || ' vai na viatura ' || public.vehicle_description(v_to.id) || '.'
        when p_until = v_today then 'Hoje, ' || v_name || ' vai na viatura ' || public.vehicle_description(v_to.id) || '.'
        else 'Até ' || to_char(p_until, 'DD/MM') || ', ' || v_name || ' vai na viatura ' || public.vehicle_description(v_to.id) || '.'
      end
      || case when v_reason is null then ' A viatura habitual (' || v_from.plate || ') está em reparação.'
              else ' A viatura habitual (' || v_from.plate || ') não está disponível: ' || v_reason || '.' end,
      jsonb_build_object('vehicle_id', v_to.id));
  end loop;

  return jsonb_build_object('trips', v_trips, 'students', coalesce(array_length(v_students, 1), 0), 'notified', v_notified);
end;
$$;

-- Viatura reparada: terminar a substituição antes do prazo.
create function public.end_vehicle_replacement(p_replacement_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.vehicle_replacements;
  v_today date := public.luanda_today();
  s record;
begin
  select * into r from public.vehicle_replacements where id = p_replacement_id for update;
  if r.id is null or not public.is_manager_of(r.company_id) then
    raise exception 'Sem permissão.';
  end if;
  if r.ended_at is not null or r.ends_on < v_today then
    raise exception 'Esta substituição já terminou.';
  end if;

  -- Hoje ainda vale para as viagens em curso; a partir de amanhã volta tudo à viatura habitual.
  update public.vehicle_replacements set ended_at = now(), ends_on = greatest(starts_on, v_today) where id = r.id;
  -- Viagens de hoje ainda por começar voltam já à viatura habitual.
  update public.trips t set vehicle_id = r.from_vehicle_id
  from public.routes ro
  where ro.id = t.route_id and ro.default_vehicle_id = r.from_vehicle_id
    and t.vehicle_id = r.to_vehicle_id and t.service_date >= v_today and t.status = 'scheduled';
  -- Viatura temporária: deixa de estar registada esta noite.
  perform set_config('kandokids.trusted_vehicle_change', 'on', true);
  update public.vehicles set temporary_until = v_today where id = r.to_vehicle_id and temporary_until > v_today;
  perform set_config('kandokids.trusted_vehicle_change', 'off', true);

  for s in
    select distinct rs.student_id, public.first_name(rs.student_id) as name
    from public.route_stops rs join public.routes ro on ro.id = rs.route_id
    where ro.active and ro.default_vehicle_id = r.from_vehicle_id
  loop
    perform public.notify_guardians(s.student_id, 'vehicle_changed', s.name || ' volta à viatura habitual',
      s.name || ' volta a ir na viatura ' || public.vehicle_description(r.from_vehicle_id) || '.',
      jsonb_build_object('vehicle_id', r.from_vehicle_id));
  end loop;
end;
$$;

-- Todas as noites: viaturas temporárias fora de prazo deixam de estar registadas.
create function public.expire_temporary_vehicles()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  n int;
begin
  update public.vehicle_replacements set ended_at = now()
  where ended_at is null and to_vehicle_id in (
    select id from public.vehicles where temporary_until < public.luanda_today() and status <> 'removed');
  perform set_config('kandokids.trusted_vehicle_change', 'on', true);
  update public.vehicles set status = 'removed', removed_at = now(),
         removal_reason = 'Viatura de substituição: prazo terminado'
  where temporary_until < public.luanda_today() and status <> 'removed';
  get diagnostics n = row_count;
  perform set_config('kandokids.trusted_vehicle_change', 'off', true);
  return n;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kandokids-expire-temporary-vehicles', '50 3 * * *', 'select public.expire_temporary_vehicles()');
  end if;
exception when others then
  raise notice 'pg_cron indisponível (%): agende public.expire_temporary_vehicles().', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- Equipa: substituir quem faz a viagem
-- ---------------------------------------------------------------------------
create function public.notify_crew_change(t public.trips, p_new uuid, p_old uuid, p_by_name text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_route text := coalesce((select name from public.routes where id = t.route_id), 'Viagem');
  v_when text := case when t.service_date = public.luanda_today() then 'hoje' else to_char(t.service_date, 'DD/MM') end;
begin
  if p_new is not distinct from p_old then
    return;
  end if;
  if p_new is not null then
    insert into public.notifications (recipient_id, company_id, type, title, body, data)
    values (p_new, t.company_id, 'crew_assigned', 'Nova viagem para si',
            'Faz ' || v_when || ' a viagem ' || v_route || ' na viatura ' || public.vehicle_label(t.vehicle_id) || '.',
            jsonb_build_object('trip_id', t.id));
  end if;
  if p_old is not null then
    insert into public.notifications (recipient_id, company_id, type, title, body, data)
    values (p_old, t.company_id, 'crew_unassigned', 'Viagem atribuída a outra pessoa',
            coalesce(p_by_name, 'A empresa') || case when p_by_name is null then ' atribuiu ' else ' assumiu ' end
              || 'a viagem ' || v_route || ' de ' || v_when || case when p_by_name is null then ' a outra pessoa.' else '.' end,
            '{}'::jsonb);
  end if;
end;
$$;

create function public.reassign_trip_crew(p_trip_id uuid, p_assistant_id uuid, p_driver_id uuid, p_from_now_on boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  t public.trips;
begin
  select * into t from public.trips where id = p_trip_id for update;
  if t.id is null or not public.is_manager_of(t.company_id) then
    raise exception 'Sem permissão.';
  end if;
  if t.status in ('completed', 'cancelled') then
    raise exception 'Esta viagem já terminou.';
  end if;
  if p_assistant_id is not null and not exists (select 1 from public.profiles where id = p_assistant_id
       and company_id = t.company_id and role in ('assistant', 'dispatcher', 'company_admin')) then
    raise exception 'Assistente inválido.';
  end if;
  if p_driver_id is not null and not exists (select 1 from public.profiles where id = p_driver_id
       and company_id = t.company_id and role = 'driver') then
    raise exception 'Motorista inválido.';
  end if;

  update public.trips set assistant_id = p_assistant_id, driver_id = p_driver_id where id = t.id;
  if p_from_now_on and t.route_id is not null then
    update public.routes set default_assistant_id = p_assistant_id, default_driver_id = p_driver_id where id = t.route_id;
  end if;
  perform public.notify_crew_change(t, p_assistant_id, t.assistant_id);
  perform public.notify_crew_change(t, p_driver_id, t.driver_id);
end;
$$;

-- Funcionalidade opcional: a tripulação assume viagens na app.
insert into public.features (key, name_pt, description_pt, category, allows_included, allows_addon, default_mode, sort_order)
values ('crew_takeover', 'Assumir viagens na app',
        'Se alguém da equipa faltar, outro assistente ou motorista da empresa pode assumir a viagem de hoje na app. A gestão é avisada e pode desfazer no painel.',
        'operations', true, false, 'off', 190)
on conflict (key) do nothing;

-- Viagens de hoje que este assistente/motorista pode assumir.
create function public.get_takeover_trips()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'trip_id', t.id, 'direction', t.direction, 'status', t.status, 'route_name', r.name,
    'scheduled_time', r.scheduled_time,
    'vehicle', jsonb_build_object('id', v.id, 'plate', v.plate, 'nickname', v.nickname),
    'assistant_name', (select full_name from public.profiles where id = t.assistant_id),
    'driver_name', (select full_name from public.profiles where id = t.driver_id)
  ) order by r.scheduled_time nulls last, t.direction), '[]'::jsonb)
  from public.profiles me
  join public.trips t on t.company_id = me.company_id
  join public.vehicles v on v.id = t.vehicle_id
  left join public.routes r on r.id = t.route_id
  where me.id = auth.uid() and me.role in ('assistant', 'driver')
    and public.company_has_feature(me.company_id, 'crew_takeover')
    and t.service_date = public.luanda_today() and t.status in ('scheduled', 'in_progress')
    and t.assistant_id is distinct from me.id and t.driver_id is distinct from me.id
$$;

create function public.take_over_trip(p_trip_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me public.profiles;
  t public.trips;
  v_old uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  select * into t from public.trips where id = p_trip_id for update;
  if me.id is null or t.id is null or me.company_id is distinct from t.company_id or me.role not in ('assistant', 'driver') then
    raise exception 'Sem permissão.';
  end if;
  if not public.company_has_feature(t.company_id, 'crew_takeover') then
    raise exception 'A empresa não ativou "Assumir viagens na app". Fale com a gestão.';
  end if;
  if t.service_date <> public.luanda_today() or t.status not in ('scheduled', 'in_progress') then
    raise exception 'Só pode assumir viagens de hoje que ainda não terminaram.';
  end if;

  if me.role = 'driver' then
    v_old := t.driver_id;
    update public.trips set driver_id = me.id where id = t.id;
  else
    v_old := t.assistant_id;
    update public.trips set assistant_id = me.id where id = t.id;
  end if;
  if v_old = me.id then
    return;
  end if;

  perform public.notify_managers(t.company_id, 'crew_takeover', 'Viagem assumida na app',
    me.full_name || ' assumiu a viagem ' || coalesce((select name from public.routes where id = t.route_id), '')
      || ' (' || public.vehicle_label(t.vehicle_id) || ')'
      || coalesce(', no lugar de ' || (select full_name from public.profiles where id = v_old), '')
      || '. Pode alterar em Painel → Viagens de hoje.',
    jsonb_build_object('trip_id', t.id));
  if v_old is not null then
    perform public.notify_crew_change(t, null, v_old, me.full_name);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
revoke execute on function public.vehicle_temporary_guard(), public.expire_temporary_vehicles(),
  public.notify_crew_change(public.trips, uuid, uuid, text), public.vehicle_position_time()
  from public, anon, authenticated;
revoke execute on function public.effective_vehicle(uuid, date), public.vehicle_description(uuid),
  public.add_temporary_vehicle(text, date, text, text, text, int), public.replace_vehicle(uuid, uuid, date, text),
  public.end_vehicle_replacement(uuid), public.reassign_trip_crew(uuid, uuid, uuid, boolean),
  public.get_takeover_trips(), public.take_over_trip(uuid)
  from public, anon;
grant execute on function public.effective_vehicle(uuid, date), public.vehicle_description(uuid),
  public.add_temporary_vehicle(text, date, text, text, text, int), public.replace_vehicle(uuid, uuid, date, text),
  public.end_vehicle_replacement(uuid), public.reassign_trip_crew(uuid, uuid, uuid, boolean),
  public.get_takeover_trips(), public.take_over_trip(uuid)
  to authenticated, service_role;
