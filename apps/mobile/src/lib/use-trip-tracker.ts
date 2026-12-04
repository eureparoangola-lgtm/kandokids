import { useEffect, useState } from "react";
import { getStatus, startTracking, stopTracking, subscribe, type TrackerStatus } from "./gps/tracker";

export type { TrackerStatus };

/**
 * Liga o GPS da viatura enquanto a viagem está em curso e devolve o estado para mostrar ao assistente.
 * O GPS continua ao mudar de ecrã na app; para quando a viagem termina (ou ao terminar sessão).
 */
export function useTripTracker(tripId: string | undefined, vehicleId: string | undefined, active: boolean | undefined) {
  const [status, setStatus] = useState<TrackerStatus>(getStatus());
  useEffect(() => subscribe(setStatus), []);

  useEffect(() => {
    if (!tripId || !vehicleId || active === undefined) return;
    if (active) void startTracking(tripId, vehicleId);
    else if (getStatus().tripId === tripId) void stopTracking();
  }, [tripId, vehicleId, active]);

  /** Coordenadas atuais para registar recolhas/entregas. */
  const coords = () => (status.lat != null && status.lng != null ? { p_lat: status.lat, p_lng: status.lng } : {});
  return { ...status, coords };
}
