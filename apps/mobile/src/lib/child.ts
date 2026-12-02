import { hhmm } from "./format";
import type { Child, ChildTrip } from "./types";

/** A viagem mais relevante agora: em curso → por iniciar → a última. */
export function currentTrip(child: Child): ChildTrip | null {
  const t = child.trips;
  return t.find((x) => x.trip_status === "in_progress") ?? t.find((x) => x.trip_status === "scheduled") ?? t[t.length - 1] ?? null;
}

/** Frase curta sobre onde está a criança. */
export function statusSentence(child: Child, trip: ChildTrip | null): string {
  if (child.service_blocked) return "Localização e avisos suspensos pela empresa de transporte.";
  if (child.absent_today) return `${child.first_name} não vai hoje.`;
  if (!trip) return "Sem viagens hoje.";
  const v = trip.vehicle.nickname ?? trip.vehicle.plate;
  switch (trip.status) {
    case "on_board":
      return `${child.first_name} está na viatura ${v} desde as ${hhmm(trip.picked_up_at)}.`;
    case "delivered":
      return trip.direction === "to_school"
        ? `${child.first_name} chegou à escola às ${hhmm(trip.delivered_at)}.`
        : `${child.first_name} chegou a casa às ${hhmm(trip.delivered_at)}.`;
    case "expected":
      return trip.trip_status === "in_progress"
        ? `A viatura ${v} está a caminho.`
        : `Vai na viatura ${v}${trip.scheduled_time ? ` às ${trip.scheduled_time.slice(0, 5)}` : ""}.`;
    case "absent":
      return `${child.first_name} não vai nesta viagem.`;
    case "no_show":
      return `${child.first_name} não foi recolhido(a).`;
    default:
      return "";
  }
}

/** Explicação para os pais quando a viatura do filho ficou sem serviço. */
export function blockedMessage(child: Child): string {
  const v = child.blocked_vehicle;
  return `A ${child.company_name} não renovou o plano Kando Kids. A viagem continua a ser feita normalmente, mas enquanto a empresa não renovar não recebe a localização, as mensagens nem os avisos da viatura${v ? ` ${v.nickname ?? v.plate} (${v.plate})` : ""}. Fale com a empresa de transporte.`;
}
