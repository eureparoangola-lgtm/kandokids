import { revalidatePath } from "next/cache";
import { formatKz } from "@kandokids/shared";
import { ActionForm, inputClass, labelClass, type ActionState } from "@/components/action-form";
import { requireManager } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

async function requestPro(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_pro_plan", { p_message: String(formData.get("message") ?? "").trim() || null });
  return error ? { error: error.message } : { ok: "Pedido enviado. A equipa Kandokids vai contactá-lo pelo telefone da empresa." };
}

async function requestVehicles(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_more_vehicles", {
    p_total: Number(formData.get("total")), p_message: String(formData.get("message") ?? "").trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/painel/plano");
  return { ok: "Pedido enviado à Kandokids." };
}

export default async function PlanPage() {
  const session = await requireManager();
  const supabase = await createClient();
  const [{ data: price }, { data: requests }, { count: vehicles }] = await Promise.all([
    supabase.from("platform_settings").select("value").eq("key", "pro_price_kz").maybeSingle(),
    supabase.from("vehicle_limit_requests").select("id, requested_total, status, created_at, note")
      .eq("company_id", session.companyId).order("created_at", { ascending: false }).limit(5),
    supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("active", true),
  ]);
  const proPrice = Number(price?.value ?? 475000);
  const pending = (requests ?? []).find((r) => r.status === "pending");

  const rows = [
    ["Preço", "Grátis", `${formatKz(proPrice)} / mês`],
    ["Viaturas", "1", "Até 10 (mais a pedido)"],
    ["Alunos", "Até 15", "Ilimitados"],
    ["Todas as funcionalidades (mapa, PIN, SOS, mensagens…)", "✓", "✓"],
    ["Anúncios", "Nenhum", "Nenhum"],
    ["Apoio prioritário", "—", "✓"],
  ];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Plano</h1>
        <p className="mt-1 text-slate-600">
          Está no plano <strong>{session.plan.isPro ? "Pro" : "gratuito"}</strong> · {vehicles ?? 0} de {session.plan.maxVehicles} viaturas
          {session.plan.isPro && session.plan.proUntil && <> · pago até <strong>{new Date(session.plan.proUntil + "T00:00:00").toLocaleDateString("pt-AO")}</strong></>}.
        </p>
      </header>
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wider text-slate-500">
            <tr><th className="px-4 py-3"></th><th className="px-4 py-3">Gratuito</th><th className="px-4 py-3 text-ink-900">Pro</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(([label, free, pro]) => (
              <tr key={label}><td className="px-4 py-3">{label}</td><td className="px-4 py-3">{free}</td><td className="px-4 py-3 font-semibold">{pro}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      {!session.plan.isPro && session.canAdmin && (
        <section className="rounded-xl border border-brand-400 bg-brand-50 p-5">
          <h2 className="font-semibold text-ink-900">Pedir o plano Pro</h2>
          <p className="mb-4 mt-1 text-sm text-slate-600">{formatKz(proPrice)} por mês. A equipa Kandokids contacta-o para combinar o pagamento.</p>
          <ActionForm action={requestPro} submitLabel="Pedir plano Pro" variant="brand" className="space-y-3">
            <label className={labelClass}>Mensagem (opcional)
              <textarea name="message" rows={2} className={inputClass} placeholder="ex.: temos 4 viaturas e 60 alunos" />
            </label>
          </ActionForm>
        </section>
      )}

      {session.plan.isPro && session.canAdmin && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-semibold text-ink-900">Precisa de mais viaturas?</h2>
          <p className="mb-4 mt-1 text-sm text-slate-600">O seu limite atual é de {session.plan.maxVehicles} viaturas. Peça um limite maior à Kandokids.</p>
          {pending ? (
            <p role="status" className="rounded-lg bg-brand-50 px-3 py-2 text-sm text-ink-900">
              Pedido de {pending.requested_total} viaturas enviado a {new Date(pending.created_at).toLocaleDateString("pt-AO")}: a aguardar resposta.
            </p>
          ) : (
            <ActionForm action={requestVehicles} submitLabel="Pedir mais viaturas" className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <label className={labelClass}>Total de viaturas
                  <input name="total" type="number" required min={(session.plan.maxVehicles ?? 10) + 1} defaultValue={(session.plan.maxVehicles ?? 10) + 2} className={inputClass} />
                </label>
                <label className={labelClass}>Motivo (opcional)
                  <input name="message" className={inputClass} placeholder="ex.: novo contrato com uma escola" />
                </label>
              </div>
            </ActionForm>
          )}
          {(requests ?? []).filter((r) => r.status !== "pending").slice(0, 3).map((r) => (
            <p key={r.id} className="mt-2 text-xs text-slate-500">
              {new Date(r.created_at).toLocaleDateString("pt-AO")}: {r.requested_total} viaturas — {r.status === "approved" ? "aprovado" : "recusado"}{r.note ? ` (${r.note})` : ""}
            </p>
          ))}
        </section>
      )}
    </div>
  );
}
