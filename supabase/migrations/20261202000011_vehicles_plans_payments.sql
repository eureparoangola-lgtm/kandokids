-- =============================================================================
-- Kandokids — viaturas únicas, plano Pro com limite e pagamentos dos pais à empresa
--
-- 1. Uma matrícula só pode existir numa empresa (em toda a plataforma). Remover
--    uma viatura fica pendente até a Kandokids aprovar (evita a mesma viatura a
--    trabalhar para duas empresas).
-- 2. Plano Pro: taxa fixa (475 000 Kz) e até 10 viaturas; mais viaturas só com
--    pedido aprovado pela Kandokids.
-- 3. Pagamento da mensalidade do transporte na app, diretamente à empresa.
--    Ativado/desativado pela Kandokids, empresa a empresa.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Viaturas
-- ---------------------------------------------------------------------------
create type public.vehicle_status as enum ('active', 'removal_pending', 'removed');

create function public.normalize_plate(p text)
returns text language sql immutable set search_path = ''
as $$ select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

alter table public.vehicles
  add column status public.vehicle_status not null default 'active',
  add column plate_key text,
  add column removal_reason text,
  add column removal_requested_at timestamptz,
  add column removal_requested_by uuid references public.profiles (id),
  add column removed_at timestamptz;

-- Viaturas desativadas antes desta regra ficam a aguardar decisão da Kandokids.
update public.vehicles set
  plate_key = public.normalize_plate(plate),
  status = case when active then 'active'::public.vehicle_status else 'removal_pending'::public.vehicle_status end,
  removal_reason = case when active then null else 'Viatura desativada antes da regra de remoção.' end,
  removal_requested_at = case when active then null else now() end;
alter table public.vehicles alter column plate_key set not null;

alter table public.vehicles drop constraint if exists vehicles_company_id_plate_key;
create unique index vehicles_plate_unique on public.vehicles (plate_key) where status <> 'removed';

-- Guarda: normaliza a matrícula, impede duplicados e alterações reservadas à Kandokids.
create function public.vehicle_guard()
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

  new.active := new.status <> 'removed';
  return new;
end;
$$;

-- "a_" para correr antes do limite do plano (os gatilhos correm por ordem alfabética).
create trigger vehicles_a_guard before insert or update on public.vehicles
  for each row execute function public.vehicle_guard();

-- Só a Kandokids apaga viaturas; a empresa pede a remoção.
drop policy "gerir viaturas" on public.vehicles;
create policy "gestor adiciona viaturas" on public.vehicles for insert to authenticated
  with check (public.is_manager_of(company_id));
create policy "gestor edita viaturas" on public.vehicles for update to authenticated
  using (public.is_manager_of(company_id)) with check (public.is_manager_of(company_id));
create policy "plataforma apaga viaturas" on public.vehicles for delete to authenticated
  using (public.is_platform_admin());

create function public.request_vehicle_removal(p_vehicle_id uuid, p_reason text)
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
    raise exception 'Esta viatura já tem um pedido de remoção.';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Indique o motivo da remoção.';
  end if;

  perform set_config('kandokids.trusted_vehicle_change', 'on', true);
  update public.vehicles set status = 'removal_pending', removal_reason = trim(p_reason),
         removal_requested_at = now(), removal_requested_by = auth.uid()
  where id = v.id;
  perform set_config('kandokids.trusted_vehicle_change', 'off', true);

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select p.id, v.company_id, 'vehicle_removal_requested', 'Pedido de remoção de viatura',
         (select name from public.companies where id = v.company_id) || ' pediu para remover ' || v.plate || ': ' || trim(p_reason),
         jsonb_build_object('vehicle_id', v.id)
  from public.profiles p where p.role = 'platform_admin';
end;
$$;

create function public.platform_resolve_vehicle_removal(p_vehicle_id uuid, p_approve boolean, p_note text default null)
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

-- ---------------------------------------------------------------------------
-- 2. Plano Pro: até 10 viaturas (ou o limite aprovado pela Kandokids)
-- ---------------------------------------------------------------------------
alter table public.companies add column max_vehicles_override int check (max_vehicles_override is null or max_vehicles_override >= 1);

