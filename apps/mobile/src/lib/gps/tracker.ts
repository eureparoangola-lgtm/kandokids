// GPS da viatura durante a viagem.
//
// • App instalada (Android/iPhone, não o Expo Go): continua a enviar com o ecrã desligado,
//   com uma notificação fixa "Viagem em curso" (serviço em primeiro plano do Android).
// • Browser / Expo Go: envia enquanto a app está aberta; o ecrã não se desliga durante a viagem.
// Em ambos os casos as posições ficam numa fila no aparelho e são enviadas quando há rede.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { Platform } from "react-native";
import { clearQueue, enqueue, flush, pendingCount, type GpsPoint } from "./queue";

export const GPS_TASK = "kandokids-trip-gps";
const TRIP_KEY = "kk.gps.trip";
const HEALTH_KEY = "kk.gps.health";
const KEEP_AWAKE_TAG = "kandokids-trip";

export type TrackerMode = "background" | "foreground";
export type TrackerStatus = {
  state: "off" | "starting" | "on" | "denied" | "error";
  mode: TrackerMode | null;
  tripId: string | null;
  lastFixAt: number | null;   // última posição do GPS
  lastSentAt: number | null;  // último envio com sucesso
  pending: number;            // posições à espera de rede
  offline: boolean;           // o último envio falhou por falta de rede
  lat: number | null;
  lng: number | null;
  needsAlways: boolean;       // app instalada sem "Permitir sempre": só funciona com a app aberta
};

type ActiveTrip = { tripId: string; vehicleId: string };
type Health = { lastFixAt: number | null; lastSentAt: number | null; lat: number | null; lng: number | null };

const native = Platform.OS === "android" || Platform.OS === "ios";
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let status: TrackerStatus = { state: "off", mode: null, tripId: null, lastFixAt: null, lastSentAt: null, pending: 0, offline: false, lat: null, lng: null, needsAlways: false };
const listeners = new Set<(s: TrackerStatus) => void>();
let watch: Location.LocationSubscription | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let starting: Promise<void> | null = null;

function set(patch: Partial<TrackerStatus>) {
  status = { ...status, ...patch };
  for (const l of listeners) l(status);
}

export function subscribe(fn: (s: TrackerStatus) => void) {
  listeners.add(fn);
  fn(status);
  return () => void listeners.delete(fn);
}
export const getStatus = () => status;

function toPoint(trip: ActiveTrip, loc: Location.LocationObject): GpsPoint {
  const speed = loc.coords.speed;
  return {
    trip_id: trip.tripId,
    vehicle_id: trip.vehicleId,
    lat: loc.coords.latitude,
    lng: loc.coords.longitude,
    speed_kmh: speed != null && speed >= 0 ? speed * 3.6 : null,
    heading: loc.coords.heading ?? null,
    accuracy_m: loc.coords.accuracy ?? null,
    recorded_at: new Date(loc.timestamp).toISOString(),
  };
}

async function readHealth(): Promise<Health> {
  try {
    const raw = await AsyncStorage.getItem(HEALTH_KEY);
    if (raw) return JSON.parse(raw) as Health;
  } catch {}
  return { lastFixAt: null, lastSentAt: null, lat: null, lng: null };
}

/** Recebe posições (do serviço em segundo plano ou do ecrã aberto), guarda e envia. */
async function handleLocations(trip: ActiveTrip, locations: Location.LocationObject[]) {
  if (!locations.length) return;
  const last = locations[locations.length - 1];
  const health = await readHealth();
  health.lastFixAt = last.timestamp;
  health.lat = last.coords.latitude;
  health.lng = last.coords.longitude;
  await enqueue(locations.map((l) => toPoint(trip, l)));
  const r = await flush();
  if (r.sent > 0 || (r.pending === 0 && !r.offline)) health.lastSentAt = Date.now();
  await AsyncStorage.setItem(HEALTH_KEY, JSON.stringify(health)).catch(() => undefined);
  set({ lastFixAt: health.lastFixAt, lastSentAt: health.lastSentAt, lat: health.lat, lng: health.lng, pending: r.pending, offline: r.offline, state: "on" });
}

async function activeTrip(): Promise<ActiveTrip | null> {
  try {
    const raw = await AsyncStorage.getItem(TRIP_KEY);
    return raw ? (JSON.parse(raw) as ActiveTrip) : null;
  } catch {
    return null;
  }
}

// O serviço em segundo plano corre mesmo com a app fechada: tem de ser definido ao arrancar a app.
if (native && !inExpoGo) {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(GPS_TASK, async ({ data, error }) => {
    if (error || !data?.locations?.length) return;
    const trip = await activeTrip();
    if (!trip) return;
    await handleLocations(trip, data.locations);
  });
}

async function canRunInBackground() {
  if (!native || inExpoGo) return false;
  try {
    return await TaskManager.isAvailableAsync();
  } catch {
    return false;
  }
}

