import { ActionForm, inputClass, labelClass } from "@/components/action-form";
import { requirePlatformAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";
import { resolveLimit, resolveRemoval } from "./actions";

type Removal = { id: string; plate: string; nickname: string | null; removal_reason: string | null; removal_requested_at: string | null; companies: { name: string } | null };
type LimitRequest = { id: string; current_limit: number; requested_total: number; message: string | null; created_at: string; companies: { name: string } | null };

export default async function RequestsPage() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const [{ data: removals }, { data: limits }] = await Promise.all([
    supabase.from("vehicles").select("id, plate, nickname, removal_reason, removal_requested_at, companies(name)")
      .eq("status", "removal_pending").order("removal_requested_at").returns<Removal[]>(),
    supabase.from("vehicle_limit_requests").select("id, current_limit, requested_total, message, created_at, companies(name)")
      .eq("status", "pending").order("created_at").returns<LimitRequest[]>(),
  ]);
  const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("pt-AO") : "—");

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Pedidos</h1>
        <p className="mt-1 max-w-2xl text-slate-600">Decisões que só a Kandokids pode tomar.</p>
      </header>

      <section>
        <h2 className="mb-1 font-semibold text-ink-900">Remoção de viaturas</h2>
        <p className="mb-3 text-sm text-slate-500">Até aprovar, a matrícula continua presa à empresa e não pode ser registada noutra.</p>
        {(removals ?? []).length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-500">Sem pedidos.</p> : (
          <ul className="space-y-3">
            {(removals ?? []).map((v) => (
              <li key={v.id} data-testid={`remocao-${v.plate}`} className="rounded-xl border border-brand-400 bg-white p-4">
                <p className="font-semibold">{v.plate}{v.nickname ? ` · ${v.nickname}` : ""} <span className="font-normal text-slate-500">· {v.companies?.name}</span></p>
                <p className="text-sm text-slate-600">Motivo: {v.removal_reason ?? "—"} · pedido a {fmt(v.removal_requested_at)}</p>
                <div className="mt-3 flex flex-wrap items-end gap-4">
                  <ActionForm action={resolveRemoval} submitLabel="Aprovar remoção" variant="brand">
                    <input type="hidden" name="id" value={v.id} /><input type="hidden" name="approve" value="true" />
                  </ActionForm>
                  <ActionForm action={resolveRemoval} submitLabel="Recusar" className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="id" value={v.id} /><input type="hidden" name="approve" value="false" />
                    <input name="note" aria-label="Nota para a empresa" placeholder="Nota (opcional)" className="w-48 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="mb-1 font-semibold text-ink-900">Mais viaturas (plano Pro)</h2>
        <p className="mb-3 text-sm text-slate-500">O plano Pro inclui até 10 viaturas; acima disso, só com aprovação.</p>
        {(limits ?? []).length === 0 ? <p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm text-slate-500">Sem pedidos.</p> : (
          <ul className="space-y-3">
            {(limits ?? []).map((r) => (
              <li key={r.id} className="rounded-xl border border-brand-400 bg-white p-4">
                <p className="font-semibold">{r.companies?.name} <span className="font-normal text-slate-500">· de {r.current_limit} para {r.requested_total} viaturas</span></p>
                {r.message && <p className="text-sm text-slate-600">{r.message}</p>}
                <p className="text-xs text-slate-500">Pedido a {fmt(r.created_at)}</p>
                <div className="mt-3 flex flex-wrap items-end gap-4">
                  <ActionForm action={resolveLimit} submitLabel="Aprovar" variant="brand" className="flex items-end gap-2">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="true" />
                    <label className={labelClass}>Novo limite
                      <input name="total" type="number" min={r.current_limit + 1} defaultValue={r.requested_total} className={`${inputClass} w-28`} />
                    </label>
                  </ActionForm>
                  <ActionForm action={resolveLimit} submitLabel="Recusar" className="flex items-end gap-2">
                    <input type="hidden" name="id" value={r.id} /><input type="hidden" name="approve" value="false" />
                    <input name="note" aria-label="Nota para a empresa" placeholder="Nota (opcional)" className="w-48 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
                  </ActionForm>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
