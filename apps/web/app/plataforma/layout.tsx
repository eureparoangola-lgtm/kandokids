import { AppShell } from "@/components/app-shell";
import { requirePlatformAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "../login/actions";

export const metadata = { title: "Kando Kids — Plataforma" };

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  const session = await requirePlatformAdmin();
  const supabase = await createClient();
  const [{ count }, { count: removals }, { count: limits }] = await Promise.all([
    supabase.from("guardian_addons").select("id", { count: "exact", head: true }).eq("status", "pending_payment"),
    supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("status", "removal_pending"),
    supabase.from("vehicle_limit_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  const items = [
    { href: "/plataforma", label: "Visão geral" },
    { href: "/plataforma/empresas", label: "Empresas" },
    { href: "/plataforma/pedidos", label: "Pedidos", badge: (removals ?? 0) + (limits ?? 0) },
    { href: "/plataforma/encarregados", label: "Encarregados" },
    { href: "/plataforma/extras", label: "Extras", badge: count ?? 0 },
    { href: "/plataforma/definicoes", label: "Definições" },
  ];
  return (
    <AppShell subtitle="Plataforma" items={items} userName={session.fullName} userRole="Equipa Kandokids" signOut={signOut}>
      {children}
    </AppShell>
  );
}
