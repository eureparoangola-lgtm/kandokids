-- =============================================================================
-- Kandokids — testes de cenário (correr com tests/run.sh)
-- Cada bloco atua como um utilizador real, com RLS ativo.
-- =============================================================================
\set ON_ERROR_STOP 1
\set QUIET 1

\set plataforma '00000000-0000-0000-0000-000000000001'
\set admin      '00000000-0000-0000-0000-0000000000a1'
\set teresa     '00000000-0000-0000-0000-0000000000a2'
\set esperanca  '00000000-0000-0000-0000-0000000000a4'
\set joana      '00000000-0000-0000-0000-0000000000b1'
\set paulo      '00000000-0000-0000-0000-0000000000b2'
\set empresa    '11111111-1111-1111-1111-111111111111'
\set viagem1    '66666666-0000-0000-0000-000000000001'
\set viagem2    '66666666-0000-0000-0000-000000000002'
\set viagem3    '66666666-0000-0000-0000-000000000003'
\set ana        '44444444-0000-0000-0000-000000000001'
\set miguel     '44444444-0000-0000-0000-000000000002'
\set rita       '44444444-0000-0000-0000-000000000003'

-- Auxiliares de teste
create function public._expect_error(p_sql text, p_pattern text)
returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'FALHOU: esperava erro "%" em: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'FALHOU:%' then raise; end if;
  if sqlerrm not ilike p_pattern then
    raise exception 'FALHOU: erro diferente. Esperado "%", obtido "%"', p_pattern, sqlerrm;
  end if;
end $$;
grant execute on function public._expect_error(text, text) to authenticated, anon;

create function public._ts(p_trip uuid, p_student uuid) returns uuid
language sql security definer as $$ select id from public.trip_students where trip_id = p_trip and student_id = p_student $$;
grant execute on function public._ts(uuid, uuid) to authenticated;

create function public._ok(p_msg text) returns void language plpgsql as $$
begin raise notice '  ✔ %', p_msg; end $$;
grant execute on function public._ok(text) to authenticated, anon;
set client_min_messages = notice;

-- -----------------------------------------------------------------------------
\echo '1. Encarregados só veem os seus filhos'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  assert (select count(*) from public.students) = 2, 'Joana devia ver 2 alunos';
  assert not exists (select 1 from public.students where full_name like 'Rita%'), 'Joana não pode ver a Rita';
  assert (select count(*) from public.sms_outbox) = 0;
  assert (select count(*) from public.guardian_invites) = 0;
  perform public._ok('Joana vê apenas Ana e Miguel');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '2. Painel da empresa: ativar/desativar funcionalidades (sem extras)'
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
update public.company_features set mode = 'included' where company_id = :'empresa' and feature_key = 'pickup_pin';
do $$ begin
  assert public.company_has_feature('11111111-1111-1111-1111-111111111111', 'pickup_pin'), 'PIN devia estar ativo';
  perform public._ok('Admin ativou o PIN de entrega');
  perform public._expect_error($q$update public.company_features set mode = 'addon'
     where company_id = '11111111-1111-1111-1111-111111111111' and feature_key = 'live_tracking'$q$, '%não pode ser vendida como extra%');
  perform public._ok('Localização não pode ser vendida como extra (regra do catálogo)');
  perform public._expect_error($q$update public.company_features set mode = 'off'
     where company_id = '11111111-1111-1111-1111-111111111111' and feature_key = 'sms_alerts'$q$, '%geridos pela Kandokids%');
  perform public._expect_error($q$update public.company_features set mode = 'addon'
     where company_id = '11111111-1111-1111-1111-111111111111' and feature_key = 'proximity_alert'$q$, '%geridos pela Kandokids%');
  perform public._ok('A empresa não pode mexer nos extras pagos pelos pais (são da Kandokids)');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
do $$ declare n int; begin
  update public.company_features set mode = 'off' where feature_key = 'sos_button';
  get diagnostics n = row_count;
  assert n = 0, 'Assistente não pode alterar funcionalidades';
  perform public._ok('Assistente não consegue alterar funcionalidades');
end $$;
reset role;

-- Bloqueio pela plataforma
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
update public.company_features set locked_by_platform = true where company_id = :'empresa' and feature_key = 'trip_feedback';
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$update public.company_features set mode = 'off'
     where company_id = '11111111-1111-1111-1111-111111111111' and feature_key = 'trip_feedback'$q$, '%gerida pela Kandokids%');
  perform public._ok('Funcionalidade bloqueada pela Kandokids não pode ser alterada pela empresa');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '3. Escalada de privilégios bloqueada'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$update public.profiles set role = 'platform_admin' where id = auth.uid()$q$, '%Sem permissão%');
  perform public._expect_error($q$update public.profiles set role = 'company_admin', company_id = '11111111-1111-1111-1111-111111111111' where id = auth.uid()$q$, '%Sem permissão%');
  perform public._ok('Encarregado não se pode promover');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '4. Extras pagos à Kandokids: SMS'
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
update public.features set addon_price_kz = 2000 where key = 'sms_alerts';
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
select public.request_addon('sms_alerts');
do $$ begin
  assert (select active from public.get_my_extras() where feature_key = 'sms_alerts') = false;
  assert (select price_kz from public.get_my_extras() where feature_key = 'sms_alerts') = 2000;
  assert (select status from public.get_my_extras() where feature_key = 'sms_alerts') = 'pending_payment';
  assert exists (select 1 from public.platform_settings where key = 'payment_instructions'), 'Encarregado lê as instruções de pagamento';
  perform public._ok('Joana pediu SMS à Kandokids (2000 Kz, pendente)');
end $$;
reset role;
do $$ begin
  assert exists (select 1 from public.notifications where type = 'addon_requested' and recipient_id = '00000000-0000-0000-0000-000000000001');
  assert not exists (select 1 from public.notifications where type = 'addon_requested' and recipient_id = '00000000-0000-0000-0000-0000000000a1');
  perform public._ok('O pedido vai para a Kandokids, não para a empresa');
end $$;

select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  assert (select count(*) from public.guardian_addons) = 0, 'A empresa não vê os extras dos pais';
  perform public._expect_error($q$select public.activate_addon((select id from public.guardian_addons limit 1))$q$, '%Sem permissão%');
  perform public._ok('A empresa não vê nem ativa extras');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.activate_addon((select id from public.guardian_addons where feature_key = 'sms_alerts'), 3, 'MCX-998877');
do $$ begin
  assert public.guardian_has_feature('00000000-0000-0000-0000-0000000000b1', '11111111-1111-1111-1111-111111111111', 'sms_alerts');
  assert not public.guardian_has_feature('00000000-0000-0000-0000-0000000000b2', '11111111-1111-1111-1111-111111111111', 'sms_alerts');
  assert (select amount_kz from public.guardian_addons where feature_key = 'sms_alerts') = 6000;
  perform public._ok('Kandokids confirmou o pagamento: SMS ativo 3 meses para a Joana (6000 Kz); Paulo não tem');
end $$;
-- Paulo tem o extra de alertas de velocidade
insert into public.guardian_addons (guardian_id, feature_key, status, starts_on, ends_on, amount_kz)
values (:'paulo', 'speeding_alerts', 'active', current_date, current_date + 30, 1000);
reset role;


-- -----------------------------------------------------------------------------
\echo '5. "Não vai hoje" + início da viagem'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
insert into public.absences (student_id, service_date, direction, reason, created_by)
values (:'miguel', public.luanda_today(), 'to_school', 'Consulta médica', auth.uid());
do $$ begin
  perform public._expect_error($q$insert into public.absences (student_id, service_date, created_by)
     values ('44444444-0000-0000-0000-000000000003', public.luanda_today(), auth.uid())$q$, '%row-level security%');
  perform public._ok('Joana marcou ausência do Miguel; não consegue marcar a Rita');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
