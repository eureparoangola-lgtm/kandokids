-- Dados extra para os testes da app (aplicados depois de supabase/seed.sql).
select public.platform_set_feature('11111111-1111-1111-1111-111111111111', 'parent_payments', true)
from (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true)) x;
insert into public.company_payment_settings (company_id, bank_name, account_holder, iban, mcx_express_phone, monthly_fee_kz, due_day)
values ('11111111-1111-1111-1111-111111111111', 'BAI', 'Kianda Transportes, Lda', 'AO06 0040 0000 1234 5678 1019 0', '923000000', 25000, 10);
update public.students set monthly_fee_kz = 30000 where id = '44444444-0000-0000-0000-000000000001';
select set_config('request.jwt.claim.sub', '', true);
select public.generate_monthly_charges();

-- Transportes Lunda: Pro terminou ontem; o Tomás vai na viatura que não é a principal
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b4', 'authenticated', 'authenticated',
        'lucia@exemplo.ao', extensions.crypt('kandokids123', extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', '{"full_name":"Lúcia Lunda"}', now(), now(), '', '', '', '');
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b4', '00000000-0000-0000-0000-0000000000b4',
        '{"sub":"00000000-0000-0000-0000-0000000000b4","email":"lucia@exemplo.ao"}', 'email', now(), now(), now());
insert into public.companies (id, name, phone, plan, license_status, license_expires_at)
values ('22222222-2222-2222-2222-222222222222', 'Transportes Lunda', '+244925000000', 'pro', 'active', public.luanda_today() + 30);
insert into public.vehicles (id, company_id, plate, nickname) values
  ('33333333-2222-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'LD-31-31-LU', 'Hiace Lunda');
insert into public.vehicles (id, company_id, plate, nickname) values
  ('33333333-2222-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'LD-32-32-LU', 'Coaster Lunda');
insert into public.students (id, company_id, full_name, grade) values
  ('44444444-2222-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tomás Lunda', '1ª classe');
insert into public.student_guardians (student_id, guardian_id, relationship, is_primary) values
  ('44444444-2222-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000b4', 'Mãe', true);
insert into public.routes (id, company_id, name, direction, default_vehicle_id) values
  ('55555555-2222-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Manhã', 'to_school', '33333333-2222-0000-0000-000000000002');
insert into public.route_stops (route_id, student_id, position) values
  ('55555555-2222-0000-0000-000000000001', '44444444-2222-0000-0000-000000000001', 1);
update public.companies set license_expires_at = public.luanda_today() - 1 where id = '22222222-2222-2222-2222-222222222222';
select public.notify_pro_expiring();

-- Notificações push configuradas (chaves de teste) para mostrar o convite "Receba avisos no telemóvel"
select public.platform_configure_push('BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U', 'test-private', 'mailto:teste@kandokids.local', 'http://localhost:3000/api/push/send')
from (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true)) x;

-- Rápido Transportes: "Assumir viagens na app" ativo. A Sílvia faltou; o Hugo assume a viagem dela.
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email,
       extensions.crypt('kandokids123', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', u.name), now(), now(), '', '', '', ''
from (values ('00000000-0000-0000-0000-0000000000c1', 'silvia@rapido.ao', 'Sílvia Rápido'),
             ('00000000-0000-0000-0000-0000000000c2', 'hugo@rapido.ao', 'Hugo Rápido')) u(id, email, name);
insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select id, id, id::text, jsonb_build_object('sub', id::text, 'email', email), 'email', now(), now(), now()
from auth.users where email like '%@rapido.ao';
insert into public.companies (id, name, phone, plan, license_status, license_expires_at)
values ('33333333-3333-3333-3333-333333333333', 'Rápido Transportes', '+244926000000', 'pro', 'active', public.luanda_today() + 30);
update public.profiles set company_id = '33333333-3333-3333-3333-333333333333', role = 'assistant'
where id in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2');
insert into public.company_features (company_id, feature_key, mode)
values ('33333333-3333-3333-3333-333333333333', 'crew_takeover', 'included')
on conflict (company_id, feature_key) do update set mode = excluded.mode;
insert into public.vehicles (id, company_id, plate, nickname) values
  ('33333333-3333-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'LD-41-41-RP', 'Hiace Rápida');
insert into public.routes (id, company_id, name, direction, scheduled_time, default_vehicle_id, default_assistant_id) values
  ('55555555-3333-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Viana → Escola', 'to_school', '06:50',
   '33333333-3333-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1');
insert into public.trips (id, company_id, route_id, vehicle_id, assistant_id, direction, service_date) values
  ('66666666-3333-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', '55555555-3333-0000-0000-000000000001',
   '33333333-3333-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000c1', 'to_school', public.luanda_today());
