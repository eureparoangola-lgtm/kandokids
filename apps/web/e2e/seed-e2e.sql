-- Extra test data for the end-to-end tests (applied after supabase/seed.sql).
insert into public.guardian_addons (company_id, guardian_id, feature_key, amount_kz, payment_method) values
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000b1', 'sms_alerts', 1500, 'multicaixa_express'),
  ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-0000000000b2', 'speeding_alerts', 1000, 'referencia');
update public.trips set status = 'in_progress', started_at = now()
where id = '66666666-0000-0000-0000-000000000001';

-- Pagamentos na app (ativados pela Kandokids) e uma mensalidade a confirmar
select public.platform_set_feature('11111111-1111-1111-1111-111111111111', 'parent_payments', true)
from (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true)) x;
insert into public.company_payment_settings (company_id, bank_name, account_holder, iban, mcx_express_phone, monthly_fee_kz, due_day)
values ('11111111-1111-1111-1111-111111111111', 'BAI', 'Kianda Transportes, Lda', 'AO06 0040 0000 1234 5678 1019 0', '923000000', 25000, 10);
insert into public.tuition_charges (company_id, student_id, period, amount_kz, due_date, status, payment_method, payment_reference, reported_at)
values ('11111111-1111-1111-1111-111111111111', '44444444-0000-0000-0000-000000000001',
        date_trunc('month', public.luanda_today())::date, 25000, date_trunc('month', public.luanda_today())::date + 9,
        'reported', 'transferencia', 'TRF-E2E-001', now());

-- Uma viatura com remoção pendente
insert into public.vehicles (company_id, plate, nickname, status, removal_reason, removal_requested_at)
values ('11111111-1111-1111-1111-111111111111', 'LD-77-77-RR', 'Carrinha Velha', 'removal_pending', 'Vendida', now());
