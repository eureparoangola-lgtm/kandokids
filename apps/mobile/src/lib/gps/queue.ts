// Fila de posições GPS guardada no aparelho: sem internet, nada se perde.
// As posições são enviadas por ordem quando a rede volta (com a hora em que foram registadas).
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../supabase";

export type GpsPoint = {
  trip_id: string;
  vehicle_id: string;
  lat: number;
  lng: number;
  speed_kmh: number | null;
  heading: number | null;
  accuracy_m: number | null;
  recorded_at: string;
};

const KEY = "kk.gps.queue";
const MAX = 3000; // ~8 h a cada 10 s; acima disto descartam-se as mais antigas
const BATCH = 200;

let flushing: Promise<FlushResult> | null = null;

export type FlushResult = { sent: number; pending: number; offline: boolean };

async function read(): Promise<GpsPoint[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as GpsPoint[]) : [];
  } catch {
    return [];
  }
}

async function write(points: GpsPoint[]) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(points.slice(-MAX)));
  } catch {
    // armazenamento cheio/indisponível: o envio direto continua a funcionar
  }
}

export async function enqueue(points: GpsPoint[]) {
  if (!points.length) return;
  // Espera um envio em curso para não perder pontos ao regravar a fila.
  if (flushing) await flushing.catch(() => undefined);
  await write([...(await read()), ...points]);
}

export async function pendingCount() {
  return (await read()).length;
}

export async function clearQueue() {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}

/** Falha de rede (tentar mais tarde) vs. recusa da base de dados (ex.: viagem já terminada: descartar). */
function isNetworkError(error: { message?: string; code?: string } | null) {
  if (!error) return false;
  if (error.code && /^[0-9A-Z]{5}$/.test(error.code)) return false; // erro do Postgres/PostgREST
  return /fetch|network|timeout|abort|load failed/i.test(error.message ?? "") || !error.code;
}

/** Envia a fila por lotes. Só um envio de cada vez. */
export function flush(): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    try {
      for (;;) {
        const queue = await read();
        if (!queue.length) return { sent, pending: 0, offline: false };
        const batch = queue.slice(0, BATCH);
        const { error } = await supabase.from("vehicle_positions").insert(batch);
        if (error && isNetworkError(error)) return { sent, pending: queue.length, offline: true };
        if (error) {
          // Lote recusado (viagem terminada, sessão de outra pessoa…): tenta ponto a ponto e descarta os inválidos.
          for (const p of batch) {
            const r = await supabase.from("vehicle_positions").insert(p);
            if (r.error && isNetworkError(r.error)) {
              await write((await read()).slice(batch.indexOf(p)));
              return { sent, pending: (await read()).length, offline: true };
            }
            if (!r.error) sent++;
          }
        } else {
          sent += batch.length;
        }
        await write((await read()).slice(batch.length));
      }
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
