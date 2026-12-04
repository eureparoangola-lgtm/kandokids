import type { ConfigContext, ExpoConfig } from "expo/config";

// Extends app.json. EXPO_BASE_URL=/app serves the web version under kandokids.vercel.app/app.
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  // Chave do Google Maps para a app Android instalada (opcional; sem ela o mapa abre na app de mapas).
  android: {
    ...config.android,
    ...(process.env.ANDROID_VERSION_CODE ? { versionCode: Number(process.env.ANDROID_VERSION_CODE) } : {}),
    ...(process.env.GOOGLE_MAPS_ANDROID_KEY ? { config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_ANDROID_KEY } } } : {}),
  },
  experiments: {
    ...config.experiments,
    ...(process.env.EXPO_BASE_URL ? { baseUrl: process.env.EXPO_BASE_URL } : {}),
  },
});