create or replace function public.company_limits(p_company_id uuid)
returns table (max_vehicles int, max_students int, is_pro boolean)
language sql stable security definer set search_path = ''
as $$
  select
    case when pro then coalesce(x.max_vehicles_override, 10) else 1 end,
    case when pro then null else 15 end,
    pro
  from (
    select c.max_vehicles_override,
           c.plan = 'pro' and c.license_status in ('trial', 'active')
           and (c.license_expires_at is null or c.license_expires_at >= public.luanda_today()) as pro
    from public.companies c where c.id = p_company_id
  ) x
$$;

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
  if tg_op = 'UPDATE' and old.active and old.company_id = new.company_id then
    return new;  -- já contava
  end if;
  select * into l from public.company_limits(new.company_id);

  if tg_table_name = 'vehicles' and l.max_vehicles is not null then
    select count(*) into n from public.vehicles where company_id = new.company_id and active and id <> new.id;
    if n >= l.max_vehicles then
      if l.is_pro then
        raise exception 'O plano Pro inclui até % viaturas. Peça mais viaturas à Kandokids na página Plano.', l.max_vehicles;
      end if;
      raise exception 'O plano gratuito inclui % viatura. Passe para o plano Pro para adicionar mais viaturas.', l.max_vehicles;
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

create type public.request_status as enum ('pending', 'approved', 'rejected');

create table public.vehicle_limit_requests (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies (id) on delete cascade,
  current_limit   int not null,
  requested_total int not null check (requested_total > 0),
  message         text,
  status          public.request_status not null default 'pending',
  created_by      uuid references public.profiles (id),
  created_at      timestamptz not null default now(),
  resolved_by     uuid references public.profiles (id),
  resolved_at     timestamptz,
  note            text
);
alter table public.vehicle_limit_requests enable row level security;
create policy "empresa vê os seus pedidos" on public.vehicle_limit_requests for select to authenticated
  using (public.is_admin_of(company_id));
create policy "plataforma gere pedidos" on public.vehicle_limit_requests for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create function public.request_more_vehicles(p_total int, p_message text default null)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  c public.companies;
  l record;
  v_id uuid;
begin
  select * into c from public.companies where id = public.my_company_id();
  if c.id is null or not public.is_admin_of(c.id) then
    raise exception 'Sem permissão.';
  end if;
  select * into l from public.company_limits(c.id);
  if not l.is_pro then
    raise exception 'Mais viaturas só no plano Pro. Peça primeiro o plano Pro.';
  end if;
  if p_total <= l.max_vehicles then
    raise exception 'O seu limite atual já é de % viaturas.', l.max_vehicles;
  end if;
  if exists (select 1 from public.vehicle_limit_requests where company_id = c.id and status = 'pending') then
    raise exception 'Já tem um pedido pendente. A Kandokids vai responder em breve.';
  end if;

  insert into public.vehicle_limit_requests (company_id, current_limit, requested_total, message, created_by)
  values (c.id, l.max_vehicles, p_total, nullif(trim(p_message), ''), auth.uid())
  returning id into v_id;

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select p.id, c.id, 'vehicle_limit_requested', 'Pedido de mais viaturas',
         c.name || ' pede ' || p_total || ' viaturas (limite atual: ' || l.max_vehicles || ').',
         jsonb_build_object('request_id', v_id)
  from public.profiles p where p.role = 'platform_admin';
  return v_id;
end;
$$;

