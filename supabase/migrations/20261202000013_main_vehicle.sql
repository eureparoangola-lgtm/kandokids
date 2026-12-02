-- =============================================================================
-- Kandokids — viatura principal e serviço condicionado ao plano Pro
--
-- Cada empresa tem uma viatura principal. Sem plano Pro (ex.: não renovou o mês),
-- só a viatura principal mantém o serviço para os pais. Nas outras viaturas os pais
-- deixam de ter localização, mensagens, avisos e "vai / não vai" — e recebem uma
-- notificação a explicar porquê. A tripulação continua a trabalhar normalmente
-- (recolhas, PIN, verificação de viatura vazia): a segurança das crianças mantém-se.
-- =============================================================================

alter table public.vehicles add column is_main boolean not null default false;

update public.vehicles v set is_main = true
from (select distinct on (company_id) id from public.vehicles where status <> 'removed'
      order by company_id, created_at, plate) first_vehicle
where v.id = first_vehicle.id;

create unique index vehicles_one_main_per_company on public.vehicles (company_id) where is_main;

-- A viatura dá serviço aos pais? (Pro ativo, ou viatura principal.)
create function public.vehicle_in_service(p_vehicle_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select v.is_main or coalesce((select l.is_pro from public.company_limits(v.company_id) l), false)
  from public.vehicles v where v.id = p_vehicle_id
$$;

-- A criança está numa viatura sem serviço? (viagem de hoje, senão a viatura da rota)
create function public.student_service_blocked(p_student_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(not public.vehicle_in_service((public.student_chat_vehicle(p_student_id) ->> 'id')::uuid), false)
$$;

-- Escolher a viatura principal (só com plano Pro ativo, ou se a empresa só tem uma viatura).
create function public.set_main_vehicle(p_vehicle_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.vehicles;
begin
  select * into v from public.vehicles where id = p_vehicle_id for update;
  if not found or not public.is_manager_of(v.company_id) then
    raise exception 'Sem permissão.';
  end if;
  if v.status <> 'active' then
    raise exception 'Só uma viatura ativa pode ser a principal.';
  end if;
  if v.is_main then
    return;
  end if;
  if not coalesce((select l.is_pro from public.company_limits(v.company_id) l), false) then
    raise exception 'Só pode mudar a viatura principal com o plano Pro ativo.';
  end if;

  perform set_config('kandokids.trusted_vehicle_change', 'on', true);
  update public.vehicles set is_main = false where company_id = v.company_id and is_main;
  update public.vehicles set is_main = true where id = v.id;
  perform set_config('kandokids.trusted_vehicle_change', 'off', true);
end;
$$;

-- Avisa os pais das crianças nas viaturas que não são a principal: serviço suspenso ou restabelecido.
create function public.notify_vehicle_service(p_company_id uuid, p_blocked boolean)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text;
  v_count int;
begin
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

create or replace function public.vehicle_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  -- coalesce: sem a variável definida, current_setting devolve NULL — tem de contar como "não".
  v_trusted boolean := auth.uid() is null or public.is_platform_admin()
                       or coalesce(current_setting('kandokids.trusted_vehicle_change', true), '') = 'on';
begin
  new.plate := upper(trim(new.plate));
  new.plate_key := public.normalize_plate(new.plate);
  if new.plate_key = '' then
    raise exception 'Indique a matrícula.';
  end if;

  if tg_op = 'INSERT' then
    if not v_trusted then
      new.status := 'active';
      new.removal_reason := null; new.removal_requested_at := null; new.removal_requested_by := null; new.removed_at := null;
    end if;
  elsif not v_trusted then
    if new.plate_key <> old.plate_key then
      raise exception 'A matrícula não pode ser alterada. Remova a viatura e adicione a nova.';
    end if;
    if new.company_id <> old.company_id or new.status <> old.status
       or new.removal_requested_at is distinct from old.removal_requested_at or new.removed_at is distinct from old.removed_at then
      raise exception 'O estado das viaturas é gerido pela Kandokids.';
    end if;
  end if;

  if new.status <> 'removed' and exists (
       select 1 from public.vehicles v
       where v.plate_key = new.plate_key and v.status <> 'removed' and v.id <> new.id) then
    raise exception 'A matrícula % já está registada na Kandokids. Uma viatura só pode trabalhar para uma empresa: se mudou de empresa, a empresa anterior tem de pedir a remoção.', new.plate;
  end if;

  -- Viatura principal: a primeira da empresa é a principal; só muda com set_main_vehicle.
  if new.status = 'removed' then
    new.is_main := false;
  elsif tg_op = 'INSERT' then
    new.is_main := not exists (select 1 from public.vehicles v
                               where v.company_id = new.company_id and v.status <> 'removed' and v.is_main);
  elsif not v_trusted and new.is_main is distinct from old.is_main then
    raise exception 'Use "Tornar principal" para escolher a viatura principal.';
  end if;

  new.active := new.status <> 'removed';
  return new;
end;
$$;

create or replace function public.platform_resolve_vehicle_removal(p_vehicle_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.vehicles;
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  select * into v from public.vehicles where id = p_vehicle_id for update;
  if not found or v.status <> 'removal_pending' then
    raise exception 'Não há pedido de remoção para esta viatura.';
  end if;

  if p_approve then
    update public.vehicles set status = 'removed', removed_at = now() where id = v.id;
    update public.routes set default_vehicle_id = null where default_vehicle_id = v.id;
    -- Se era a principal, a viatura ativa mais antiga passa a principal.
    if v.is_main then
      update public.vehicles set is_main = true
      where id = (select id from public.vehicles where company_id = v.company_id and status <> 'removed'
                  order by created_at, plate limit 1);
    end if;
  else
    update public.vehicles set status = 'active', removal_reason = null, removal_requested_at = null, removal_requested_by = null
    where id = v.id;
  end if;

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select p.id, v.company_id,
         case when p_approve then 'vehicle_removed' else 'vehicle_removal_rejected' end,
         case when p_approve then 'Viatura removida' else 'Remoção recusada' end,
         case when p_approve then 'A viatura ' || v.plate || ' foi removida da sua empresa.'
              else 'O pedido de remoção da viatura ' || v.plate || ' foi recusado.' end || coalesce(' ' || p_note, ''),
         jsonb_build_object('vehicle_id', v.id)
  from public.profiles p where p.company_id = v.company_id and p.role in ('company_admin', 'dispatcher');
end;
$$;

create or replace function public.notify_guardians(
  p_student_id     uuid,
  p_type           text,
  p_title          text,
  p_body           text,
  p_data           jsonb default '{}',
  p_feature        text default null,
  p_sms            boolean default false,
  p_extra_feature  text default null,
  p_extra_data     jsonb default '{}'
)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_company uuid;
  g record;
  v_count int := 0;
begin
  -- Viatura sem serviço (empresa sem plano Pro e viatura não principal): os pais não recebem avisos.
  if public.student_service_blocked(p_student_id) then
    return 0;
  end if;
  select company_id into v_company from public.students where id = p_student_id;

  for g in
    select p.id, p.phone
    from public.student_guardians sg
    join public.profiles p on p.id = sg.guardian_id
    where sg.student_id = p_student_id
  loop
    if p_feature is not null and not public.guardian_has_feature(g.id, v_company, p_feature) then
      continue;
    end if;

    insert into public.notifications (recipient_id, company_id, type, title, body, data)
    values (
      g.id, v_company, p_type, p_title, p_body,
      p_data || jsonb_build_object('student_id', p_student_id)
             || case when p_extra_feature is not null
                      and public.guardian_has_feature(g.id, v_company, p_extra_feature)
                     then p_extra_data else '{}'::jsonb end);
    v_count := v_count + 1;

    if p_sms and g.phone is not null
       and public.guardian_has_feature(g.id, v_company, 'sms_alerts') then
      insert into public.sms_outbox (company_id, recipient_id, phone, body)
      values (v_company, g.id, g.phone, left('Kandokids: ' || p_body, 320));
    end if;
  end loop;

  return v_count;
end;
$$;

create or replace function public.guardian_can_track_trip(p_trip_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.trips t
    join public.trip_students ts on ts.trip_id = t.id
    join public.student_guardians sg on sg.student_id = ts.student_id
    where t.id = p_trip_id
      and t.status = 'in_progress'
      and ts.status in ('expected', 'on_board')
      and sg.guardian_id = auth.uid()
      and public.company_has_feature(t.company_id, 'live_tracking')
      and public.vehicle_in_service(t.vehicle_id))
$$;

create or replace function public.open_vehicle_conversation(p_student_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_company uuid := public.student_company_id(p_student_id);
  v_vehicle uuid;
  v_id uuid;
begin
  if not (public.is_guardian_of(p_student_id) or public.is_staff_of(v_company)) then
    raise exception 'Sem permissão.';
  end if;
  if not public.company_has_feature(v_company, 'vehicle_chat') then
    raise exception 'As mensagens com a viatura não estão ativas.';
  end if;

  -- Viatura atual: viagem de hoje (em curso primeiro), senão a viatura da rota.
  select t.vehicle_id into v_vehicle
  from public.trip_students ts join public.trips t on t.id = ts.trip_id
  where ts.student_id = p_student_id and t.service_date = public.luanda_today()
    and ts.status <> 'transferred'
  order by (t.status = 'in_progress') desc, t.started_at desc nulls last
  limit 1;

  if v_vehicle is null then
    select r.default_vehicle_id into v_vehicle
    from public.route_stops rs join public.routes r on r.id = rs.route_id
    where rs.student_id = p_student_id and r.active and r.default_vehicle_id is not null
    limit 1;
  end if;
  if v_vehicle is null then
    raise exception 'Esta criança ainda não tem viatura atribuída.';
  end if;

  if not public.is_staff_of(v_company) and not public.vehicle_in_service(v_vehicle) then
    raise exception 'As mensagens com esta viatura estão suspensas: a empresa de transporte não renovou o plano Kando Kids.';
  end if;

  insert into public.conversations (company_id, vehicle_id, student_id)
  values (v_company, v_vehicle, p_student_id)
  on conflict (vehicle_id, student_id) do update set vehicle_id = excluded.vehicle_id
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.get_guardian_dashboard()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(child order by child ->> 'full_name'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'student_id',    s.id,
      'full_name',     s.full_name,
      'first_name',    split_part(s.full_name, ' ', 1),
      'grade',         s.grade,
      'photo_url',     s.photo_url,
      'home_lat',      s.home_lat,
      'home_lng',      s.home_lng,
      'school_name',   sc.name,
      'company_id',    c.id,
      'company_name',  c.name,
      'company_phone', c.phone,
      'company_suspended', c.license_status = 'suspended',
      -- Viatura para as mensagens: a da viagem de hoje (em curso primeiro) ou a da rota do aluno.
      'chat_vehicle', case when public.student_service_blocked(s.id) then null else public.student_chat_vehicle(s.id) end,
      -- Empresa sem plano Pro e criança numa viatura que não é a principal: sem serviço para os pais.
      'service_blocked', public.student_service_blocked(s.id),
      'blocked_vehicle', case when public.student_service_blocked(s.id) then public.student_chat_vehicle(s.id) end,
      'has_pin',       exists (select 1 from public.student_pickup_pins p where p.student_id = s.id),
      'absent_today',  exists (select 1 from public.absences a where a.student_id = s.id and a.service_date = public.luanda_today() and a.direction is null),
      'absent_tomorrow', exists (select 1 from public.absences a where a.student_id = s.id and a.service_date = public.luanda_today() + 1 and a.direction is null),
      'features', (
        select jsonb_object_agg(f.key, (not public.student_service_blocked(s.id) and public.guardian_has_feature(auth.uid(), c.id, f.key)))
        from public.features f),
      'trips', case when public.student_service_blocked(s.id) then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object(
          'trip_id',         t.id,
          'trip_student_id', ts.id,
          'direction',       t.direction,
          'trip_status',     t.status,
          'status',          ts.status,
          'picked_up_at',    ts.picked_up_at,
          'delivered_at',    ts.delivered_at,
          'handed_to_name',  ts.handed_to_name,
          'handover_method', ts.handover_method,
          'started_at',      t.started_at,
          'ended_at',        t.ended_at,
          'scheduled_time',  r.scheduled_time,
          'can_track',       t.status = 'in_progress' and ts.status in ('expected', 'on_board')
                             and public.company_has_feature(c.id, 'live_tracking'),
          'vehicle', jsonb_build_object('id', v.id, 'plate', v.plate, 'nickname', v.nickname, 'color', v.color),
          'assistant', (select jsonb_build_object('full_name', p.full_name, 'phone', p.phone)
                        from public.profiles p where p.id = t.assistant_id)
        ) order by t.direction, t.started_at nulls last)
        from public.trip_students ts
        join public.trips t on t.id = ts.trip_id
        join public.vehicles v on v.id = t.vehicle_id
        left join public.routes r on r.id = t.route_id
        where ts.student_id = s.id and t.service_date = public.luanda_today()
          and ts.status <> 'transferred'), '[]'::jsonb) end
    ) as child
    from public.students s
    join public.student_guardians sg on sg.student_id = s.id and sg.guardian_id = auth.uid()
    join public.companies c on c.id = s.company_id
    left join public.schools sc on sc.id = s.school_id
    where s.active
  ) x
$$;

create or replace function public.notify_pro_expiring()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int := 0;
  v_rows int;
  v_today date := public.luanda_today();
  v_company uuid;
begin
  if auth.uid() is not null and not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select p.id, c.id, 'pro_expiring', 'O plano Pro está a terminar',
         'O mês pago do plano Pro termina a ' || to_char(c.license_expires_at, 'DD/MM/YYYY')
           || '. Renove para manter mais de 1 viatura e 15 alunos.',
         jsonb_build_object('expires_on', c.license_expires_at)
  from public.companies c join public.profiles p on p.company_id = c.id and p.role = 'company_admin'
  where c.plan = 'pro' and c.license_status <> 'suspended'
    and c.license_expires_at in (v_today + 5, v_today + 1)
    and not exists (select 1 from public.notifications n where n.recipient_id = p.id and n.type = 'pro_expiring'
                    and n.created_at::date = v_today);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select a.id, c.id, 'pro_expiring_platform', 'Plano Pro termina hoje',
         c.name || ': o mês pago do plano Pro termina hoje (' || coalesce(c.phone, 'sem telefone') || ').',
         jsonb_build_object('company_id', c.id)
  from public.companies c cross join public.profiles a
  where a.role = 'platform_admin' and c.plan = 'pro' and c.license_status <> 'suspended'
    and c.license_expires_at = v_today
    and not exists (select 1 from public.notifications n where n.recipient_id = a.id and n.type = 'pro_expiring_platform'
                    and n.company_id = c.id and n.created_at::date = v_today);
  get diagnostics v_rows = row_count;
  v_count := v_count + v_rows;

  -- 1.º dia sem plano Pro: avisar os pais das crianças nas viaturas que deixam de ter serviço.
  for v_company in
    select c.id from public.companies c
    where c.plan = 'pro' and c.license_status <> 'suspended' and c.license_expires_at = v_today - 1
      and not exists (select 1 from public.notifications n where n.company_id = c.id and n.type = 'service_paused'
                      and n.created_at::date = v_today)
  loop
    v_count := v_count + public.notify_vehicle_service(v_company, true);
  end loop;
  return v_count;
end;
$$;

create or replace function public.platform_extend_pro(p_company_id uuid, p_months int default 1)
returns date
language plpgsql security definer set search_path = ''
as $$
declare
  v_until date;
  v_was_pro boolean;
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  if p_months not between 1 and 12 then
    raise exception 'Número de meses inválido.';
  end if;

  select coalesce(l.is_pro, false) into v_was_pro from public.company_limits(p_company_id) l;

  update public.companies
  set plan = 'pro',
      license_status = case when license_status = 'suspended' then license_status else 'active' end,
      license_expires_at = (greatest(coalesce(license_expires_at, public.luanda_today() - 1), public.luanda_today() - 1)
                            + make_interval(months => p_months))::date
  where id = p_company_id
  returning license_expires_at into v_until;
  if v_until is null then
    raise exception 'Empresa não encontrada.';
  end if;

  insert into public.notifications (recipient_id, company_id, type, title, body)
  select p.id, p_company_id, 'pro_renewed', 'Plano Pro renovado',
         'O plano Pro está pago até ' || to_char(v_until, 'DD/MM/YYYY') || '. Obrigado!'
  from public.profiles p where p.company_id = p_company_id and p.role = 'company_admin';
  if not v_was_pro then
    perform public.notify_vehicle_service(p_company_id, false);
  end if;
  return v_until;
end;
$$;

create or replace function public.platform_set_company_plan(p_company_id uuid, p_plan public.company_plan, p_expires_on date default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_was_pro boolean;
  v_is_pro boolean;
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  if p_plan = 'pro' and p_expires_on is null then
    raise exception 'Indique até quando o plano Pro está pago.';
  end if;
  select coalesce(l.is_pro, false) into v_was_pro from public.company_limits(p_company_id) l;
  update public.companies
  set plan = p_plan, license_expires_at = case when p_plan = 'pro' then p_expires_on end
  where id = p_company_id;
  select coalesce(l.is_pro, false) into v_is_pro from public.company_limits(p_company_id) l;
  if v_was_pro <> v_is_pro then
    perform public.notify_vehicle_service(p_company_id, not v_is_pro);
  end if;
end;
$$;

-- Mensagens e "vai / não vai": bloqueados para os pais quando a viatura não tem serviço.
drop policy "enviar mensagens" on public.messages;
create policy "enviar mensagens" on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.can_access_conversation(conversation_id)
    and exists (
      select 1 from public.conversations c
      where c.id = conversation_id
        and public.company_has_feature(c.company_id, 'vehicle_chat')
        and (messages.voice_url is null or public.company_has_feature(c.company_id, 'voice_notes'))
        and (public.is_staff_of(c.company_id) or public.vehicle_in_service(c.vehicle_id))));

drop policy "encarregado marca ausência" on public.absences;
create policy "encarregado marca ausência" on public.absences for insert to authenticated
  with check (
    public.is_guardian_of(student_id)
    and created_by = auth.uid()
    and service_date >= (now() at time zone 'Africa/Luanda')::date
    and public.company_has_feature(public.student_company_id(student_id), 'absence_toggle')
    and not public.student_service_blocked(student_id));

revoke execute on function public.vehicle_in_service(uuid), public.student_service_blocked(uuid), public.set_main_vehicle(uuid) from public, anon;
grant execute on function public.vehicle_in_service(uuid), public.student_service_blocked(uuid), public.set_main_vehicle(uuid) to authenticated, service_role;
revoke execute on function public.notify_vehicle_service(uuid, boolean) from public, anon, authenticated;
