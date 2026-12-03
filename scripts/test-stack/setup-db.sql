-- Roles and schemas that the Supabase Postgres image normally provides.
-- Used by the end-to-end test stack (plain Postgres + GoTrue + PostgREST).
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
do $$ begin create role authenticator login noinherit password 'postgres'; exception when duplicate_object then null; end $$;
do $$ begin create role supabase_auth_admin login createrole superuser password 'postgres'; exception when duplicate_object then null; end $$;
grant anon, authenticated, service_role to authenticator;
create schema auth authorization supabase_auth_admin;
create schema extensions;
grant usage on schema public, extensions, auth to anon, authenticated, service_role;
-- Como nos projetos Supabase recentes: sem acesso automático às tabelas (ver migração _grants).
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
alter role supabase_auth_admin set search_path = auth;

-- pg_net simulado: guarda os pedidos em net._requests (os testes verificam-nos;
-- na stack de testes, scripts/test-stack/net-relay.mjs entrega-os de verdade).
create schema if not exists net;
create table if not exists net._requests (id bigserial primary key, url text, body jsonb, headers jsonb, created_at timestamptz default now(), sent_at timestamptz);
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
returns bigint language sql as $$ insert into net._requests (url, body, headers) values (url, body, headers) returning id $$;
grant usage on schema net to anon, authenticated, service_role;