create function public.platform_resolve_vehicle_limit(p_request_id uuid, p_approve boolean, p_total int default null, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  r public.vehicle_limit_requests;
  v_total int;
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  select * into r from public.vehicle_limit_requests where id = p_request_id for update;
  if not found or r.status <> 'pending' then
    raise exception 'Pedido não encontrado ou já tratado.';
  end if;
  v_total := coalesce(p_total, r.requested_total);

  update public.vehicle_limit_requests
  set status = case when p_approve then 'approved'::public.request_status else 'rejected'::public.request_status end,
      resolved_by = auth.uid(), resolved_at = now(), note = nullif(trim(p_note), '')
  where id = r.id;
  if p_approve then
    update public.companies set max_vehicles_override = v_total where id = r.company_id;
  end if;

  insert into public.notifications (recipient_id, company_id, type, title, body)
  select p.id, r.company_id,
         case when p_approve then 'vehicle_limit_approved' else 'vehicle_limit_rejected' end,
         case when p_approve then 'Limite de viaturas aumentado' else 'Pedido de viaturas recusado' end,
         case when p_approve then 'Já pode ter até ' || v_total || ' viaturas.' else 'O pedido de mais viaturas foi recusado.' end
           || coalesce(' ' || nullif(trim(p_note), ''), '')
  from public.profiles p where p.company_id = r.company_id and p.role = 'company_admin';
end;
$$;

insert into public.platform_settings (key, value) values ('pro_price_kz', '475000')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Pagamento da mensalidade à empresa (na app)
-- ---------------------------------------------------------------------------
alter table public.features add column platform_managed boolean not null default false;
comment on column public.features.platform_managed is 'Ligada/desligada só pela Kandokids (a empresa não altera).';

insert into public.features (key, name_pt, description_pt, category, allows_included, allows_addon, default_mode, sort_order, platform_managed)
values ('parent_payments', 'Pagamento da mensalidade na app',
        'Os encarregados veem a mensalidade do transporte e os dados bancários da empresa, pagam e avisam na app; a empresa confirma.',
        'operations', true, false, 'off', 200, true);

insert into public.company_features (company_id, feature_key, mode)
select id, 'parent_payments', 'off' from public.companies
on conflict do nothing;

create or replace function public.validate_company_feature()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f public.features;
begin
  select * into f from public.features where key = new.feature_key;

  if new.mode = 'included' and not f.allows_included then
    raise exception 'A funcionalidade "%" não pode ser incluída para todos; só como extra pago.', f.name_pt;
  end if;
  if new.mode = 'addon' and not f.allows_addon then
    raise exception 'A funcionalidade "%" não pode ser vendida como extra.', f.name_pt;
  end if;

  if auth.uid() is not null and not public.is_platform_admin() then
    if (tg_op = 'INSERT' and new.mode is distinct from f.default_mode)
       or (tg_op = 'UPDATE' and new.mode is distinct from old.mode
           and (new.mode = 'addon' or old.mode = 'addon' or f.default_mode = 'addon')) then
      raise exception 'Os extras pagos pelos encarregados são geridos pela Kandokids.';
    end if;
    if f.platform_managed and ((tg_op = 'INSERT' and new.mode is distinct from f.default_mode)
                               or (tg_op = 'UPDATE' and new.mode is distinct from old.mode)) then
      raise exception 'A funcionalidade "%" é ativada pela Kandokids. Contacte o suporte.', f.name_pt;
    end if;
    if tg_op = 'UPDATE' and (old.locked_by_platform or new.locked_by_platform is distinct from old.locked_by_platform) then
      raise exception 'Esta funcionalidade é gerida pela Kandokids. Contacte o suporte.';
    end if;
  end if;

  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end;
$$;

create function public.platform_set_feature(p_company_id uuid, p_feature_key text, p_on boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  update public.company_features set mode = case when p_on then 'included'::public.feature_mode else 'off'::public.feature_mode end
  where company_id = p_company_id and feature_key = p_feature_key;
  if not found then
    insert into public.company_features (company_id, feature_key, mode)
    values (p_company_id, p_feature_key, case when p_on then 'included'::public.feature_mode else 'off'::public.feature_mode end);
  end if;
end;
$$;

-- Dados bancários e mensalidade da empresa
create table public.company_payment_settings (
  company_id         uuid primary key references public.companies (id) on delete cascade,
  bank_name          text,
  account_holder     text,
  iban               text,
  mcx_express_phone  text,
  instructions       text,
  monthly_fee_kz     numeric(12, 2) check (monthly_fee_kz is null or monthly_fee_kz >= 0),
  due_day            int not null default 5 check (due_day between 1 and 28),
  updated_at         timestamptz not null default now()
);
alter table public.company_payment_settings enable row level security;
create policy "gestor gere dados de pagamento" on public.company_payment_settings for all to authenticated
  using (public.is_admin_of(company_id)) with check (public.is_admin_of(company_id));
create policy "gestão vê dados de pagamento" on public.company_payment_settings for select to authenticated
  using (public.is_manager_of(company_id));
create policy "encarregado vê dados para pagar" on public.company_payment_settings for select to authenticated
  using (company_id in (select public.my_guardian_company_ids())
         and public.company_has_feature(company_id, 'parent_payments'));

alter table public.students add column monthly_fee_kz numeric(12, 2) check (monthly_fee_kz is null or monthly_fee_kz >= 0);

create type public.charge_status as enum ('pending', 'reported', 'paid', 'cancelled');

create table public.tuition_charges (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies (id) on delete cascade,
  student_id         uuid not null references public.students (id) on delete cascade,
  period             date not null check (extract(day from period) = 1),
  amount_kz          numeric(12, 2) not null check (amount_kz > 0),
  due_date           date not null,
  status             public.charge_status not null default 'pending',
  payment_method     text,
  payment_reference  text,
  reported_at        timestamptz,
  reported_by        uuid references public.profiles (id),
  paid_at            timestamptz,
  confirmed_by       uuid references public.profiles (id),
  rejection_note     text,
  created_at         timestamptz not null default now(),
  unique (student_id, period)
);
create index on public.tuition_charges (company_id, period);
alter table public.tuition_charges enable row level security;
create policy "gestão vê mensalidades" on public.tuition_charges for select to authenticated
  using (public.is_manager_of(company_id));
create policy "encarregado vê mensalidades" on public.tuition_charges for select to authenticated
  using (public.is_guardian_of(student_id));
create policy "plataforma gere mensalidades" on public.tuition_charges for all to authenticated
  using (public.is_platform_admin()) with check (public.is_platform_admin());

create function public.month_name_pt(p_date date)
returns text language sql immutable set search_path = ''
as $$
  select (array['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'])
         [extract(month from p_date)::int] || ' de ' || extract(year from p_date)::int
$$;

-- Cria as mensalidades de um mês. Sem utilizador (agendamento): todas as empresas com a funcionalidade.
create function public.generate_monthly_charges(p_company_id uuid default null, p_period date default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_period date := date_trunc('month', coalesce(p_period, public.luanda_today()))::date;
  c record;
  v_count int := 0;
  v_rows int;
begin
  if auth.uid() is not null then
    if p_company_id is null or not public.is_manager_of(p_company_id) then
      raise exception 'Sem permissão.';
    end if;
    if not public.company_has_feature(p_company_id, 'parent_payments') then
      raise exception 'O pagamento na app não está ativo para esta empresa.';
    end if;
  end if;

  for c in
    select ps.* from public.company_payment_settings ps join public.companies co on co.id = ps.company_id
    where (p_company_id is null or ps.company_id = p_company_id)
      and co.license_status <> 'suspended'
      and public.company_has_feature(ps.company_id, 'parent_payments')
  loop
    with new_charges as (
      insert into public.tuition_charges (company_id, student_id, period, amount_kz, due_date)
      select c.company_id, s.id, v_period, coalesce(s.monthly_fee_kz, c.monthly_fee_kz), v_period + (c.due_day - 1)
      from public.students s
      where s.company_id = c.company_id and s.active and coalesce(s.monthly_fee_kz, c.monthly_fee_kz) > 0
      on conflict (student_id, period) do nothing
      returning student_id, amount_kz, due_date
    ), notified as (
      insert into public.notifications (recipient_id, company_id, type, title, body, data)
      select sg.guardian_id, c.company_id, 'tuition_due', 'Mensalidade do transporte',
             'Mensalidade de ' || public.month_name_pt(v_period) || ' de ' || public.first_name(n.student_id) || ': '
               || replace(to_char(n.amount_kz, 'FM999G999G999'), ',', ' ') || ' Kz, até ' || to_char(n.due_date, 'DD/MM') || '.',
             jsonb_build_object('student_id', n.student_id)
      from new_charges n join public.student_guardians sg on sg.student_id = n.student_id
      returning 1
    )
    select count(*) into v_rows from new_charges;
    v_count := v_count + v_rows;
  end loop;
  return v_count;
end;
$$;

-- Encarregado: "Já paguei"
create function public.report_tuition_payment(p_charge_id uuid, p_method text, p_reference text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ch public.tuition_charges;
begin
  select * into ch from public.tuition_charges where id = p_charge_id for update;
  if not found or not public.is_guardian_of(ch.student_id) then
    raise exception 'Sem permissão.';
  end if;
  if not public.company_has_feature(ch.company_id, 'parent_payments') then
    raise exception 'O pagamento na app não está ativo.';
  end if;
  if ch.status not in ('pending', 'reported') then
    raise exception 'Esta mensalidade já está paga ou foi anulada.';
  end if;

  update public.tuition_charges
  set status = 'reported', payment_method = p_method, payment_reference = nullif(trim(p_reference), ''),
      reported_at = now(), reported_by = auth.uid(), rejection_note = null
  where id = ch.id;

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select p.id, ch.company_id, 'tuition_reported', 'Pagamento a confirmar',
         (select full_name from public.profiles where id = auth.uid()) || ' pagou a mensalidade de '
           || public.first_name(ch.student_id) || ' (' || public.month_name_pt(ch.period) || ')'
           || coalesce(' — ref. ' || nullif(trim(p_reference), ''), '') || '.',
         jsonb_build_object('charge_id', ch.id)
  from public.profiles p where p.company_id = ch.company_id and p.role in ('company_admin', 'dispatcher');
end;
$$;

-- Empresa: confirmar (pago) ou recusar (volta a pendente, com nota)
create function public.confirm_tuition_payment(p_charge_id uuid, p_confirm boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ch public.tuition_charges;
begin
  select * into ch from public.tuition_charges where id = p_charge_id for update;
  if not found or not public.is_manager_of(ch.company_id) then
    raise exception 'Sem permissão.';
  end if;
  if ch.status not in ('pending', 'reported') then
    raise exception 'Esta mensalidade já foi tratada.';
  end if;
  if not p_confirm and coalesce(trim(p_note), '') = '' then
    raise exception 'Indique o motivo (ex.: pagamento não recebido).';
  end if;

  update public.tuition_charges
  set status = case when p_confirm then 'paid'::public.charge_status else 'pending'::public.charge_status end,
      paid_at = case when p_confirm then now() end,
      confirmed_by = case when p_confirm then auth.uid() end,
      rejection_note = case when p_confirm then null else trim(p_note) end
  where id = ch.id;

  insert into public.notifications (recipient_id, company_id, type, title, body, data)
  select sg.guardian_id, ch.company_id,
         case when p_confirm then 'tuition_paid' else 'tuition_rejected' end,
         case when p_confirm then 'Pagamento confirmado' else 'Pagamento não confirmado' end,
         case when p_confirm
              then 'A mensalidade de ' || public.month_name_pt(ch.period) || ' de ' || public.first_name(ch.student_id) || ' está paga. Obrigado!'
              else 'A empresa não confirmou o pagamento de ' || public.month_name_pt(ch.period) || ': ' || trim(p_note) end,
         jsonb_build_object('charge_id', ch.id)
  from public.student_guardians sg where sg.student_id = ch.student_id;
end;
$$;

create function public.cancel_tuition_charge(p_charge_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  ch public.tuition_charges;
begin
  select * into ch from public.tuition_charges where id = p_charge_id for update;
  if not found or not public.is_manager_of(ch.company_id) then
    raise exception 'Sem permissão.';
  end if;
  if ch.status = 'paid' then
    raise exception 'Não é possível anular uma mensalidade paga.';
  end if;
  update public.tuition_charges set status = 'cancelled' where id = ch.id;
end;
$$;

-- Encarregado: mensalidades e dados bancários (só empresas com a funcionalidade ativa)
create function public.get_my_payments()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'companies', coalesce((
      select jsonb_agg(jsonb_build_object(
        'company_id', c.id, 'company_name', c.name,
        'bank_name', ps.bank_name, 'account_holder', ps.account_holder, 'iban', ps.iban,
        'mcx_express_phone', ps.mcx_express_phone, 'instructions', ps.instructions))
      from public.companies c
      join public.company_payment_settings ps on ps.company_id = c.id
      where c.id in (select public.my_guardian_company_ids())
        and public.company_has_feature(c.id, 'parent_payments')), '[]'::jsonb),
    'charges', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ch.id, 'company_id', ch.company_id, 'student_id', ch.student_id,
        'student_name', s.full_name, 'period', ch.period, 'period_label', public.month_name_pt(ch.period),
        'amount_kz', ch.amount_kz, 'due_date', ch.due_date, 'status', ch.status,
        'payment_reference', ch.payment_reference, 'rejection_note', ch.rejection_note, 'paid_at', ch.paid_at)
        order by ch.period desc, s.full_name)
      from public.tuition_charges ch
      join public.students s on s.id = ch.student_id
      join public.student_guardians sg on sg.student_id = ch.student_id and sg.guardian_id = auth.uid()
      where ch.status <> 'cancelled' and public.company_has_feature(ch.company_id, 'parent_payments')
        and ch.period > public.luanda_today() - interval '12 months'), '[]'::jsonb)
  )
$$;

-- Mensalidades criadas automaticamente no dia 1 de cada mês às 05:10 (Luanda).
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kandokids-monthly-charges', '10 4 1 * *', 'select public.generate_monthly_charges()');
  end if;
exception when others then
  raise notice 'Agendamento das mensalidades indisponível (%).', sqlerrm;
end $$;

-- Painel da plataforma: estado dos pagamentos na app e limite de viaturas por empresa.
create or replace function public.platform_companies()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'nif', c.nif, 'city', c.city,
      'plan', c.plan, 'license_status', c.license_status, 'license_expires_at', c.license_expires_at,
      'suspended_reason', c.suspended_reason, 'created_at', c.created_at,
      'parent_payments', public.company_has_feature(c.id, 'parent_payments'),
      'max_vehicles', (select l.max_vehicles from public.company_limits(c.id) l),
      'vehicles', (select count(*) from public.vehicles v where v.company_id = c.id and v.active),
      'students', (select count(*) from public.students s where s.company_id = c.id and s.active),
      'guardians', (select count(distinct sg.guardian_id) from public.student_guardians sg join public.students s on s.id = sg.student_id where s.company_id = c.id),
      'staff', (select count(*) from public.profiles p where p.company_id = c.id),
      'trips_7d', (select count(*) from public.trips t where t.company_id = c.id and t.status = 'completed' and t.service_date > public.luanda_today() - 7),
      'last_activity', (select max(u.last_sign_in_at) from public.profiles p join auth.users u on u.id = p.id where p.company_id = c.id),
      'admin', (select jsonb_build_object('full_name', p.full_name, 'phone', p.phone, 'email', u.email)
                from public.profiles p join auth.users u on u.id = p.id
                where p.company_id = c.id and p.role = 'company_admin' order by p.created_at limit 1)
    ) order by c.created_at desc)
    from public.companies c), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.vehicle_limit_requests, public.company_payment_settings, public.tuition_charges to authenticated;

