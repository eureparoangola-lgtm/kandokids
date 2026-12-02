import { useCallback, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { Text, View } from "react-native";
import { Card, Icon, Loading, Muted, Screen, type IconName } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { minutesAgo } from "@/lib/format";
import { supabase } from "@/lib/supabase";
import { colors } from "@/lib/theme";
import { useRealtime } from "@/lib/use-rpc";

interface Notification { id: string; type: string; title: string; body: string; created_at: string; read_at: string | null; data: { conversation_id?: string } }

const ICONS: Record<string, { icon: IconName; color: string }> = {
  picked_up: { icon: "bus-outline", color: colors.inkSoft },
  delivered: { icon: "checkmark-circle-outline", color: colors.green },
  proximity: { icon: "location-outline", color: colors.inkSoft },
  vehicle_changed: { icon: "swap-horizontal-outline", color: colors.inkSoft },
  speeding: { icon: "speedometer-outline", color: colors.red },
  no_show: { icon: "alert-circle-outline", color: colors.red },
  trip_started: { icon: "play-circle-outline", color: colors.inkSoft },
  message: { icon: "chatbubble-ellipses-outline", color: colors.inkSoft },
  student_absent: { icon: "remove-circle-outline", color: colors.muted },
  student_absence_cancelled: { icon: "refresh-circle-outline", color: colors.inkSoft },
  tuition_due: { icon: "wallet-outline", color: colors.brand },
  tuition_reported: { icon: "wallet-outline", color: colors.brand },
  tuition_paid: { icon: "checkmark-circle-outline", color: colors.green },
  tuition_rejected: { icon: "alert-circle-outline", color: colors.red },
  addon_activated: { icon: "sparkles-outline", color: colors.brand },
  addons_extended: { icon: "sparkles-outline", color: colors.brand },
  pin_changed: { icon: "lock-closed-outline", color: colors.inkSoft },
  pin_failed: { icon: "warning-outline", color: colors.red },
  service_paused: { icon: "pause-circle-outline", color: colors.red },
  service_restored: { icon: "play-circle-outline", color: colors.green },
};

export default function Notifications() {
  const { profile } = useAuth();
  const [items, setItems] = useState<Notification[] | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase.from("notifications").select("id, type, title, body, created_at, read_at, data")
      .order("created_at", { ascending: false }).limit(50);
    setItems((data as Notification[]) ?? []);
    await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));
  useRealtime("notifications", profile ? `recipient_id=eq.${profile.id}` : undefined, load, !!profile);

  return (
    <Screen>
      {!items && <Loading />}
      {items?.length === 0 && <Card><Muted>Ainda não há notificações.</Muted></Card>}
      {items?.map((n) => (
        <Card key={n.id} style={!n.read_at ? { borderColor: colors.brand, borderWidth: 2 } : undefined}
          onPress={n.data?.conversation_id ? () => router.push({ pathname: "/conversa/[id]", params: { id: n.data.conversation_id! } })
            : n.type.startsWith("tuition_") ? () => router.push("/encarregado/pagamentos") : undefined}>
          <View style={{ flexDirection: "row", gap: 12 }}>
            {(() => {
              const meta = ICONS[n.type] ?? (n.type.startsWith("incident_")
                ? { icon: "megaphone-outline" as IconName, color: colors.red } : { icon: "notifications-outline" as IconName, color: colors.inkSoft });
              return (
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center" }}>
                  <Icon name={meta.icon} size={22} color={meta.color} />
                </View>
              );
            })()}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontWeight: "700", color: colors.ink }}>{n.title}</Text>
              <Text style={{ color: colors.text }}>{n.body}</Text>
              <Muted>{minutesAgo(n.created_at)}</Muted>
            </View>
          </View>
        </Card>
      ))}
    </Screen>
  );
}
