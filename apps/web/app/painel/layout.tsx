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

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date());
  const until = session.plan.proUntil;
  const daysLeft = until ? Math.round((Date.parse(until) - Date.parse(today)) / 864e5) : null;
  const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("pt-AO");

  return (
    <AppShell subtitle={session.companyName} items={session.parentPayments ? [...ITEMS.slice(0, 5), PAYMENTS, ...ITEMS.slice(5)] : ITEMS} userName={session.fullName} userRole={ROLE_LABELS[session.role]} signOut={signOut}>
      {until && daysLeft !== null && daysLeft <= 7 && (
        <div role="status" className={`mb-6 rounded-xl border px-4 py-3 text-sm ${daysLeft < 0 ? "border-red-300 bg-red-50 text-red-900" : "border-brand-400 bg-brand-50 text-ink-900"}`}>
          {daysLeft < 0
            ? <>O mês pago do <strong>plano Pro terminou a {fmt(until)}</strong>. Até renovar, a empresa tem os limites do plano gratuito
                e <strong>só a viatura principal</strong> tem localização, mensagens e avisos para os pais
                {(vehicles ?? 0) > 1 ? ` (os pais das crianças nas outras ${(vehicles ?? 0) - 1} viaturas já foram avisados)` : ""}. Contacte a Kandokids.</>
            : <>O <strong>plano Pro</strong> está pago até <strong>{fmt(until)}</strong>{daysLeft === 0 ? " (hoje)" : ` (${daysLeft} ${daysLeft === 1 ? "dia" : "dias"})`}.
                Sem renovação, só a viatura principal continua com serviço para os pais. Contacte a Kandokids para renovar o próximo mês.</>}
        </div>
      )}
      {!session.plan.isPro && !until && (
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
