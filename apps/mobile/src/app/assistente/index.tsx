import { DIRECTION_LABELS, TRIP_STATUS_LABELS } from "@kandokids/shared";
import { Stack, router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { errorMessage, supabase } from "@/lib/supabase";
import { Pressable, Text, View } from "react-native";
import { PushCard } from "@/components/push-card";
import { Badge, Banner, Button, Card, Icon, Loading, Muted, Screen, SectionLabel, Title } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { syncTracking } from "@/lib/gps/tracker";
import { colors, space } from "@/lib/theme";
import type { CrewTrip } from "@/lib/types";
import { useRpc } from "@/lib/use-rpc";

const STATUS_COLORS = {
  scheduled: { bg: "#F1F5F9", fg: colors.muted },
  in_progress: { bg: colors.greenSoft, fg: colors.green },
  completed: { bg: "#E0E7FF", fg: colors.inkSoft },
  cancelled: { bg: colors.redSoft, fg: colors.red },
} as const;

export default function CrewHome() {
  const { profile, signOut } = useAuth();
  const { data, error, loading } = useRpc<CrewTrip[]>("get_crew_trips", undefined, { pollSeconds: 30 });
  useEffect(() => { if (data) void syncTracking(data); }, [data]);
  const [suspended, setSuspended] = useState(false);
  useFocusEffect(useCallback(() => {
    if (!profile?.company_id) return;
    supabase.from("companies").select("license_status").eq("id", profile.company_id).single()
      .then(({ data: c }) => setSuspended(c?.license_status === "suspended"));
  }, [profile?.company_id]));

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable accessibilityLabel="Notificações" onPress={() => router.push("/encarregado/notificacoes")} style={{ paddingHorizontal: 8 }}>
              <Icon name="notifications-outline" size={24} color="#fff" />
            </Pressable>
          ),
        }}
      />
      <Title>Bom dia, {profile?.full_name.split(" ")[0]}</Title>
      <Muted>As suas viagens de hoje.</Muted>
      <PushCard audience="crew" />
      {suspended && <Banner>A conta da empresa está suspensa pela Kandokids. Não é possível iniciar viagens. Fale com o administrador da empresa.</Banner>}
      {error && <Banner>{error}</Banner>}
      {loading && !data && <Loading />}
      {data?.length === 0 && <Card><Muted>Não tem viagens atribuídas hoje.</Muted></Card>}

      {data?.map((t) => (
        <Card key={t.trip_id} testID={`trip-${t.trip_id}`} onPress={() => router.push(`/assistente/viagem/${t.trip_id}`)}
          style={t.status === "in_progress" ? { borderColor: colors.green, borderWidth: 2 } : undefined}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: colors.muted }}>
              {DIRECTION_LABELS[t.direction].toUpperCase()}
              {t.scheduled_time ? ` · ${t.scheduled_time.slice(0, 5)}` : ""}
            </Text>
            <Badge label={TRIP_STATUS_LABELS[t.status]} {...STATUS_COLORS[t.status]} />
          </View>
          <Text style={{ fontSize: 18, fontWeight: "700", color: colors.ink }}>{t.route_name ?? DIRECTION_LABELS[t.direction]}</Text>
          <Muted>{t.vehicle.nickname ? `${t.vehicle.nickname} · ` : ""}{t.vehicle.plate}</Muted>
          <View style={{ flexDirection: "row", gap: space.lg, marginTop: space.xs }}>
            <Stat n={t.total - t.absent} label="crianças" />
            <Stat n={t.on_board} label="a bordo" />
            <Stat n={t.delivered} label="entregues" />
            {t.absent > 0 && <Stat n={t.absent} label="ausentes" />}
          </View>
        </Card>
      ))}

      <TakeoverSection />

      <SectionLabel>Outros</SectionLabel>
      <Button title="Mensagens dos pais" icon="chatbubbles-outline" variant="secondary" onPress={() => router.push("/assistente/mensagens")} />
      <Button title="Terminar sessão" variant="ghost" onPress={signOut} />
    </Screen>
  );
}

type TakeoverTrip = {
  trip_id: string; direction: keyof typeof DIRECTION_LABELS; status: keyof typeof TRIP_STATUS_LABELS;
  route_name: string | null; scheduled_time: string | null;
  vehicle: { id: string; plate: string; nickname: string | null };
  assistant_name: string | null; driver_name: string | null;
};

/** Se alguém da equipa faltar: assumir uma viagem de hoje (só se a empresa ativou a funcionalidade). */
function TakeoverSection() {
  const { profile } = useAuth();
  const { data, reload } = useRpc<TakeoverTrip[]>("get_takeover_trips", undefined, { pollSeconds: 60 });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!data?.length) return null;
  const replaces = profile?.role === "driver" ? "o motorista" : "o assistente";

  async function takeOver(id: string) {
    setBusy(true);
    setErr(null);
    const { error } = await supabase.rpc("take_over_trip", { p_trip_id: id });
    setBusy(false);
    if (error) {
      setErr(errorMessage(error));
      return;
    }
    setConfirming(null);
    await reload();
    router.push(`/assistente/viagem/${id}`);
  }

  return (
    <>
      <SectionLabel>Outras viagens de hoje</SectionLabel>
      <Muted>Se um colega faltar, pode assumir a viagem dele. A gestão é avisada.</Muted>
      {err && <Banner>{err}</Banner>}
      {data.map((t) => (
        <Card key={t.trip_id} testID={`takeover-${t.trip_id}`}>
          <Text style={{ fontSize: 13, fontWeight: "700", color: colors.muted }}>
            {DIRECTION_LABELS[t.direction].toUpperCase()}
            {t.scheduled_time ? ` · ${t.scheduled_time.slice(0, 5)}` : ""} · {TRIP_STATUS_LABELS[t.status]}
          </Text>
          <Text style={{ fontSize: 17, fontWeight: "700", color: colors.ink }}>{t.route_name ?? DIRECTION_LABELS[t.direction]}</Text>
          <Muted>{t.vehicle.nickname ? `${t.vehicle.nickname} · ` : ""}{t.vehicle.plate}</Muted>
          <Muted>Assistente: {t.assistant_name ?? "—"} · Motorista: {t.driver_name ?? "—"}</Muted>
          {confirming === t.trip_id ? (
            <View style={{ gap: space.xs, marginTop: space.xs }}>
              <Text style={{ color: colors.ink }}>Vai ficar como {replaces} desta viagem hoje. Confirma?</Text>
              <Button title="Sim, assumir a viagem" loading={busy} onPress={() => takeOver(t.trip_id)} />
              <Button title="Cancelar" variant="ghost" onPress={() => setConfirming(null)} />
            </View>
          ) : (
            <Button title="Assumir esta viagem" icon="swap-horizontal-outline" variant="secondary" style={{ marginTop: space.xs }}
              onPress={() => { setErr(null); setConfirming(t.trip_id); }} />
          )}
        </Card>
      ))}
    </>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View>
      <Text style={{ fontSize: 20, fontWeight: "800", color: colors.ink }}>{n}</Text>
      <Muted>{label}</Muted>
    </View>
  );
}
