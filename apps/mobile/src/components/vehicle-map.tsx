import Constants, { ExecutionEnvironment } from "expo-constants";
import MapView, { Marker } from "react-native-maps";
import { Linking, Platform, Pressable, Text, View } from "react-native";
import { colors, radius } from "@/lib/theme";
import { LUANDA, type VehicleMapProps } from "./vehicle-map.types";

// Na app Android instalada, o mapa Google precisa de uma chave (GOOGLE_MAPS_ANDROID_KEY na compilação).
// Sem ela, mostra a posição com um botão para a abrir na app de mapas do telemóvel.
const androidWithoutKey = Platform.OS === "android"
  && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient
  && !Constants.expoConfig?.android?.config?.googleMaps?.apiKey;

export function VehicleMap({ vehicle, vehicleLabel, home, school, height = 260 }: VehicleMapProps) {
  const center = vehicle ?? home ?? (school?.lat != null ? school : null) ?? LUANDA;
  if (androidWithoutKey) {
    return (
      <View style={{ minHeight: 120, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 8, justifyContent: "center" }}
        accessibilityLabel="Mapa da viagem">
        <Text style={{ color: colors.text, fontWeight: "600" }}>{vehicle ? `${vehicleLabel}: posição recebida` : "À espera da posição da viatura"}</Text>
        {vehicle && (
          <Pressable accessibilityRole="button" onPress={() => Linking.openURL(`geo:${vehicle.lat},${vehicle.lng}?q=${vehicle.lat},${vehicle.lng}(${encodeURIComponent(vehicleLabel)})`)}
            style={{ backgroundColor: colors.ink, borderRadius: radius.md, padding: 12, alignItems: "center" }}>
            <Text style={{ color: "#fff", fontWeight: "700" }}>Abrir no mapa</Text>
          </Pressable>
        )}
      </View>
    );
  }
  return (
    <View style={{ height, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: colors.border }}>
      <MapView
        style={{ flex: 1 }}
        region={{ latitude: center.lat, longitude: center.lng, latitudeDelta: 0.04, longitudeDelta: 0.04 }}
        accessibilityLabel="Mapa da viagem">
        {vehicle && <Marker coordinate={{ latitude: vehicle.lat, longitude: vehicle.lng }} title={vehicleLabel} pinColor={colors.brand} />}
        {home && <Marker coordinate={{ latitude: home.lat, longitude: home.lng }} title="Casa" pinColor={colors.inkSoft} />}
        {school && school.lat != null && <Marker coordinate={{ latitude: school.lat, longitude: school.lng }} title={school.name} pinColor={colors.green} />}
      </MapView>
    </View>
  );
}
