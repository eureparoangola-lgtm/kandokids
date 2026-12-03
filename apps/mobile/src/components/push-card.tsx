import { useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";
import { Button, Card, Icon, Muted } from "@/components/ui";
import { enablePush, getPushState, type PushState } from "@/lib/push";
import { colors, space } from "@/lib/theme";

/** Convite para ativar as notificações no ecrã do telemóvel (versão web / ecrã principal). */
export function PushCard({ audience }: { audience: "guardian" | "crew" }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    getPushState().then(setState).catch(() => setState("unsupported"));
  }, []);

  if (!state || state === "on" || state === "unsupported" || state === "not-configured") return null;

  async function activate() {
    setBusy(true);
    setError(null);
    try {
      const next = await enablePush();
      setState(next);
      if (next === "off") setError("Não autorizou as notificações. Pode tentar de novo.");
    } catch {
      setError("Não foi possível ativar neste navegador. Tente no Chrome (Android) ou a partir do ecrã principal (iPhone).");
    }
    setBusy(false);
  }

  const why = audience === "guardian"
    ? "Saiba logo quando o seu filho entra na viatura, quando ela está a chegar e quando chega."
    : "Receba no ecrã as mensagens dos pais e as ausências do dia.";

  return (
    <Card testID="push-card" style={{ borderColor: colors.brand, borderWidth: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <Icon name="notifications-outline" size={22} color={colors.brand} />
        <Text style={{ fontSize: 16, fontWeight: "700", color: colors.ink, flex: 1 }}>Receba avisos no telemóvel</Text>
      </View>
      {state === "needs-install" ? (
        <Muted>
          No iPhone, primeiro adicione a Kando Kids ao ecrã principal: toque em Partilhar (o quadrado com a seta) →
          «Adicionar ao ecrã principal». Depois abra a Kando Kids pelo ícone e ative aqui as notificações.
        </Muted>
      ) : state === "denied" ? (
        <Muted>
          As notificações estão bloqueadas neste navegador. Abra as definições do site (o cadeado ao lado do endereço) →
          Notificações → Permitir, e volte a abrir a Kando Kids.
        </Muted>
      ) : (
        <>
          <Muted>{why}</Muted>
          <Button title="Ativar notificações" icon="notifications-outline" variant="brand" loading={busy} onPress={activate} />
        </>
      )}
      {error && <Text style={{ color: colors.red }}>{error}</Text>}
    </Card>
  );
}
