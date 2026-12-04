-- =============================================================================
-- Kandokids — GPS sem rede
--
-- O telemóvel/tablet da viatura guarda as posições quando não há internet e envia-as
-- depois, com a hora em que foram registadas. Assim:
--   • a hora enviada é aceite, mas nunca no futuro nem com mais de 12 horas;
--   • posições que chegam atrasadas (mais de 2 minutos) ficam no histórico e no mapa,
--     mas não geram alertas fora de tempo ("a viatura está a chegar", excesso de velocidade).
-- =============================================================================

create function public.vehicle_position_time()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.recorded_at is null or new.recorded_at > now() + interval '1 minute' then
    new.recorded_at := now();
  end if;
  if new.recorded_at < now() - interval '12 hours' then
    raise exception 'Posição demasiado antiga.';
  end if;
  return new;
end;
$$;

create trigger vehicle_positions_time
  before insert on public.vehicle_positions
  for each row execute function public.vehicle_position_time();

-- Alertas só para posições atuais.
drop trigger vehicle_positions_after_insert on public.vehicle_positions;
create trigger vehicle_positions_after_insert
  after insert on public.vehicle_positions
  for each row
  when (new.recorded_at > now() - interval '2 minutes')
  execute function public.on_vehicle_position();

revoke execute on function public.vehicle_position_time() from public, anon, authenticated;