select public.start_trip(:'viagem1');
do $$ begin
  assert (select status from public.trip_students where id = public._ts('66666666-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000002')) = 'absent';
  perform public._ok('Viagem iniciada; Miguel marcado ausente automaticamente');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '6. Localização: privacidade'
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng, speed_kmh)
values (:'viagem1', '33333333-0000-0000-0000-000000000001', -8.9700, 13.2600, 40);
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  assert (select count(*) from public.vehicle_positions) = 1, 'Joana devia ver a viatura';
  perform public._ok('Joana vê a viatura da Ana em tempo real');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'esperanca', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng)
     values ('66666666-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 0, 0)$q$, '%row-level security%');
  perform public._ok('Assistente de outra viatura não pode enviar posições desta viagem');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '7. Aviso de aproximação'
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng, speed_kmh)
values (:'viagem1', '33333333-0000-0000-0000-000000000001', -8.9900, 13.2690, 35);  -- ~700 m da casa da Ana
reset role;
do $$ begin
  assert exists (select 1 from public.notifications where type = 'proximity' and recipient_id = '00000000-0000-0000-0000-0000000000b1');
  assert not exists (select 1 from public.notifications where type = 'proximity' and recipient_id = '00000000-0000-0000-0000-0000000000b2');
  perform public._ok('Joana recebeu "a viatura está a chegar"; Paulo ainda não');
end $$;

-- -----------------------------------------------------------------------------
\echo '8. Recolha: QR, notificações e SMS'
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
select public.checkin_by_token(:'viagem1', 'demo-ana', -8.996, 13.270);
do $$ begin
  perform public._expect_error($q$select public.checkin_by_token('66666666-0000-0000-0000-000000000001', 'demo-kiame')$q$, '%Deve ir na viatura Carrinha Branca%');
  perform public._ok('QR da Ana aceite; QR do Kiame recusado (viatura errada) com indicação da viatura certa');
end $$;
select public.record_pickup(public._ts(:'viagem1', :'rita'), 'manual', -8.955, 13.240);
reset role;
do $$ begin
  assert (select count(*) from public.sms_outbox where recipient_id = '00000000-0000-0000-0000-0000000000b1') = 1, 'Joana (extra SMS) devia ter 1 SMS';
  assert (select count(*) from public.sms_outbox where recipient_id = '00000000-0000-0000-0000-0000000000b2') = 0, 'Paulo (sem extra) não recebe SMS';
  assert exists (select 1 from public.notifications where type = 'picked_up' and recipient_id = '00000000-0000-0000-0000-0000000000b2');
  perform public._ok('Notificação na app para ambos; SMS só para quem pagou o extra');
end $$;
select public._ok('SMS → ' || phone || ': ' || body) from public.sms_outbox;

-- -----------------------------------------------------------------------------
\echo '9. Excesso de velocidade'
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng, speed_kmh)
values (:'viagem1', '33333333-0000-0000-0000-000000000001', -8.96, 13.25, 92);
insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng, speed_kmh)
values (:'viagem1', '33333333-0000-0000-0000-000000000001', -8.95, 13.24, 95);
reset role;
do $$ begin
  assert (select count(*) from public.incidents where type = 'speeding') = 1, 'Um incidente (limite de 5 min)';
  assert exists (select 1 from public.notifications where type = 'speeding' and recipient_id = '00000000-0000-0000-0000-0000000000b2');
  assert not exists (select 1 from public.notifications where type = 'speeding' and recipient_id = '00000000-0000-0000-0000-0000000000b1');
  assert exists (select 1 from public.notifications where type = 'speeding' and recipient_id = '00000000-0000-0000-0000-0000000000a1');
  perform public._ok('Paulo (extra) e a gestão alertados; Joana (sem extra) não');
end $$;

-- -----------------------------------------------------------------------------
\echo '9b. GPS sem rede: posições enviadas mais tarde'
begin;  -- desfeito no fim, para não alterar os testes seguintes
delete from public.incidents where type = 'speeding';
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
-- 10 min sem rede: as posições chegam agora, com a hora em que foram registadas
insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng, speed_kmh, recorded_at) values
  (:'viagem1', '33333333-0000-0000-0000-000000000001', -8.951, 13.241, 130, now() - interval '10 minutes'),
  (:'viagem1', '33333333-0000-0000-0000-000000000001', -8.952, 13.242, 40,  now() + interval '1 hour');
do $$ begin
  perform public._expect_error($q$insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng, recorded_at)
     values ('66666666-0000-0000-0000-000000000001', '33333333-0000-0000-0000-000000000001', 0, 0, now() - interval '13 hours')$q$, '%demasiado antiga%');
end $$;
reset role;
do $$ begin
  assert exists (select 1 from public.vehicle_positions where speed_kmh = 130 and recorded_at < now() - interval '9 minutes'),
    'A posição atrasada guarda a hora real';
  assert (select recorded_at from public.vehicle_positions where lat = -8.952) <= now() + interval '1 second', 'Hora no futuro corrigida';
  assert not exists (select 1 from public.incidents where type = 'speeding'), 'Posição atrasada não gera alerta';
  assert (public.get_trip_live('66666666-0000-0000-0000-000000000001') -> 'position' ->> 'lat')::float = -8.952, 'O mapa mostra a posição mais recente';
  perform public._ok('Posições sem rede: guardam a hora real, aparecem no histórico e não geram alertas fora de tempo');
end $$;
rollback;

-- -----------------------------------------------------------------------------
\echo '10. Mudança de viatura'
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.transfer_student(public._ts('66666666-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000003'), '66666666-0000-0000-0000-000000000002')$q$, '%Apenas a gestão%');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
select public.start_trip(:'viagem2');
select public.transfer_student(public._ts(:'viagem1', :'rita'), :'viagem2', 'Autocarro Azul com avaria');
do $$ begin
  assert (select status from public.trip_students where id = public._ts('66666666-0000-0000-0000-000000000002', '44444444-0000-0000-0000-000000000003')) = 'on_board';
  assert (select status from public.trip_students where id = public._ts('66666666-0000-0000-0000-000000000001', '44444444-0000-0000-0000-000000000003')) = 'transferred';
  perform public._ok('Rita passou para a Carrinha Branca, continua a bordo');
end $$;
reset role;
select public._ok('Notificação → Paulo: ' || body) from public.notifications where type = 'vehicle_changed';

-- -----------------------------------------------------------------------------
\echo '11. Terminar viagem com criança a bordo'
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.end_trip('66666666-0000-0000-0000-000000000001', true)$q$, '%Ainda há crianças a bordo: Ana Neto%');
  perform public._ok('Bloqueado: a Ana ainda está a bordo');
end $$;
select public.record_dropoff(public._ts(:'viagem1', :'ana'));
do $$ begin
  perform public._expect_error($q$select public.end_trip('66666666-0000-0000-0000-000000000001', false)$q$, '%Confirme que verificou%');
end $$;
select public.end_trip(:'viagem1', true);
do $$ begin perform public._ok('Ana entregue na escola; viagem terminada após confirmar viatura vazia'); end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '12. Entrega em casa com PIN'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
select public.set_pickup_pin(:'ana', '4821');
do $$ begin
  perform public._expect_error($q$select public.set_pickup_pin('44444444-0000-0000-0000-000000000003', '1111')$q$, '%Apenas o encarregado%');
  assert public.has_pickup_pin('44444444-0000-0000-0000-000000000001');
  assert (select count(*) from public.student_pickup_pins) = 0, 'Hash do PIN nunca visível';
  perform public._ok('Joana definiu o PIN da Ana; o hash não é visível para ninguém');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
select public.start_trip(:'viagem3');
select public.record_pickup(public._ts(:'viagem3', :'ana'));
do $$ declare r public.trip_students; begin
  perform public._expect_error($q$select public.record_dropoff(public._ts('66666666-0000-0000-0000-000000000003','44444444-0000-0000-0000-000000000001'), 'guardian', p_handed_to_name => 'Alguém')$q$, '%só pode ser entregue com o PIN%');
  r := public.record_dropoff(public._ts('66666666-0000-0000-0000-000000000003', '44444444-0000-0000-0000-000000000001'), 'pin', '0000');
  assert r.id is null, 'PIN errado devolve null';
  r := public.record_dropoff(public._ts('66666666-0000-0000-0000-000000000003', '44444444-0000-0000-0000-000000000001'), 'pin', '4821', p_handed_to_name => 'Avó Luísa');
  assert r.status = 'delivered' and r.handover_method = 'pin';
  perform public._ok('PIN errado recusado; PIN certo → entregue');
