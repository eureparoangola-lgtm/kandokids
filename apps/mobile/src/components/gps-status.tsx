import { Linking, Platform, Pressable, Text, View } from "react-native";
import type { TrackerStatus } from "@/lib/gps/tracker";
import { colors } from "@/lib/theme";

const AMBER = "#B45309";
const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** Estado do GPS da viatura, para o assistente saber se os pais estão a ver a viatura. */
export function GpsStatus({ t }: { t: TrackerStatus }) {
  const now = Date.now();
  let color: string = colors.muted;
  let text = "A ligar GPS…";
  if (t.state === "denied") { color = colors.red; text = "GPS sem permissão. Ative a localização nas definições."; }
  else if (t.state === "error") { color = colors.red; text = "Erro no GPS. Feche e volte a abrir a viagem."; }
  else if (t.state === "on" && t.lastFixAt) {
    const fixAge = now - t.lastFixAt;
    if (fixAge > 60_000) { color = AMBER; text = `● Sem sinal de GPS há ${minutes(fixAge)} min — os pais veem a última posição`; }
    else if (t.pending > 0 && t.offline) {
      color = AMBER; text = `● Sem internet — ${t.pending} ${t.pending === 1 ? "posição guardada" : "posições guardadas"}, enviadas quando a rede voltar`;
    } else { color = colors.green; text = "● GPS ativo — os pais veem a viatura no mapa"; }
  }

  const hint = t.state !== "on" ? null
    : t.mode === "background" ? "Funciona com o ecrã desligado e noutras apps."
    : t.needsAlways ? "Para funcionar com o ecrã desligado, permita a localização «Sempre»."
    : Platform.OS === "web" ? "Mantenha esta página aberta durante a viagem (o ecrã não se desliga)."
    : "Mantenha a Kando Kids aberta durante a viagem (o ecrã não se desliga).";

  return (
    <View style={{ gap: 2 }}>
      <Text testID="gps-state" style={{ color, fontWeight: "600" }}>{text}</Text>
      {hint && <Text style={{ color: colors.muted, fontSize: 13 }}>{hint}</Text>}
      {t.needsAlways && Platform.OS !== "web" && (
        <Pressable onPress={() => Linking.openSettings()} accessibilityRole="button">
          <Text style={{ color: colors.inkSoft, fontWeight: "700", fontSize: 13, marginTop: 2 }}>Abrir definições →</Text>
        </Pressable>
      )}
    </View>
  );
}
