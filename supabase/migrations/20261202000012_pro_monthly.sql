-- =============================================================================
-- Kandokids — plano Pro mensal (475 000 Kz / mês)
-- Renovação mês a mês pela Kandokids e avisos antes de o mês pago terminar.
-- Sem renovação, a empresa volta aos limites do plano gratuito (sem perder dados).
-- =============================================================================

-- Acrescenta N meses ao plano Pro (a partir do fim do mês pago ou de hoje, se já terminou).
create function public.platform_extend_pro(p_company_id uuid, p_months int default 1)
returns date
language plpgsql security definer set search_path = ''
as $$
declare
  v_until date;
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  if p_months not between 1 and 12 then
    raise exception 'Número de meses inválido.';
  end if;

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
  return v_until;
end;
$$;

-- Avisos diários: 5 dias e 1 dia antes do fim (empresa) e no último dia (Kandokids).
create function public.notify_pro_expiring()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int := 0;
  v_rows int;
  v_today date := public.luanda_today();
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
  return v_count + v_rows;
end;
$$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('kandokids-pro-expiring', '20 6 * * *', 'select public.notify_pro_expiring()');
  end if;
exception when others then
  raise notice 'Agendamento dos avisos do plano Pro indisponível (%).', sqlerrm;
end $$;

update public.platform_settings set value = '475000' where key = 'pro_price_kz' and value = '';

revoke execute on function public.platform_extend_pro(uuid, int), public.notify_pro_expiring() from public, anon;
grant execute on function public.platform_extend_pro(uuid, int), public.notify_pro_expiring() to authenticated, service_role;