end $$;
reset role;
select public._ok('Notificação → Joana: ' || body) from public.notifications
where recipient_id = :'joana' and type = 'delivered' order by created_at desc limit 1;

-- -----------------------------------------------------------------------------
\echo '13. Mensagens com a viatura'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
select public.open_vehicle_conversation(:'ana') as conversa \gset
insert into public.messages (conversation_id, sender_id, body)
values (:'conversa', auth.uid(), 'Bom dia! Hoje a Ana sai mais cedo, às 12h.');
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
update public.company_features set mode = 'off' where company_id = :'empresa' and feature_key = 'vehicle_chat';
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.open_vehicle_conversation('44444444-0000-0000-0000-000000000001')$q$, '%não estão ativas%');
  perform public._ok('Mensagem enviada; após o admin desligar o chat, deixa de ser possível');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '14. API da app: painel do encarregado, viagens do assistente, ausência tardia'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ declare d jsonb; ana jsonb; begin
  d := public.get_guardian_dashboard();
  assert jsonb_array_length(d) = 2, 'Joana tem 2 filhos';
  select x into ana from jsonb_array_elements(d) x where x ->> 'first_name' = 'Ana';
  assert (ana ->> 'has_pin')::boolean, 'Ana tem PIN';
  assert (ana -> 'features' ->> 'sms_alerts')::boolean, 'Joana tem extra SMS';
  assert not (ana -> 'features' ->> 'speeding_alerts')::boolean, 'Joana não tem alertas de velocidade';
  assert jsonb_array_length(ana -> 'trips') = 2, 'Ana tem 2 viagens hoje';
  assert exists (select 1 from jsonb_array_elements(ana -> 'trips') t where t ->> 'status' = 'delivered' and t -> 'vehicle' ->> 'plate' = 'LD-23-45-AB');
  perform public._ok('Painel da Joana: 2 filhos, viagens de hoje, PIN e extras corretos');
  assert public.get_trip_live('66666666-0000-0000-0000-000000000002') is null, 'Joana não vê a viatura da Rita';
  perform public._ok('Joana não consegue ver a localização de uma viatura sem filhos dela');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'esperanca', false); set role authenticated;
do $$ declare trips jsonb; m jsonb; begin
  trips := public.get_crew_trips();
  assert jsonb_array_length(trips) = 1 and trips -> 0 -> 'vehicle' ->> 'plate' = 'LD-67-89-CD', 'Esperança só vê a sua viatura';
  m := public.get_trip_manifest('66666666-0000-0000-0000-000000000002');
  assert jsonb_array_length(m -> 'students') = 2, 'Kiame + Rita (transferida)';
  assert (m -> 'features' ->> 'pickup_pin')::boolean;
  perform public._expect_error($q$select public.get_trip_manifest('00000000-0000-0000-0000-000000000000')$q$, '%Sem permissão%');
  perform public._ok('Esperança vê só a sua viagem e a lista com a Rita transferida');
end $$;
reset role;

-- Paulo marca que o Kiame não vai, com a viagem já em curso
select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
insert into public.absences (student_id, service_date, reason, created_by)
values ('44444444-0000-0000-0000-000000000004', public.luanda_today(), 'Doente', auth.uid());
reset role;
do $$ begin
  assert (select status from public.trip_students where id = public._ts('66666666-0000-0000-0000-000000000002', '44444444-0000-0000-0000-000000000004')) = 'absent';
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000a4' and type = 'student_absent');
  assert (select count(*) from public.notifications where type = 'student_absent' and body like 'Miguel%'
          and recipient_id = '00000000-0000-0000-0000-0000000000a2') = 1, 'Teresa (ida e regresso) recebe uma só notificação';
  perform public._ok('Ausência tardia: Kiame saiu da lista e a assistente foi avisada');
end $$;
select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
delete from public.absences where student_id = '44444444-0000-0000-0000-000000000004';
reset role;
do $$ begin
  assert (select status from public.trip_students where id = public._ts('66666666-0000-0000-0000-000000000002', '44444444-0000-0000-0000-000000000004')) = 'expected';
  perform public._ok('Ausência anulada: Kiame volta à lista');
end $$;

-- -----------------------------------------------------------------------------
\echo '15. Nova empresa no plano gratuito: registo, limites, importação, convites, viagens'
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c1', 'dono@novaempresa.ao', '{"full_name":"Carlos Bento"}'),
  ('00000000-0000-0000-0000-0000000000c2', 'assistente@novaempresa.ao', '{"full_name":"Lúcia Mendes"}'),
  ('00000000-0000-0000-0000-0000000000c3', 'pai@exemplo.ao', '{"full_name":"Pedro Gomes"}');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); set role authenticated;
select public.register_company('Bento Transportes', '+244924000000') as nova \gset
do $$ begin
  assert public.my_role() = 'company_admin', 'Dono passa a administrador';
  assert (select plan from public.companies where id = public.my_company_id()) = 'free';
  assert (select count(*) from public.company_features where company_id = public.my_company_id()) = (select count(*) from public.features), 'Funcionalidades criadas';
  perform public._expect_error($q$select public.register_company('Outra', '+244')$q$, '%já pertence a uma empresa%');
  perform public._ok('Carlos registou a empresa no plano gratuito e é administrador');
end $$;

insert into public.vehicles (company_id, plate, nickname) values (:'nova', 'LD-11-22-EF', 'Hiace Verde');
do $$ begin
  perform public._expect_error($q$insert into public.vehicles (company_id, plate) values (public.my_company_id(), 'LD-99-99-ZZ')$q$, '%plano gratuito inclui 1 viatura%');
  perform public._ok('Plano gratuito: 2.ª viatura recusada');
end $$;

insert into public.routes (company_id, name, direction, default_vehicle_id, weekdays)
select :'nova', 'Manhã', 'to_school', id, '{1,2,3,4,5,6,7}' from public.vehicles where plate = 'LD-11-22-EF';

select public.import_students(:'nova',
  (select jsonb_agg(jsonb_build_object('full_name', 'Aluno ' || i, 'grade', '4ª', 'school_name', 'Escola Primária Nova',
                                        'guardian_name', 'Pai ' || i, 'guardian_phone', '+244 931 000 ' || lpad(i::text, 3, '0')))
   from generate_series(1, 15) i),
  (select id from public.routes where company_id = :'nova')) as importados \gset
do $$ begin
  assert (select count(*) from public.students where company_id = public.my_company_id()) = 15;
  assert (select count(*) from public.schools where company_id = public.my_company_id()) = 1, 'Escola criada uma vez';
  assert (select count(*) from public.guardian_invites where company_id = public.my_company_id()) = 15;
  assert (select count(*) from public.route_stops rs join public.routes r on r.id = rs.route_id where r.company_id = public.my_company_id()) = 15;
  perform public._expect_error($q$select public.import_students(public.my_company_id(), '[{"full_name":"Aluno 16"}]')$q$, '%até 15 alunos%');
  perform public._ok('Importados 15 alunos com convites; o 16.º é recusado (plano gratuito)');
end $$;

insert into public.staff_invites (company_id, role, full_name, phone, created_by)
values (:'nova', 'assistant', 'Lúcia Mendes', '+244924000002', auth.uid());
select code as codigo_equipa from public.staff_invites where company_id = :'nova' \gset
select code as codigo_pai from public.guardian_invites where company_id = :'nova' and phone = '+244931000001' \gset
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false); set role authenticated;
select public.accept_invite(lower(:'codigo_equipa'));
do $$ begin
  assert public.my_role() = 'assistant';
  perform public._ok('Lúcia aceitou o convite e é assistente da Bento Transportes');
end $$;
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false); set role authenticated;
select public.accept_invite(:'codigo_pai');
do $$ begin
  assert public.my_role() = 'guardian';
  assert (select count(*) from public.students) = 1, 'Pedro vê só o seu filho';
  perform public._ok('Pedro aceitou o convite e vê o Aluno 1');
end $$;
reset role;