revoke execute on function public.vehicle_guard() from public, anon, authenticated;
revoke execute on function
  public.normalize_plate(text), public.request_vehicle_removal(uuid, text),
  public.platform_resolve_vehicle_removal(uuid, boolean, text), public.request_more_vehicles(int, text),
  public.platform_resolve_vehicle_limit(uuid, boolean, int, text), public.platform_set_feature(uuid, text, boolean),
  public.month_name_pt(date), public.generate_monthly_charges(uuid, date), public.report_tuition_payment(uuid, text, text),
  public.confirm_tuition_payment(uuid, boolean, text), public.cancel_tuition_charge(uuid), public.get_my_payments()
  from public, anon;
grant execute on function
  public.normalize_plate(text), public.request_vehicle_removal(uuid, text),
  public.platform_resolve_vehicle_removal(uuid, boolean, text), public.request_more_vehicles(int, text),
  public.platform_resolve_vehicle_limit(uuid, boolean, int, text), public.platform_set_feature(uuid, text, boolean),
  public.month_name_pt(date), public.generate_monthly_charges(uuid, date), public.report_tuition_payment(uuid, text, text),
  public.confirm_tuition_payment(uuid, boolean, text), public.cancel_tuition_charge(uuid), public.get_my_payments()
  to authenticated, service_role;
