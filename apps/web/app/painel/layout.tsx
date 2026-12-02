import { ROLE_LABELS } from "@kandokids/shared";
import { AppShell } from "@/components/app-shell";
import { requireManager } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "../login/actions";

const ITEMS = [
  { href: "/painel", label: "Início" },
  { href: "/painel/alunos", label: "Alunos" },
  { href: "/painel/viaturas", label: "Viaturas" },
  { href: "/painel/rotas", label: "Rotas" },
  { href: "/painel/equipa", label: "Equipa" },
  { href: "/painel/funcionalidades", label: "Funcionalidades" },
  { href: "/painel/plano", label: "Plano" },
];
const PAYMENTS = { href: "/painel/pagamentos", label: "Pagamentos" };

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const session = await requireManager();
  const supabase = await createClient();
  const [{ count: vehicles }, { count: students }] = await Promise.all([
    supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("active", true),
    supabase.from("students").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("active", true),
  ]);

  return (
    <AppShell subtitle={session.companyName} items={session.parentPayments ? [...ITEMS.slice(0, 5), PAYMENTS, ...ITEMS.slice(5)] : ITEMS} userName={session.fullName} userRole={ROLE_LABELS[session.role]} signOut={signOut}>
      {!session.plan.isPro && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-400 bg-brand-50 px-4 py-3 text-sm text-ink-900">
          <span>
            <strong>Plano gratuito</strong> · {vehicles ?? 0}/{session.plan.maxVehicles} viatura · {students ?? 0}/{session.plan.maxStudents} alunos
          </span>
          <a href="/painel/plano" className="font-semibold underline underline-offset-4">Passar para o plano Pro</a>
        </div>
      )}
      {children}
    </AppShell>
  );
}