-- Viagens geradas a partir da rota (sem duplicar)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); set role authenticated;
update public.routes set default_assistant_id = '00000000-0000-0000-0000-0000000000c2' where company_id = :'nova';
do $$ declare n1 int; n2 int; begin
  n1 := public.generate_trips(public.my_company_id());
  n2 := public.generate_trips(public.my_company_id());
  assert n1 = 1 and n2 = 0, format('esperava 1 e 0, obtido %s e %s', n1, n2);
  assert (select count(*) from public.trip_students ts join public.trips t on t.id = ts.trip_id where t.company_id = public.my_company_id()) = 15;
  perform public._expect_error($q$select public.generate_trips('11111111-1111-1111-1111-111111111111')$q$, '%Sem permissão%');
  perform public._ok('Viagem de hoje gerada com 15 alunos; repetir não duplica; outra empresa não pode');
end $$;
reset role;

-- A primeira recolha com GPS guarda a localização de casa
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false); set role authenticated;
select public.start_trip((select (x ->> 'trip_id')::uuid from jsonb_array_elements(public.get_crew_trips()) x limit 1));
select public.record_pickup((select ts.id from public.trip_students ts join public.students s on s.id = ts.student_id where s.full_name = 'Aluno 1'), 'manual', -8.9, 13.2);
reset role;
do $$ begin
  assert (select home_lat from public.students where full_name = 'Aluno 1') = -8.9;
  perform public._ok('Casa do Aluno 1 guardada a partir do GPS da primeira recolha');
end $$;

-- -----------------------------------------------------------------------------
\echo '16. Visitantes anónimos não têm acesso'
set role anon;
do $$ begin
  perform public._expect_error('select * from public.students', '%permission denied%');
  perform public._expect_error('select public.get_guardian_dashboard()', '%permission denied%');
  perform public._expect_error('select public.register_company(''x'', ''y'')', '%permission denied%');
  perform public._ok('Sem sessão: nem tabelas nem funções');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.notify_guardians('44444444-0000-0000-0000-000000000001', 'x', 'x', 'x')$q$, '%permission denied%');
  perform public._ok('Funções internas (ex.: enviar notificações) não podem ser chamadas pelas apps');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '17. Painel da Kandokids: números, suspender/reativar empresas, planos'
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  perform public._expect_error('select public.platform_overview()', '%Sem permissão%');
  perform public._expect_error($q$select public.platform_set_company_status('11111111-1111-1111-1111-111111111111', true, 'x')$q$, '%Sem permissão%');
  perform public._ok('Empresas não têm acesso ao painel da Kandokids');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
do $$ declare o jsonb; c jsonb; begin
  o := public.platform_overview();
  assert (o ->> 'companies')::int = 2, 'Kianda + Bento';
  assert (o ->> 'guardians')::int >= 3, 'Joana, Paulo, Pedro';
  assert (o ->> 'addons_active')::int = 2, 'SMS da Joana + velocidade do Paulo';
  assert (o ->> 'addons_monthly_kz')::numeric = 2000 + 1000, format('receita mensal %s', o ->> 'addons_monthly_kz');
  select x into c from jsonb_array_elements(public.platform_companies()) x where x ->> 'name' = 'Bento Transportes';
  assert (c ->> 'students')::int = 15 and (c ->> 'plan') = 'free' and c -> 'admin' ->> 'email' = 'dono@novaempresa.ao';
  assert jsonb_array_length(public.platform_guardians('Joana')) = 1;
  perform public._ok('Kandokids vê empresas, encarregados, extras ativos e receita mensal (3000 Kz)');
  perform public._expect_error($q$select public.platform_set_company_status((select id from public.companies where name = 'Bento Transportes'), true)$q$, '%motivo%');
end $$;
select public.platform_set_company_status((select id from public.companies where name = 'Bento Transportes'), true, 'Teste de suspensão');
reset role;

-- Empresa suspensa: a assistente não consegue operar, não se geram viagens, os pais são avisados
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.record_pickup((select ts.id from public.trip_students ts join public.students s on s.id = ts.student_id where s.full_name = 'Aluno 2'))$q$, '%suspensa%');
  perform public._ok('Empresa suspensa: assistente não consegue registar recolhas');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c3', false); set role authenticated;
do $$ begin
  assert (public.get_guardian_dashboard() -> 0 ->> 'company_suspended')::boolean, 'Pai vê o aviso';
  perform public._ok('O encarregado vê que o serviço está suspenso');
end $$;
reset role;
select set_config('request.jwt.claim.sub', '', false);  -- como o agendamento diário (sem utilizador)
do $$ begin
  assert exists (select 1 from public.notifications n join public.profiles p on p.id = n.recipient_id
                 where n.type = 'company_suspended' and p.full_name = 'Carlos Bento');
  -- Próxima segunda-feira (as rotas da Kianda circulam de segunda a sexta), seja qual for o dia de hoje.
  assert public.generate_trips(null, public.luanda_today() + (8 - extract(isodow from public.luanda_today())::int)) = 3, 'Só as 3 rotas da Kianda — a rota da Bento (suspensa) não gera viagem';
  assert not exists (select 1 from public.trips t join public.companies c on c.id = t.company_id where c.name = 'Bento Transportes' and t.service_date = public.luanda_today() + (8 - extract(isodow from public.luanda_today())::int));
  perform public._ok('O administrador foi avisado e não se geram viagens para a empresa suspensa');
end $$;

select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_set_company_status((select id from public.companies where name = 'Bento Transportes'), false);
select public.platform_set_company_plan((select id from public.companies where name = 'Bento Transportes'), 'pro', public.luanda_today() + 365);
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); set role authenticated;
do $$ begin
  assert (select is_pro from public.company_limits(public.my_company_id()));
  insert into public.vehicles (company_id, plate) values (public.my_company_id(), 'LD-99-99-ZZ');
  perform public._ok('Reativada e passada a Pro: já pode adicionar a 2.ª viatura');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '18. Mensagens fora do dia da viagem + notificações'
update public.company_features set mode = 'included'  -- reativar (a secção 13 desligou)
where company_id = '11111111-1111-1111-1111-111111111111' and feature_key = 'vehicle_chat';
-- Domingo à noite: sem viagens para amanhã ainda; a Rita (Paulo) está na rota da manhã do Autocarro Azul.
delete from public.trips where service_date = public.luanda_today()
  and company_id = '11111111-1111-1111-1111-111111111111';
select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
do $$ declare d jsonb; conv uuid; begin
  select x into d from jsonb_array_elements(public.get_guardian_dashboard()) x where x ->> 'first_name' = 'Rita';
  assert jsonb_array_length(d -> 'trips') = 0, 'Sem viagens hoje';
  assert d -> 'chat_vehicle' ->> 'plate' = 'LD-23-45-AB', 'Viatura da rota';
  conv := public.open_vehicle_conversation('44444444-0000-0000-0000-000000000003');
  insert into public.messages (conversation_id, sender_id, body) values (conv, auth.uid(), 'Amanhã a Rita não vai, está doente.');
  perform public._ok('Sem viagem hoje, o Paulo continua a poder escrever à viatura da rota');
end $$;
reset role;
do $$ begin
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000a2'
                 and type = 'message' and body like 'Paulo Domingos: Amanhã a Rita não vai%');
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000a3' and type = 'message');
  assert not exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b2' and type = 'message');
  perform public._ok('A assistente e o motorista da rota foram notificados; o remetente não');
end $$;
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
insert into public.messages (conversation_id, sender_id, body)
select id, auth.uid(), 'Obrigada, fica registado.' from public.conversations where student_id = '44444444-0000-0000-0000-000000000003';
reset role;
do $$ begin
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b2'
                 and type = 'message' and title = 'Mensagem da viatura');
  perform public._ok('A resposta da assistente notifica o Paulo');
end $$;

