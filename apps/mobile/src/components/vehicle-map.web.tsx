import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect } from "react";
import { CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap } from "react-leaflet";
import { View } from "react-native";
import { colors, radius } from "@/lib/theme";
import { LUANDA, type Point, type VehicleMapProps } from "./vehicle-map.types";

const busIcon = L.divIcon({
  className: "",
  html: `<div style="width:38px;height:38px;border-radius:19px;background:${colors.ink};border:3px solid ${colors.brand};display:flex;align-items:center;justify-content:center;box-shadow:0 2px 6px rgba(0,0,0,.3)">
    <svg viewBox="0 0 24 24" width="20" height="20" fill="#fff" aria-hidden="true"><path d="M4 16V7a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v9a2 2 0 0 1-1 1.73V19a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H8v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1.27A2 2 0 0 1 4 16Zm2-8v4h12V8H6Zm1.5 8a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/></svg>
  </div>`,
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

function Follow({ point }: { point: Point }) {
  const map = useMap();
  useEffect(() => {
    map.setView([point.lat, point.lng], map.getZoom(), { animate: true });
  }, [map, point.lat, point.lng]);
  return null;
}

export function VehicleMap({ vehicle, vehicleLabel, home, school, height = 260 }: VehicleMapProps) {
  const center = vehicle ?? home ?? (school?.lat != null ? school : null) ?? LUANDA;
  return (
    <View testID="vehicle-map" style={{ height, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
      <MapContainer center={[center.lat, center.lng]} zoom={14} style={{ height: "100%", width: "100%" }} attributionControl>
        <TileLayer attribution="&copy; OpenStreetMap" url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {vehicle && (
          <>
            <Marker position={[vehicle.lat, vehicle.lng]} icon={busIcon}>
              <Tooltip direction="top" offset={[0, -18]}>{vehicleLabel}</Tooltip>
            </Marker>
            <Follow point={vehicle} />
          </>
        )}
        {home && (
          <CircleMarker center={[home.lat, home.lng]} radius={8} pathOptions={{ color: colors.inkSoft, fillOpacity: 0.9 }}>
            <Tooltip>Casa</Tooltip>
          </CircleMarker>
        )}
        {school && school.lat != null && school.lng != null && (
          <CircleMarker center={[school.lat, school.lng]} radius={8} pathOptions={{ color: colors.green, fillOpacity: 0.9 }}>
            <Tooltip>{school.name}</Tooltip>
          </CircleMarker>
        )}
      </MapContainer>
    </View>
  );
}
