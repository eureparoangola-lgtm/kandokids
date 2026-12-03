-- Simula o mínimo do Supabase (auth, papéis, extensões) para testar as migrações
-- num PostgreSQL normal. NÃO correr em produção.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth;
create schema extensions;
create table auth.users (
  instance_id uuid, id uuid primary key default gen_random_uuid(),
  aud text, role text, email text, phone text, encrypted_password text,
  email_confirmed_at timestamptz, raw_app_meta_data jsonb default '{}',
  raw_user_meta_data jsonb default '{}', created_at timestamptz, updated_at timestamptz, last_sign_in_at timestamptz,
  confirmation_token text, recovery_token text, email_change_token_new text, email_change text
);
create table auth.identities (
  id uuid primary key, user_id uuid references auth.users(id), provider_id text,
  identity_data jsonb, provider text, last_sign_in_at timestamptz,
  created_at timestamptz, updated_at timestamptz
);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
-- Como nos projetos Supabase recentes: sem acesso automático às tabelas (ver migração _grants).
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- pg_net simulado: guarda os pedidos em net._requests (os testes verificam-nos;
-- na stack de testes, scripts/test-stack/net-relay.mjs entrega-os de verdade).
create schema if not exists net;
create table if not exists net._requests (id bigserial primary key, url text, body jsonb, headers jsonb, created_at timestamptz default now(), sent_at timestamptz);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net._requests (url, body, headers) values (url, body, headers) returning id $$;
grant usage on schema net to anon, authenticated, service_role;