-- -----------------------------------------------------------------------------
\echo '19. Uma viatura só numa empresa; remoção aprovada pela Kandokids'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false); set role authenticated;
do $$ declare n int; begin
  perform public._expect_error($q$insert into public.vehicles (company_id, plate) values (public.my_company_id(), 'ld 23 45 ab')$q$, '%já está registada%');
  perform public._ok('A Bento não consegue registar a viatura LD-23-45-AB da Kianda (mesmo escrita de outra forma)');
  perform public._expect_error($q$update public.vehicles set plate = 'LD-00-00-XX' where plate = 'LD-99-99-ZZ'$q$, '%não pode ser alterada%');
  delete from public.vehicles where plate = 'LD-99-99-ZZ';
  get diagnostics n = row_count;
  assert n = 0, 'A empresa não pode apagar viaturas';
  perform public._ok('A empresa não pode mudar a matrícula nem apagar a viatura');
  perform public.request_vehicle_removal((select id from public.vehicles where plate = 'LD-99-99-ZZ'), 'Viatura vendida');
  assert (select status from public.vehicles where plate = 'LD-99-99-ZZ') = 'removal_pending';
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$insert into public.vehicles (company_id, plate) values ('11111111-1111-1111-1111-111111111111', 'LD-99-99-ZZ')$q$, '%já está registada%');
  perform public._ok('Com a remoção pendente, a matrícula continua presa à Bento');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_resolve_vehicle_removal((select id from public.vehicles where plate = 'LD-99-99-ZZ'), true);
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
insert into public.vehicles (company_id, plate, nickname) values ('11111111-1111-1111-1111-111111111111', 'LD-99-99-ZZ', 'Carrinha Nova');
reset role;
do $$ begin
  assert exists (select 1 from public.notifications n join public.profiles p on p.id = n.recipient_id
                 where n.type = 'vehicle_removed' and p.full_name = 'Carlos Bento');
  perform public._ok('Kandokids aprovou a remoção (a Bento foi avisada); a Kianda já pode registar a viatura');
end $$;

-- -----------------------------------------------------------------------------
\echo '20. Plano Pro: até 10 viaturas; mais só com pedido aprovado'
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
insert into public.vehicles (company_id, plate)
select '11111111-1111-1111-1111-111111111111', 'LD-50-00-' || chr(64 + i) || chr(64 + i) from generate_series(1, 7) i;
do $$ begin
  assert (select count(*) from public.vehicles where company_id = public.my_company_id() and active) = 10;
  perform public._expect_error($q$insert into public.vehicles (company_id, plate) values (public.my_company_id(), 'LD-60-00-AA')$q$, '%plano Pro inclui até 10 viaturas%');
  perform public._ok('Pro: 10 viaturas; a 11.ª é recusada');
  perform public.request_more_vehicles(12, 'Novo contrato com o Colégio Girassol');
  perform public._expect_error('select public.request_more_vehicles(15)', '%pedido pendente%');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_resolve_vehicle_limit((select id from public.vehicle_limit_requests where status = 'pending'), true);
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
insert into public.vehicles (company_id, plate) values ('11111111-1111-1111-1111-111111111111', 'LD-60-00-AA');
do $$ begin
  assert (select max_vehicles from public.company_limits(public.my_company_id())) = 12;
  perform public._ok('Pedido aprovado: limite de 12 viaturas e a 11.ª entra');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '21. Pagamento da mensalidade à empresa na app'
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$update public.company_features set mode = 'included'
     where company_id = '11111111-1111-1111-1111-111111111111' and feature_key = 'parent_payments'$q$, '%ativada pela Kandokids%');
  perform public._expect_error($q$select public.generate_monthly_charges('11111111-1111-1111-1111-111111111111')$q$, '%não está ativo%');
  perform public._ok('A empresa não ativa sozinha os pagamentos na app');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_set_feature('11111111-1111-1111-1111-111111111111', 'parent_payments', true);
reset role;

select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
insert into public.company_payment_settings (company_id, bank_name, account_holder, iban, mcx_express_phone, monthly_fee_kz, due_day)
values ('11111111-1111-1111-1111-111111111111', 'BAI', 'Kianda Transportes, Lda', 'AO06 0040 0000 1234 5678 1019 0', '923000000', 25000, 10);
update public.students set monthly_fee_kz = 30000 where id = :'ana';
do $$ declare n int; begin
  n := public.generate_monthly_charges('11111111-1111-1111-1111-111111111111');
  assert n = 4, format('4 alunos, obtido %s', n);
  assert public.generate_monthly_charges('11111111-1111-1111-1111-111111111111') = 0, 'Não duplica';
  perform public._ok('Kandokids ativou; a Kianda definiu IBAN e mensalidade; 4 mensalidades criadas (sem duplicar)');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ declare p jsonb; ana uuid; begin
  p := public.get_my_payments();
  assert jsonb_array_length(p -> 'charges') = 2, 'Ana e Miguel';
  assert (select (x ->> 'amount_kz')::numeric from jsonb_array_elements(p -> 'charges') x where x ->> 'student_name' = 'Ana Neto') = 30000;
  assert p -> 'companies' -> 0 ->> 'iban' like 'AO06%';
  assert exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'tuition_due');
  perform public._ok('Joana vê as 2 mensalidades (Ana 30 000 Kz com valor próprio) e o IBAN da empresa');
  select id into ana from public.tuition_charges where student_id = '44444444-0000-0000-0000-000000000001';
  perform public.report_tuition_payment(ana, 'transferencia', 'TRF-2026-001');
end $$;
reset role;
select id as cobranca_ana from public.tuition_charges where student_id = :'ana' \gset
select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
select set_config('teste.cobranca_ana', :'cobranca_ana', false);
do $$ begin
  assert (select count(*) from public.tuition_charges where student_id = '44444444-0000-0000-0000-000000000001') = 0, 'Paulo não vê';
  perform public._expect_error(format('select public.report_tuition_payment(%L, %L)',
    current_setting('teste.cobranca_ana'), 'x'), '%Sem permissão%');
  perform public._ok('Paulo não vê nem mexe nas mensalidades da Joana');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ declare ana uuid; begin
  select id into ana from public.tuition_charges where student_id = '44444444-0000-0000-0000-000000000001';
  assert (select status from public.tuition_charges where id = ana) = 'reported';
  assert exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'tuition_reported' and body like '%TRF-2026-001%');
  perform public._expect_error(format('select public.confirm_tuition_payment(%L, false)', ana), '%motivo%');
  perform public.confirm_tuition_payment(ana, false, 'Ainda não recebido no banco');
  assert (select status from public.tuition_charges where id = ana) = 'pending';
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
select public.report_tuition_payment((select id from public.tuition_charges where student_id = :'ana'), 'multicaixa_express', 'MCX-777');
reset role;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
select public.confirm_tuition_payment((select id from public.tuition_charges where student_id = :'ana'), true);
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  assert exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'tuition_rejected');
  assert exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'tuition_paid');
  perform public._expect_error($q$select public.report_tuition_payment((select id from public.tuition_charges where student_id = '44444444-0000-0000-0000-000000000001'), 'x')$q$, '%já está paga%');
  perform public._ok('Recusado com motivo → Joana paga de novo → empresa confirma; Joana é avisada das duas vezes');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_set_feature('11111111-1111-1111-1111-111111111111', 'parent_payments', false);
reset role;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  assert jsonb_array_length(public.get_my_payments() -> 'charges') = 0;
  assert jsonb_array_length(public.get_my_payments() -> 'companies') = 0;
  assert (select count(*) from public.company_payment_settings) = 0, 'IBAN deixa de estar visível';
  perform public._ok('Kandokids desligou: os pagamentos e o IBAN deixam de aparecer aos pais');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '22. Plano Pro mensal: avisos, fim do mês pago e renovação'
update public.companies set license_expires_at = public.luanda_today() + 5 where id = :'empresa';
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  assert public.notify_pro_expiring() >= 1;
  assert public.notify_pro_expiring() = 0, 'Não repete no mesmo dia';
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000a1' and type = 'pro_expiring');
  perform public._ok('5 dias antes: o administrador da Kianda é avisado (uma só vez por dia)');
end $$;
update public.companies set license_expires_at = public.luanda_today() where id = :'empresa';
do $$ begin
  perform public.notify_pro_expiring();
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-000000000001' and type = 'pro_expiring_platform');
  perform public._ok('No último dia: a Kandokids é avisada');
end $$;
update public.companies set license_expires_at = public.luanda_today() - 3 where id = :'empresa';
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  assert not (select is_pro from public.company_limits(public.my_company_id()));
  perform public._expect_error($q$insert into public.vehicles (company_id, plate) values (public.my_company_id(), 'LD-80-80-AA')$q$, '%plano gratuito%');
  assert (select count(*) from public.vehicles where company_id = public.my_company_id() and active) > 1, 'As viaturas continuam lá';
  perform public._ok('Sem renovação: limites do plano gratuito, sem perder viaturas');
  perform public._expect_error($q$select public.platform_extend_pro(public.my_company_id())$q$, '%Sem permissão%');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
