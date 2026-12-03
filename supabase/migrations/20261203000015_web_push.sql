-- =============================================================================
-- Kandokids — notificações no ecrã do telemóvel (Web Push)
--
-- Cada notificação criada na base de dados é enviada também como notificação
-- "push" para os telemóveis do destinatário que a ativaram (app web / ecrã principal).
-- A base de dados entrega-a ao site Kandokids (pg_net → /api/push/send), que a
-- assina com as chaves VAPID e a envia ao serviço de push do telemóvel.
-- As chaves são criadas no painel da Kandokids (Definições → Ativar notificações).
-- =============================================================================

do $$
begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net indisponível (%): as notificações push não serão enviadas a partir daqui.', sqlerrm;
end $$;

-- Configuração (uma linha). Sem políticas RLS: só as funções da base de dados a leem.
create table public.push_config (
  id             boolean primary key default true check (id),
  vapid_public   text not null,
  vapid_private  text not null,
  vapid_subject  text not null,
  dispatch_url   text not null,
  app_base       text not null default '/app',
  private_hash   text not null,
  updated_at     timestamptz not null default now()
);
alter table public.push_config enable row level security;

create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  user_agent    text,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);
create index on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "ver os meus dispositivos" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());
create policy "apagar os meus dispositivos" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid());
grant select, delete on public.push_subscriptions to authenticated;

-- Equipa Kandokids: guardar as chaves geradas no painel.
create function public.platform_configure_push(p_public text, p_private text, p_subject text, p_dispatch_url text, p_app_base text default '/app')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissão.';
  end if;
  if p_dispatch_url !~ '^https?://' then
    raise exception 'Endereço de envio inválido.';
  end if;
  insert into public.push_config (id, vapid_public, vapid_private, vapid_subject, dispatch_url, app_base, private_hash, updated_at)
  values (true, p_public, p_private, p_subject, p_dispatch_url, coalesce(p_app_base, '/app'),
          encode(extensions.digest(p_private, 'sha256'), 'hex'), now())
  on conflict (id) do update set vapid_public = excluded.vapid_public, vapid_private = excluded.vapid_private,
    vapid_subject = excluded.vapid_subject, dispatch_url = excluded.dispatch_url, app_base = excluded.app_base,
    private_hash = excluded.private_hash, updated_at = now();
  -- Chaves novas invalidam as subscrições antigas.
  delete from public.push_subscriptions;
end;
$$;

create function public.platform_push_status()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select case when public.is_platform_admin() then jsonb_build_object(
    'configured', exists (select 1 from public.push_config),
    'dispatch_url', (select dispatch_url from public.push_config),
    'updated_at', (select updated_at from public.push_config),
    'devices', (select count(*) from public.push_subscriptions),
    'users', (select count(distinct user_id) from public.push_subscriptions)) end
$$;

-- Chave pública (é pública por natureza: o telemóvel precisa dela para subscrever).
create function public.get_push_public_key()
returns text
language sql stable security definer set search_path = ''
as $$ select vapid_public from public.push_config $$;

-- Guardar / remover o dispositivo do utilizador atual.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Inicie sessão.';
  end if;
  if p_endpoint !~ '^https://' and p_endpoint !~ '^http://(127\.0\.0\.1|localhost)' then
    raise exception 'Subscrição inválida.';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update set user_id = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
    user_agent = excluded.user_agent, last_seen_at = now();
end;
$$;

create function public.remove_push_subscription(p_endpoint text)
returns void
language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid() $$;

-- O site avisa quando um dispositivo deixou de existir (prova: hash da chave privada).
create function public.push_subscription_gone(p_endpoint text, p_proof text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.push_config where private_hash = p_proof) then
    return false;
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  return true;
end;
$$;

-- Ecrã que a notificação abre ao tocar.
create function public.notification_url(p_type text, p_data jsonb, p_role public.app_role)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_data ? 'conversation_id' then '/conversa/' || (p_data ->> 'conversation_id')
    when p_type like 'tuition_%' then '/encarregado/pagamentos'
    when p_type in ('addon_activated', 'addons_extended') then '/encarregado/extras'
    when p_role in ('assistant', 'driver') and p_data ? 'trip_id' then '/assistente/viagem/' || (p_data ->> 'trip_id')
    when p_role in ('assistant', 'driver') then '/assistente'
    when p_data ? 'student_id' then '/encarregado/aluno/' || (p_data ->> 'student_id')
    else '/encarregado/notificacoes'
  end
$$;

-- Cada notificação nova → push para os dispositivos do destinatário.
create function public.on_notification_push()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  cfg public.push_config;
  subs jsonb;
  v_role public.app_role;
begin
  select * into cfg from public.push_config;
  if cfg.id is null or to_regproc('net.http_post') is null then
    return null;
  end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', jsonb_build_object('p256dh', p256dh, 'auth', auth)))
  into subs from public.push_subscriptions where user_id = new.recipient_id;
  if subs is null then
    return null;
  end if;
  select role into v_role from public.profiles where id = new.recipient_id;

  begin
    perform net.http_post(
      url := cfg.dispatch_url,
      body := jsonb_build_object(
        'vapid', jsonb_build_object('publicKey', cfg.vapid_public, 'privateKey', cfg.vapid_private, 'subject', cfg.vapid_subject),
        'subscriptions', subs,
        'payload', jsonb_build_object(
          'title', new.title, 'body', new.body, 'tag', new.type || ':' || coalesce(new.data ->> 'student_id', new.id::text),
          'url', cfg.app_base || public.notification_url(new.type, new.data, v_role),
          'urgent', new.type in ('incident_sos', 'pin_failed', 'child_left_on_board', 'speeding'))),
      headers := '{"Content-Type": "application/json"}'::jsonb);
  exception when others then
    raise notice 'Envio push falhou: %', sqlerrm;  -- nunca impede a notificação na app
  end;
  return null;
end;
$$;

create trigger notifications_push after insert on public.notifications
  for each row execute function public.on_notification_push();

revoke execute on function public.on_notification_push() from public, anon, authenticated;
revoke execute on function public.platform_configure_push(text, text, text, text, text), public.platform_push_status(),
  public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text), public.notification_url(text, jsonb, public.app_role)
  from public, anon;
grant execute on function public.platform_configure_push(text, text, text, text, text), public.platform_push_status(),
  public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text), public.notification_url(text, jsonb, public.app_role)
  to authenticated, service_role;
-- Chamadas pelo site sem sessão (chave pública; remoção de dispositivos com prova).
grant execute on function public.get_push_public_key(), public.push_subscription_gone(text, text) to anon, authenticated, service_role;