function startTimer() {
  if (timer) return;
  // Reenvia o que ficou na fila e atualiza o estado mostrado ao assistente.
  timer = setInterval(async () => {
    const health = await readHealth();
    const r = await flush().catch(() => null);
    if (r && r.sent > 0) {
      health.lastSentAt = Date.now();
      await AsyncStorage.setItem(HEALTH_KEY, JSON.stringify(health)).catch(() => undefined);
    }
    set({ lastFixAt: health.lastFixAt, lastSentAt: health.lastSentAt, lat: health.lat, lng: health.lng,
      pending: r ? r.pending : await pendingCount(), offline: r ? r.offline : status.offline });
  }, 5_000);
}

/** Começa (ou continua) a enviar a posição da viagem. Pode ser chamada várias vezes. */
export function startTracking(tripId: string, vehicleId: string): Promise<void> {
  if (starting) return starting;
  if (status.tripId === tripId && status.state === "on") return Promise.resolve();
  starting = (async () => {
    const trip = { tripId, vehicleId };
    const previous = await activeTrip();
    if (previous && previous.tripId !== tripId) await AsyncStorage.removeItem(HEALTH_KEY).catch(() => undefined);
    set({ state: "starting", tripId, needsAlways: false });
    await AsyncStorage.setItem(TRIP_KEY, JSON.stringify(trip)).catch(() => undefined);

    const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
    if (!fg || fg.status !== "granted") {
      set({ state: "denied" });
      return;
    }
    // O ecrã não se desliga durante a viagem (no browser: enquanto a página está visível).
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
    startTimer();

    if (await canRunInBackground()) {
      const bg = await Location.requestBackgroundPermissionsAsync().catch(() => null);
      if (bg?.status === "granted") {
        try {
          const running = await Location.hasStartedLocationUpdatesAsync(GPS_TASK).catch(() => false);
          if (!running) {
            await Location.startLocationUpdatesAsync(GPS_TASK, {
              accuracy: Location.Accuracy.High,
              timeInterval: 10_000,
              distanceInterval: 30,
              deferredUpdatesInterval: 10_000,
              pausesUpdatesAutomatically: false,
              activityType: Location.ActivityType.AutomotiveNavigation,
              showsBackgroundLocationIndicator: true,
              foregroundService: {
                notificationTitle: "Kando Kids · Viagem em curso",
                notificationBody: "A enviar a localização da viatura aos pais.",
                notificationColor: "#1A3157",
                killServiceOnDestroy: false,
              },
            });
          }
          stopWatch();
          set({ mode: "background", state: "on" });
          return;
        } catch {
          // sem serviço em segundo plano: continua com o ecrã aberto
        }
      } else {
        set({ needsAlways: true });
      }
    }

    // Primeiro plano: enquanto a app está aberta (em qualquer ecrã da app).
    if (!watch) {
      try {
        watch = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 30 },
          (loc) => void handleLocations(trip, [loc]),
        );
      } catch {
        set({ state: "error" });
        return;
      }
    }
    set({ mode: "foreground", state: status.lastFixAt ? "on" : "starting" });
  })().finally(() => {
    starting = null;
  });
  return starting;
}

function stopWatch() {
  watch?.remove();
  watch = null;
}

/** Fim da viagem (ou terminar sessão): para o GPS e envia o que falta. */
export async function stopTracking(opts: { discard?: boolean } = {}) {
  stopWatch();
  if (timer) clearInterval(timer);
  timer = null;
  deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
  if (native && !inExpoGo) {
    const running = await Location.hasStartedLocationUpdatesAsync(GPS_TASK).catch(() => false);
    if (running) await Location.stopLocationUpdatesAsync(GPS_TASK).catch(() => undefined);
  }
  await AsyncStorage.multiRemove([TRIP_KEY, HEALTH_KEY]).catch(() => undefined);
  if (opts.discard) await clearQueue();
  else await flush().catch(() => undefined);
  set({ state: "off", mode: null, tripId: null, lastFixAt: null, lastSentAt: null, pending: 0, offline: false, lat: null, lng: null, needsAlways: false });
}

/** Envia já as posições guardadas (ex.: antes de terminar a viagem). */
export async function flushNow() {
  const r = await flush().catch(() => null);
  if (r) set({ pending: r.pending, offline: r.offline, ...(r.sent > 0 ? { lastSentAt: Date.now() } : {}) });
  return r;
}

/**
 * Ecrã inicial da tripulação: retoma o GPS se este aparelho estava a enviar uma viagem ainda em curso
 * (ex.: a página foi recarregada) e para-o se essa viagem já terminou noutro aparelho.
 */
export async function syncTracking(trips: { trip_id: string; status: string; vehicle: { id: string } }[]) {
  const mine = await activeTrip();
  if (!mine) return;
  const trip = trips.find((t) => t.trip_id === mine.tripId);
  if (trip?.status === "in_progress") await startTracking(trip.trip_id, trip.vehicle.id);
  else if (trip) await stopTracking();
}