do $$ declare d date; begin
  d := public.platform_extend_pro('11111111-1111-1111-1111-111111111111');
  assert d = (public.luanda_today() - 1 + interval '1 month')::date, format('renovado até %s', d);
  d := public.platform_extend_pro('11111111-1111-1111-1111-111111111111');
  assert d = (public.luanda_today() - 1 + interval '2 months')::date, 'O 2.º mês soma ao fim do primeiro';
  perform public._ok('Kandokids renovou: +1 mês a contar de hoje (atrasado) e +1 mês somado ao fim');
end $$;
reset role;
do $$ begin
  assert (select is_pro from public.company_limits('11111111-1111-1111-1111-111111111111'));
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000a1' and type = 'pro_renewed');
  perform public._ok('A Kianda volta ao Pro e é avisada');
end $$;

-- -----------------------------------------------------------------------------
\echo '23. Viatura principal: sem Pro, só ela mantém o serviço para os pais'
\set kiame '44444444-0000-0000-0000-000000000004'
\set carrinha '33333333-0000-0000-0000-000000000002'
do $$ begin
  assert (select is_main from public.vehicles where plate = 'LD-23-45-AB'), 'A primeira viatura é a principal';
  assert (select count(*) from public.vehicles where company_id = '11111111-1111-1111-1111-111111111111' and is_main) = 1;
  assert not public.student_service_blocked('44444444-0000-0000-0000-000000000004'), 'Com Pro, o Kiame tem serviço';
  perform public._ok('Uma só viatura principal por empresa (a primeira); com Pro todas têm serviço');
end $$;
select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$update public.vehicles set is_main = true where plate = 'LD-67-89-CD'$q$, '%Tornar principal%');
  perform public.set_main_vehicle('33333333-0000-0000-0000-000000000002');
  perform public.set_main_vehicle('33333333-0000-0000-0000-000000000001');
  assert (select is_main from public.vehicles where plate = 'LD-23-45-AB');
  perform public._ok('Com Pro, a empresa troca a viatura principal (e só pelo botão próprio)');
end $$;
reset role;

-- A Kianda não renovou: hoje é o 1.º dia sem Pro
update public.companies set license_expires_at = public.luanda_today() - 1 where id = :'empresa';
select set_config('request.jwt.claim.sub', '', false);
select public.notify_pro_expiring();
select public.generate_trips('11111111-1111-1111-1111-111111111111');
do $$ begin
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b2'
                 and type = 'service_paused' and body like '%não renovou%LD-67-89-CD de Kiame%');
  assert not exists (select 1 from public.notifications where type = 'service_paused' and body like '%de Rita%');
  assert not exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b1' and type = 'service_paused');
  perform public._ok('Paulo é avisado de que a viatura do Kiame perdeu o serviço (Rita e os filhos da Joana vão na principal)');
end $$;

select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
do $$ declare k jsonb; r jsonb; begin
  select x into k from jsonb_array_elements(public.get_guardian_dashboard()) x where x ->> 'first_name' = 'Kiame';
  select x into r from jsonb_array_elements(public.get_guardian_dashboard()) x where x ->> 'first_name' = 'Rita';
  assert (k ->> 'service_blocked')::boolean and jsonb_array_length(k -> 'trips') = 0 and k -> 'chat_vehicle' = 'null'::jsonb;
  assert not (k -> 'features' ->> 'live_tracking')::boolean and not (k -> 'features' ->> 'absence_toggle')::boolean;
  assert k -> 'blocked_vehicle' ->> 'plate' = 'LD-67-89-CD';
  assert not (r ->> 'service_blocked')::boolean, 'Rita continua com serviço';
  perform public._expect_error($q$select public.open_vehicle_conversation('44444444-0000-0000-0000-000000000004')$q$, '%suspensas%');
  perform public._expect_error($q$insert into public.absences (student_id, service_date, created_by)
     values ('44444444-0000-0000-0000-000000000004', public.luanda_today() + 1, auth.uid())$q$, '%row-level security%');
  perform public._ok('Kiame: sem viagens, mapa, mensagens nem "vai / não vai"; a Rita mantém tudo');
end $$;
reset role;

-- A tripulação continua a trabalhar; os pais não recebem avisos dessa viatura
select set_config('request.jwt.claim.sub', :'esperanca', false); set role authenticated;
select public.start_trip((select id from public.trips where vehicle_id = :'carrinha' and service_date = public.luanda_today() and status = 'scheduled' limit 1));
select public.record_pickup((select ts.id from public.trip_students ts join public.trips t on t.id = ts.trip_id
  where ts.student_id = :'kiame' and t.vehicle_id = :'carrinha' and t.status = 'in_progress' limit 1));
reset role;
do $$ begin
  assert (select ts.status from public.trip_students ts join public.trips t on t.id = ts.trip_id
          where ts.student_id = '44444444-0000-0000-0000-000000000004' and t.status = 'in_progress' limit 1) = 'on_board';
  assert not exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b2'
                     and type = 'picked_up' and body like 'Kiame%' and created_at > now() - interval '1 minute');
  perform public._ok('A assistente regista o Kiame a bordo; o Paulo não recebe o aviso');
end $$;

select set_config('request.jwt.claim.sub', :'admin', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.set_main_vehicle('33333333-0000-0000-0000-000000000002')$q$, '%plano Pro ativo%');
  perform public._ok('Sem Pro, a empresa não pode trocar a viatura principal para contornar a regra');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_extend_pro('11111111-1111-1111-1111-111111111111');
reset role;
select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
do $$ begin
  assert exists (select 1 from public.notifications where recipient_id = auth.uid() and type = 'service_restored');
  assert not (select (x ->> 'service_blocked')::boolean from jsonb_array_elements(public.get_guardian_dashboard()) x where x ->> 'first_name' = 'Kiame');
  perform public._ok('Renovado: o Paulo é avisado e o serviço do Kiame volta');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '24. Extras dos pais prolongados pelos dias sem serviço'
select ends_on as fim_paulo from public.guardian_addons where guardian_id = :'paulo' and feature_key = 'speeding_alerts' \gset
select ends_on as fim_joana from public.guardian_addons where guardian_id = :'joana' and feature_key = 'sms_alerts' \gset
-- A Kianda deixou de ter Pro há 3 dias (o serviço parou nesse dia)
update public.companies set license_expires_at = public.luanda_today() - 4 where id = :'empresa';
select set_config('request.jwt.claim.sub', '', false);
select public.notify_vehicle_service('11111111-1111-1111-1111-111111111111', true);
update public.company_service_outages set started_on = public.luanda_today() - 3 where company_id = :'empresa' and ended_on is null;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_extend_pro('11111111-1111-1111-1111-111111111111');
reset role;
select set_config('teste.fim_paulo', :'fim_paulo', false), set_config('teste.fim_joana', :'fim_joana', false);
do $$ begin
  assert (select ends_on from public.guardian_addons where guardian_id = '00000000-0000-0000-0000-0000000000b2' and feature_key = 'speeding_alerts')
         = current_setting('teste.fim_paulo')::date + 4, 'Paulo: +4 dias (3 dias + o dia da renovação)';
  assert (select ends_on from public.guardian_addons where guardian_id = '00000000-0000-0000-0000-0000000000b1' and feature_key = 'sms_alerts')
         = current_setting('teste.fim_joana')::date, 'Joana (viatura principal) não perdeu serviço';
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000b2'
                 and type = 'addons_extended' and body like '%prolongados 4 dias%Alertas de excesso de velocidade até%');
  assert (select days from public.company_service_outages where company_id = '11111111-1111-1111-1111-111111111111' order by created_at desc limit 1) = 4;
  perform public._ok('Paulo: alertas de velocidade prolongados 4 dias e avisado; Joana (viatura principal) sem alteração');
end $$;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_extend_pro('11111111-1111-1111-1111-111111111111');
reset role;
do $$ begin
  assert (select ends_on from public.guardian_addons where guardian_id = '00000000-0000-0000-0000-0000000000b2' and feature_key = 'speeding_alerts')
         = current_setting('teste.fim_paulo')::date + 4, 'Renovar outra vez (com Pro ativo) não prolonga de novo';
  perform public._ok('Uma renovação com o Pro ainda ativo não volta a prolongar');
