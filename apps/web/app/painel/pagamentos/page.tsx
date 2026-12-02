import { formatKz, PAYMENT_METHOD_LABELS } from "@kandokids/shared";
import { ActionForm, inputClass, labelClass } from "@/components/action-form";
import { Stat } from "@/components/stat";
import { requireManager } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { decide, generateCharges, saveSettings, saveStudentFees } from "./actions";

type Charge = {
  id: string; amount_kz: number; due_date: string; status: "pending" | "reported" | "paid" | "cancelled";
  payment_method: string | null; payment_reference: string | null; reported_at: string | null; paid_at: string | null;
  rejection_note: string | null; students: { full_name: string } | null;
};
const STATUS = {
  pending: ["Por pagar", "bg-slate-100 text-slate-700"],
  reported: ["Pago — confirmar", "bg-brand-100 text-ink-900"],
  paid: ["Pago", "bg-green-100 text-green-800"],
  cancelled: ["Anulada", "bg-slate-100 text-slate-400"],
} as const;
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ mes?: string }> }) {
  const session = await requireManager();
  if (!session.parentPayments) {
    return (
      <div className="space-y-3">
        <h1 className="text-2xl font-bold text-ink-900">Pagamentos</h1>
        <p className="max-w-xl text-slate-600">O pagamento da mensalidade na app ainda não está ativo para a sua empresa. Fale com a equipa Kandokids para o ativar.</p>
      </div>
    );
  }
  const { mes } = await searchParams;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date());
  const month = /^\d{4}-\d{2}$/.test(mes ?? "") ? mes! : today.slice(0, 7);
  const period = `${month}-01`;
  const [y, m] = month.split("-").map(Number);
  const prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, "0")}`;
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}`;

  const supabase = await createClient();
  const [{ data: settings }, { data: charges }, { data: students }] = await Promise.all([
    supabase.from("company_payment_settings").select("*").eq("company_id", session.companyId).maybeSingle(),
    supabase.from("tuition_charges")
      .select("id, amount_kz, due_date, status, payment_method, payment_reference, reported_at, paid_at, rejection_note, students(full_name)")
      .eq("company_id", session.companyId).eq("period", period).returns<Charge[]>(),
    supabase.from("students").select("id, full_name, monthly_fee_kz").eq("company_id", session.companyId).eq("active", true).order("full_name"),
  ]);
  const list = (charges ?? []).sort((a, b) => (a.status === "reported" ? -1 : b.status === "reported" ? 1 : (a.students?.full_name ?? "").localeCompare(b.students?.full_name ?? "")));
  const live = list.filter((c) => c.status !== "cancelled");
  const sum = (xs: Charge[]) => xs.reduce((s, c) => s + Number(c.amount_kz), 0);
  const ready = Boolean(settings?.iban || settings?.mcx_express_phone) && Number(settings?.monthly_fee_kz) > 0;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Pagamentos</h1>
        <p className="mt-1 max-w-2xl text-slate-600">
          Os encarregados veem a mensalidade e os seus dados bancários na app, pagam e avisam. Confirme quando o dinheiro entrar na conta.
        </p>
      </header>

      {!ready && (
        <p className="rounded-xl border border-brand-400 bg-brand-50 px-4 py-3 text-sm text-ink-900">
          Primeiro preencha os <strong>dados bancários</strong> e a <strong>mensalidade</strong> abaixo.
        </p>
      )}

      {ready && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Mês" className="flex items-center gap-2">
              <a href={`?mes=${prev}`} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" aria-label="Mês anterior">←</a>
              <h2 className="min-w-40 text-center font-semibold capitalize text-ink-900">{MONTHS[m - 1]} {y}</h2>
              <a href={`?mes=${next}`} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm" aria-label="Mês seguinte">→</a>
            </nav>
            <ActionForm action={generateCharges} submitLabel="Criar mensalidades deste mês" variant="brand">
              <input type="hidden" name="period" value={period} />
            </ActionForm>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="A receber" value={formatKz(sum(live))} />
            <Stat label="Recebido" value={formatKz(sum(live.filter((c) => c.status === "paid")))} />
            <Stat label="Por confirmar" value={live.filter((c) => c.status === "reported").length} highlight={live.some((c) => c.status === "reported")} />
            <Stat label="Por pagar" value={live.filter((c) => c.status === "pending").length} />
          </div>
          {list.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-500">
              Sem mensalidades neste mês. São criadas automaticamente no dia 1, ou agora com o botão acima.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {list.map((c) => (
                <li key={c.id} data-testid={`mensalidade-${c.students?.full_name}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold">{c.students?.full_name} <span className="font-normal text-slate-500">· {formatKz(c.amount_kz)}</span></p>
                    <p className="text-sm text-slate-500">
                      até {new Date(c.due_date + "T00:00:00").toLocaleDateString("pt-AO")}
                      {c.status === "reported" && <> · {PAYMENT_METHOD_LABELS[c.payment_method ?? ""] ?? c.payment_method}{c.payment_reference ? ` · ref. ${c.payment_reference}` : ""}</>}
                      {c.rejection_note && c.status === "pending" && <> · recusado: {c.rejection_note}</>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[c.status][1]}`}>{STATUS[c.status][0]}</span>
                    {(c.status === "reported" || c.status === "pending") && (
                      <ActionForm action={decide} submitLabel="Confirmar pagamento">
                        <input type="hidden" name="id" value={c.id} /><input type="hidden" name="action" value="confirm" />
                      </ActionForm>
                    )}
                    {c.status === "reported" && (
                      <details className="text-sm">
                        <summary className="cursor-pointer text-slate-500 underline">Recusar</summary>
                        <ActionForm action={decide} submitLabel="Recusar" className="mt-2 flex items-end gap-2">
                          <input type="hidden" name="id" value={c.id} /><input type="hidden" name="action" value="reject" />
                          <input name="note" required aria-label="Motivo" placeholder="ex.: não recebido" className="w-44 rounded-lg border border-slate-300 px-2 py-1 text-sm" />
                        </ActionForm>
                      </details>
                    )}
                    {c.status === "pending" && (
                      <ActionForm action={decide} submitLabel="Anular" variant="danger-link">
                        <input type="hidden" name="id" value={c.id} /><input type="hidden" name="action" value="cancel" />
                      </ActionForm>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-1 font-semibold text-ink-900">Dados bancários e mensalidade</h2>
        <p className="mb-4 text-sm text-slate-500">Mostrados aos encarregados na app, para pagarem diretamente à empresa.</p>
        <ActionForm action={saveSettings} submitLabel="Guardar" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Banco<input name="bank_name" defaultValue={settings?.bank_name ?? ""} className={inputClass} placeholder="ex.: BAI" /></label>
            <label className={labelClass}>Titular da conta<input name="account_holder" defaultValue={settings?.account_holder ?? ""} className={inputClass} /></label>
            <label className={labelClass}>IBAN<input name="iban" defaultValue={settings?.iban ?? ""} className={inputClass} placeholder="AO06 …" /></label>
            <label className={labelClass}>Número Multicaixa Express<input name="mcx_express_phone" type="tel" defaultValue={settings?.mcx_express_phone ?? ""} className={inputClass} placeholder="9XX XXX XXX" /></label>
            <label className={labelClass}>Mensalidade por aluno (Kz)<input name="monthly_fee_kz" type="number" min={0} step={500} defaultValue={settings?.monthly_fee_kz ?? ""} className={inputClass} /></label>
            <label className={labelClass}>Pagar até ao dia<input name="due_day" type="number" min={1} max={28} defaultValue={settings?.due_day ?? 5} className={inputClass} /></label>
          </div>
          <label className={labelClass}>Instruções para os pais (opcional)
            <textarea name="instructions" rows={2} defaultValue={settings?.instructions ?? ""} className={inputClass} placeholder="ex.: indique o nome do aluno no descritivo da transferência" />
          </label>
        </ActionForm>
      </section>

      {(students ?? []).length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="mb-1 font-semibold text-ink-900">Valor por aluno</h2>
          <p className="mb-4 text-sm text-slate-500">Deixe vazio para usar a mensalidade geral{settings?.monthly_fee_kz ? ` (${formatKz(settings.monthly_fee_kz)})` : ""}. Aplica-se às próximas mensalidades.</p>
          <ActionForm action={saveStudentFees} submitLabel="Guardar valores" className="space-y-4">
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {(students ?? []).map((s) => (
                <label key={s.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate">{s.full_name}</span>
                  <input name={`fee:${s.id}`} type="number" min={0} step={500} defaultValue={s.monthly_fee_kz ?? ""} aria-label={`Mensalidade de ${s.full_name}`}
                    placeholder={settings?.monthly_fee_kz ? String(settings.monthly_fee_kz) : "—"} className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-right" />
                </label>
              ))}
            </div>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
