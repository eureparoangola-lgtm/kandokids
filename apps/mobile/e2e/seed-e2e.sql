-- Dados extra para os testes da app (aplicados depois de supabase/seed.sql).
select public.platform_set_feature('11111111-1111-1111-1111-111111111111', 'parent_payments', true)
from (select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true)) x;
insert into public.company_payment_settings (company_id, bank_name, account_holder, iban, mcx_express_phone, monthly_fee_kz, due_day)
values ('11111111-1111-1111-1111-111111111111', 'BAI', 'Kianda Transportes, Lda', 'AO06 0040 0000 1234 5678 1019 0', '923000000', 25000, 10);
update public.students set monthly_fee_kz = 30000 where id = '44444444-0000-0000-0000-000000000001';
select set_config('request.jwt.claim.sub', '', true);
select public.generate_monthly_charges();