end $$;

-- -----------------------------------------------------------------------------
\echo '25. Notificações no ecrã do telemóvel (Web Push)'
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$select public.platform_configure_push('pub', 'priv', 'mailto:x@y.ao', 'https://site/api/push/send')$q$, '%Sem permissão%');
  perform public._ok('Só a Kandokids configura as chaves');
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_configure_push('BPUBLICKEY', 'PRIVATEKEY', 'mailto:suporte@kandokids.ao', 'https://kandokids.vercel.app/api/push/send');
reset role;
select set_config('request.jwt.claim.sub', '', false);
set role anon;
do $$ begin
  assert public.get_push_public_key() = 'BPUBLICKEY', 'A chave pública é pública';
  perform public._expect_error('select * from public.push_config', '%permission denied%');
  perform public._ok('Chave pública acessível; chave privada fechada');
end $$;
reset role;

select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/joana-telemovel', 'P256DH', 'AUTH', 'Android Chrome');
reset role;
select set_config('request.jwt.claim.sub', :'paulo', false); set role authenticated;
do $$ begin
  assert (select count(*) from public.push_subscriptions) = 0, 'Paulo não vê os dispositivos da Joana';
  perform public._expect_error($q$select public.save_push_subscription('javascript:alert(1)', 'a', 'b')$q$, '%inválida%');
end $$;
reset role;

-- A assistente responde à Joana → push para o telemóvel da Joana
delete from net._requests;
select set_config('request.jwt.claim.sub', :'teresa', false); set role authenticated;
insert into public.messages (conversation_id, sender_id, body)
select id, auth.uid(), 'Bom dia! Chegamos em 5 minutos.' from public.conversations where student_id = :'ana' limit 1;
reset role;
do $$ declare r record; begin
  select * into r from net._requests order by id desc limit 1;
  assert r.url = 'https://kandokids.vercel.app/api/push/send';
  assert r.body -> 'subscriptions' -> 0 ->> 'endpoint' = 'https://fcm.googleapis.com/fcm/send/joana-telemovel';
  assert r.body -> 'payload' ->> 'title' = 'Mensagem da viatura';
  assert r.body -> 'payload' ->> 'url' like '/app/conversa/%', r.body -> 'payload' ->> 'url';
  assert r.body -> 'vapid' ->> 'privateKey' = 'PRIVATEKEY';
  assert (select count(*) from net._requests) = 1, 'Só a Joana tem dispositivo';
  perform public._ok('Mensagem da viatura → push para o telemóvel da Joana, que abre a conversa');
end $$;

do $$ begin
  assert not public.push_subscription_gone('https://fcm.googleapis.com/fcm/send/joana-telemovel', 'prova-errada');
  assert public.push_subscription_gone('https://fcm.googleapis.com/fcm/send/joana-telemovel', encode(extensions.digest('PRIVATEKEY', 'sha256'), 'hex'));
  assert (select count(*) from public.push_subscriptions) = 0;
  perform public._ok('Dispositivo que deixou de existir é removido (só com a prova certa)');
end $$;
select set_config('request.jwt.claim.sub', :'joana', false); set role authenticated;
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/joana-2', 'P', 'A');
select public.remove_push_subscription('https://fcm.googleapis.com/fcm/send/joana-2');
do $$ begin
  assert (select count(*) from public.push_subscriptions) = 0;
  perform public._ok('Ao terminar sessão, o telemóvel deixa de receber notificações');
end $$;
reset role;

-- -----------------------------------------------------------------------------
\echo '26. Substituições: equipa que falta e viatura avariada'
\set rui    '00000000-0000-0000-0000-0000000000d1'
\set marta  '00000000-0000-0000-0000-0000000000d2'
\set jose   '00000000-0000-0000-0000-0000000000d3'
\set sara   '00000000-0000-0000-0000-0000000000d4'
\set mae    '00000000-0000-0000-0000-0000000000d5'
insert into auth.users (id, email, raw_user_meta_data) values
  (:'rui', 'dono@rapido.ao', '{"full_name":"Rui Dono"}'),
  (:'marta', 'marta@rapido.ao', '{"full_name":"Marta Assistente"}'),
  (:'jose', 'jose@rapido.ao', '{"full_name":"José Motorista"}'),
  (:'sara', 'sara@rapido.ao', '{"full_name":"Sara Assistente"}'),
  (:'mae', 'mae@rapido.ao', '{"full_name":"Mãe do Tiago"}');
select set_config('request.jwt.claim.sub', :'rui', false); set role authenticated;
select public.register_company('Rápido Transportes', '+244925000000') as rapido \gset
insert into public.vehicles (company_id, plate, nickname) values (:'rapido', 'LD-50-50-AA', 'Hiace Azul') returning id as v_main \gset
reset role;
update public.profiles set company_id = :'rapido', role = 'assistant' where id in (:'marta', :'sara');
update public.profiles set company_id = :'rapido', role = 'driver' where id = :'jose';
insert into public.students (company_id, full_name) values (:'rapido', 'Tiago Rápido') returning id as tiago \gset
insert into public.student_guardians (student_id, guardian_id, is_primary) values (:'tiago', :'mae', true);
insert into public.routes (company_id, name, direction, default_vehicle_id, default_assistant_id, default_driver_id, weekdays)
values (:'rapido', 'Manhã Rápido', 'to_school', :'v_main', :'marta', :'jose', '{1,2,3,4,5,6,7}') returning id as rota \gset
insert into public.route_stops (route_id, student_id, position) values (:'rota', :'tiago', 0);
select public.generate_trips(:'rapido');
select id as viagem_r from public.trips where route_id = :'rota' and service_date = public.luanda_today() \gset

-- Equipa: a Marta faltou, a gestão põe a Sara só hoje
select set_config('request.jwt.claim.sub', :'rui', false); set role authenticated;
select public.reassign_trip_crew(:'viagem_r', :'sara', :'jose', false);
do $$ begin
  perform public._expect_error($q$select public.reassign_trip_crew((select id from public.trips where assistant_id = '00000000-0000-0000-0000-0000000000d4' limit 1),
     '00000000-0000-0000-0000-0000000000d4', '00000000-0000-0000-0000-0000000000d2')$q$, '%Motorista inválido%');
end $$;
reset role;
do $$ begin
  assert (select assistant_id from public.trips where route_id = (select id from public.routes where name = 'Manhã Rápido') and service_date = public.luanda_today())
         = '00000000-0000-0000-0000-0000000000d4';
  assert (select default_assistant_id from public.routes where name = 'Manhã Rápido') = '00000000-0000-0000-0000-0000000000d2', 'Só hoje: a rota não muda';
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d4' and type = 'crew_assigned');
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d2' and type = 'crew_unassigned');
  perform public._ok('Substituir equipa só hoje: a Sara faz a viagem, a Marta é avisada, a rota fica igual');
end $$;
select set_config('request.jwt.claim.sub', :'marta', false); set role authenticated;
do $$ begin
  assert jsonb_array_length(public.get_crew_trips()) = 0, 'A Marta deixa de ver a viagem';
  assert jsonb_array_length(public.get_takeover_trips()) = 0, 'Sem a funcionalidade, não aparece nada para assumir';
  perform public._expect_error($q$select public.take_over_trip((select (x ->> 'trip_id')::uuid from jsonb_array_elements('[]'::jsonb) x)) $q$, '%Sem permissão%');
end $$;
reset role;
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false);
  set local role authenticated;
  perform public._expect_error(format('select public.take_over_trip(%L)',
    (select id from public.trips where route_id = (select id from public.routes where name = 'Manhã Rápido') and service_date = public.luanda_today())), '%não ativou%');
  reset role;
  perform public._ok('Assumir viagens na app está desligado por defeito');
end $$;

-- A empresa ativa "Assumir viagens na app": a Marta chegou afinal e assume
update public.company_features set mode = 'included' where company_id = :'rapido' and feature_key = 'crew_takeover';
select set_config('request.jwt.claim.sub', :'marta', false); set role authenticated;
do $$ begin
  assert jsonb_array_length(public.get_takeover_trips()) = 1;
end $$;
select public.take_over_trip(:'viagem_r');
reset role;
do $$ begin
  assert (select assistant_id from public.trips where route_id = (select id from public.routes where name = 'Manhã Rápido') and service_date = public.luanda_today())
         = '00000000-0000-0000-0000-0000000000d2';
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d1' and type = 'crew_takeover'
                 and body like 'Marta Assistente assumiu%no lugar de Sara Assistente%');
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d4' and type = 'crew_unassigned'
                 and body like 'Marta Assistente assumiu%');
  perform public._ok('A Marta assumiu a viagem na app; a gestão e a Sara foram avisadas');
end $$;

-- De vez: a rota passa a ter a Sara
select set_config('request.jwt.claim.sub', :'rui', false); set role authenticated;
select public.reassign_trip_crew(:'viagem_r', :'sara', :'jose', true);
reset role;
do $$ begin
  assert (select default_assistant_id from public.routes where name = 'Manhã Rápido') = '00000000-0000-0000-0000-0000000000d4';
  perform public._ok('Substituir a partir de hoje: a rota fica com a Sara');
end $$;

-- Viatura avariada: plano gratuito (1 viatura) → viatura de substituição temporária
select set_config('request.jwt.claim.sub', :'rui', false); set role authenticated;
do $$ begin
  perform public._expect_error($q$insert into public.vehicles (company_id, plate) values (public.my_company_id(), 'LD-51-51-BB')$q$, '%Viatura de substituição%');
  perform public._expect_error($q$select public.add_temporary_vehicle('LD-51-51-BB', public.luanda_today() + 20)$q$, '%até 14 dias%');
end $$;
select public.add_temporary_vehicle('LD-51-51-BB', public.luanda_today() + 3, 'Hiace Branca', null, 'Branca') as v_temp \gset
do $$ begin
  perform public._expect_error($q$update public.vehicles set temporary_until = null where plate = 'LD-51-51-BB'$q$, '%Viatura de substituição%');
  perform public._expect_error(format('select public.replace_vehicle(%L, %L, public.luanda_today() + 5)',
    (select id from public.vehicles where plate = 'LD-50-50-AA'), (select id from public.vehicles where plate = 'LD-51-51-BB')), '%só está registada até%');
  perform public._ok('Viatura temporária (até 14 dias) aceite no plano gratuito, sem contar para o limite');
end $$;
select public.replace_vehicle(:'v_main', :'v_temp', public.luanda_today() + 2, null) as troca \gset
reset role;
do $$
declare
  v_main uuid := (select id from public.vehicles where plate = 'LD-50-50-AA');
  v_temp uuid := (select id from public.vehicles where plate = 'LD-51-51-BB');
  v_tiago uuid := (select id from public.students where full_name = 'Tiago Rápido');
begin
  assert (select vehicle_id from public.trips where route_id = (select id from public.routes where name = 'Manhã Rápido') and service_date = public.luanda_today()) = v_temp;
  assert not (select is_main from public.vehicles where id = v_temp);
  assert public.vehicle_in_service(v_temp), 'A substituta da principal tem serviço para os pais (sem Pro)';
  assert not public.student_service_blocked(v_tiago);
  assert (public.student_chat_vehicle(v_tiago) ->> 'id')::uuid = v_temp, 'As mensagens vão para a viatura substituta';
  assert public.effective_vehicle(v_main, public.luanda_today() + 2) = v_temp;
  assert public.effective_vehicle(v_main, public.luanda_today() + 3) = v_main, 'Depois do prazo volta à habitual';
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d5' and type = 'vehicle_changed'
                 and body like 'Até %, Tiago vai na viatura Hiace Branca (LD-51-51-BB, branca). A viatura habitual (LD-50-50-AA) está em reparação.');
  perform public._ok('Trocar viatura até depois de amanhã: viagem de hoje e mensagens na substituta, pais avisados');
end $$;
select :'troca';
select public.generate_trips(:'rapido', public.luanda_today() + 1);
do $$ begin
  assert (select v.plate from public.trips t join public.vehicles v on v.id = t.vehicle_id
          where t.route_id = (select id from public.routes where name = 'Manhã Rápido') and t.service_date = public.luanda_today() + 1) = 'LD-51-51-BB';
  perform public._ok('As viagens de amanhã já são criadas na viatura substituta');
end $$;

-- GPS: o telemóvel ainda envia com a viatura antiga → a posição fica na viagem, com a viatura certa
select set_config('request.jwt.claim.sub', :'sara', false); set role authenticated;
select public.start_trip(:'viagem_r');
insert into public.vehicle_positions (trip_id, vehicle_id, lat, lng) values (:'viagem_r', :'v_main', -8.9, 13.2);
reset role;
do $$ begin
  assert (select v.plate from public.vehicle_positions p join public.vehicles v on v.id = p.vehicle_id
          where p.trip_id = (select id from public.trips where route_id = (select id from public.routes where name = 'Manhã Rápido') and service_date = public.luanda_today())) = 'LD-51-51-BB';
  perform public._ok('GPS continua a funcionar depois da troca de viatura a meio da viagem');
end $$;

-- Viatura reparada: terminar a substituição
select set_config('request.jwt.claim.sub', :'rui', false); set role authenticated;
select public.end_vehicle_replacement((select id from public.vehicle_replacements where to_vehicle_id = :'v_temp'));
reset role;
do $$
declare v_main uuid := (select id from public.vehicles where plate = 'LD-50-50-AA');
begin
  assert public.effective_vehicle(v_main, public.luanda_today() + 1) = v_main;
  assert (select v.plate from public.trips t join public.vehicles v on v.id = t.vehicle_id
          where t.route_id = (select id from public.routes where name = 'Manhã Rápido') and t.service_date = public.luanda_today() + 1) = 'LD-50-50-AA',
         'A viagem de amanhã volta à viatura habitual';
  assert (select v.plate from public.trips t join public.vehicles v on v.id = t.vehicle_id
          where t.route_id = (select id from public.routes where name = 'Manhã Rápido') and t.service_date = public.luanda_today()) = 'LD-51-51-BB',
         'A viagem em curso continua na substituta';
  assert (select temporary_until from public.vehicles where plate = 'LD-51-51-BB') = public.luanda_today();
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d5' and title = 'Tiago volta à viatura habitual');
  perform public._ok('Substituição terminada: amanhã volta à viatura habitual e os pais são avisados');
end $$;

select set_config('request.jwt.claim.sub', '', false);
update public.vehicles set temporary_until = public.luanda_today() - 1 where plate = 'LD-51-51-BB';
do $$ begin
  assert public.expire_temporary_vehicles() = 1;
  assert (select status from public.vehicles where plate = 'LD-51-51-BB') = 'removed';
  perform public._ok('À noite, a viatura temporária fora de prazo deixa de estar registada');
end $$;

-- Troca de vez (com Pro): a nova viatura passa a ser a principal e fica nas rotas
select set_config('request.jwt.claim.sub', :'plataforma', false); set role authenticated;
select public.platform_set_company_plan(:'rapido', 'pro', public.luanda_today() + 30);
reset role;
select set_config('request.jwt.claim.sub', :'rui', false); set role authenticated;
insert into public.vehicles (company_id, plate, nickname) values (:'rapido', 'LD-52-52-CC', 'Coaster Nova') returning id as v_nova \gset
select public.replace_vehicle(:'v_main', :'v_nova', null, 'vendida');
reset role;
do $$ begin
  assert (select v.plate from public.routes r join public.vehicles v on v.id = r.default_vehicle_id where r.name = 'Manhã Rápido') = 'LD-52-52-CC';
  assert (select is_main from public.vehicles where plate = 'LD-52-52-CC') and not (select is_main from public.vehicles where plate = 'LD-50-50-AA');
  assert exists (select 1 from public.notifications where recipient_id = '00000000-0000-0000-0000-0000000000d5'
                 and body like 'A partir de hoje, Tiago vai na viatura Coaster Nova (LD-52-52-CC).%não está disponível: vendida.');
  perform public._ok('Troca de vez: rotas e estatuto de principal passam para a nova viatura');
end $$;

\echo ''
\echo 'Todos os testes passaram ✔'
