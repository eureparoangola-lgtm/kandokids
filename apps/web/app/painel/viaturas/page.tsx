import { revalidatePath } from "next/cache";
import { ActionForm, inputClass, labelClass, type ActionState } from "@/components/action-form";
import { requireManager } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

async function addVehicle(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  const session = await requireManager();
  const plate = String(formData.get("plate") ?? "").trim().toUpperCase();
  if (!plate) return { error: "Indique a matrícula." };
  const supabase = await createClient();
  const { error } = await supabase.from("vehicles").insert({
    company_id: session.companyId,
    plate,
    nickname: String(formData.get("nickname") ?? "").trim() || null,
    model: String(formData.get("model") ?? "").trim() || null,
    color: String(formData.get("color") ?? "").trim() || null,
    capacity: Number(formData.get("capacity") || 15),
  });
  if (error) return { error: error.message };
  revalidatePath("/painel", "layout");
  return { ok: `Viatura ${plate} adicionada.` };
}

async function makeMain(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_main_vehicle", { p_vehicle_id: String(formData.get("id")) });
  if (error) return { error: error.message };
  revalidatePath("/painel", "layout");
  return { ok: "Viatura principal alterada." };
}

async function requestRemoval(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_vehicle_removal", {
    p_vehicle_id: String(formData.get("id")), p_reason: String(formData.get("reason") ?? "").trim(),
  });
  if (error) return { error: error.message };
  revalidatePath("/painel", "layout");
  return { ok: "Pedido enviado à Kandokids." };
}

function luandaToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date());
}
const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

async function swapVehicle(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  await requireManager();
  const supabase = await createClient();
  const from = String(formData.get("from"));
  const period = String(formData.get("period") ?? "today");
  const today = luandaToday();
  const until = period === "today" ? today : period === "until" ? String(formData.get("until") ?? "") : null;
  if (period === "until" && !until) return { error: "Indique até que dia." };
  let to = String(formData.get("to") ?? "");
  if (to === "new") {
    if (period === "forever") return { error: "Uma viatura de substituição é temporária (até 14 dias). Escolha \"Só hoje\" ou \"Até…\", ou adicione-a como viatura normal." };
    const plate = String(formData.get("new_plate") ?? "").trim().toUpperCase();
    if (!plate) return { error: "Indique a matrícula da viatura de substituição." };
    const { data, error } = await supabase.rpc("add_temporary_vehicle", {
      p_plate: plate, p_until: until!, p_nickname: String(formData.get("new_nickname") ?? ""),
      p_model: String(formData.get("new_model") ?? ""), p_color: String(formData.get("new_color") ?? ""),
      p_capacity: Number(formData.get("new_capacity") || 15),
    });
    if (error) return { error: error.message };
    to = data as string;
  }
  if (!to) return { error: "Escolha a viatura que vai fazer o serviço." };
  const { data, error } = await supabase.rpc("replace_vehicle", {
    p_from: from, p_to: to, p_until: until, p_reason: String(formData.get("reason") ?? ""),
  });
  if (error) return { error: error.message };
  revalidatePath("/painel", "layout");
  const r = data as { trips: number; students: number; notified: number };
  return { ok: `Feito: ${r.students} ${r.students === 1 ? "criança passou" : "crianças passaram"} para a outra viatura (${r.trips} ${r.trips === 1 ? "viagem" : "viagens"}). ${r.notified} ${r.notified === 1 ? "encarregado avisado" : "encarregados avisados"}.` };
}

async function endReplacement(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.rpc("end_vehicle_replacement", { p_replacement_id: String(formData.get("id")) });
  if (error) return { error: error.message };
  revalidatePath("/painel", "layout");
  return { ok: "As crianças voltaram à viatura habitual. Os pais foram avisados." };
}

type Replacement = { id: string; from_vehicle_id: string; to_vehicle_id: string; starts_on: string; ends_on: string | null; reason: string | null };

type Vehicle = {
  id: string; plate: string; nickname: string | null; model: string | null; color: string | null; capacity: number;
  status: "active" | "removal_pending" | "removed"; removal_reason: string | null; removal_requested_at: string | null;
  is_main: boolean; temporary_until: string | null;
};

export default async function VehiclesPage() {
  const session = await requireManager();
  const supabase = await createClient();
  const { data } = await supabase.from("vehicles")
    .select("id, plate, nickname, model, color, capacity, status, removal_reason, removal_requested_at, is_main, temporary_until")
    .eq("company_id", session.companyId).neq("status", "removed").order("is_main", { ascending: false }).order("plate").returns<Vehicle[]>();
  const vehicles = data ?? [];
  const today = luandaToday();
  const { data: reps } = await supabase.from("vehicle_replacements")
    .select("id, from_vehicle_id, to_vehicle_id, starts_on, ends_on, reason")
    .eq("company_id", session.companyId).is("ended_at", null).or(`ends_on.is.null,ends_on.gte.${today}`)
    .order("starts_on").returns<Replacement[]>();
  const replacements = reps ?? [];
  const regular = vehicles.filter((v) => !v.temporary_until);
  const byId = (id: string) => vehicles.find((v) => v.id === id);
  const label = (v?: Vehicle) => (v ? `${v.nickname ?? v.plate} · ${v.plate}` : "—");

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Viaturas</h1>
        <p className="mt-1 max-w-2xl text-slate-600">
          Os pais veem o nome e a matrícula para saberem exatamente em que carro está o filho.
          Cada matrícula só pode estar registada numa empresa; a remoção de uma viatura é confirmada pela Kandokids.
        </p>
        <p className="mt-2 max-w-2xl rounded-lg bg-brand-50 px-3 py-2 text-sm text-ink-900">
          <strong>Viatura principal:</strong> se o plano Pro não for renovado, só a viatura principal continua com localização,
          mensagens e avisos para os pais. Nas outras, os pais deixam de os receber (e são avisados porquê) até a empresa renovar.
          {!session.plan.isPro && vehicles.length > 1 && " Só pode trocar a viatura principal com o plano Pro ativo."}
        </p>
        {session.plan.maxVehicles !== null && (
          <p className="mt-2 text-sm text-slate-500">{regular.length} de {session.plan.maxVehicles} viaturas do seu plano.
            {regular.length < vehicles.length && " As viaturas de substituição não contam."}</p>
        )}
      </header>

      <div className="rounded-xl border border-slate-200 bg-white">
        {vehicles.length === 0 && <p className="p-6 text-sm text-slate-500">Ainda não tem viaturas. Adicione a primeira abaixo.</p>}
        <ul className="divide-y divide-slate-100">
          {vehicles.map((v) => (
            <li key={v.id} data-testid={`viatura-${v.plate}`} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">
                    {v.nickname ?? v.plate} <span className="font-normal text-slate-500">· {v.plate}</span>
                    {v.is_main && <span className="ml-2 rounded-full bg-ink-900 px-2 py-0.5 text-xs font-bold text-white">PRINCIPAL</span>}
                    {v.temporary_until && <span className="ml-2 rounded-full bg-brand-100 px-2 py-0.5 text-xs font-bold text-ink-900">SUBSTITUIÇÃO ATÉ {ddmm(v.temporary_until)}</span>}
                    {!v.is_main && !v.temporary_until && !session.plan.isPro && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">SEM SERVIÇO PARA OS PAIS</span>}
                  </p>
                  <p className="text-sm text-slate-500">{[v.model, v.color, `${v.capacity} lugares`].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                {!v.is_main && !v.temporary_until && v.status === "active" && session.plan.isPro && (
                  <ActionForm action={makeMain} submitLabel="Tornar principal">
                    <input type="hidden" name="id" value={v.id} />
                  </ActionForm>
                )}
                {v.status === "active" && !v.temporary_until && (
                  <SwapForm v={v} others={vehicles.filter((o) => o.id !== v.id && o.status === "active")} today={today} />
                )}
                {v.temporary_until ? null : v.status === "removal_pending" ? (
                  <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-xs font-semibold text-ink-900">Remoção pendente (Kandokids)</span>
                ) : (
                  <details className="text-sm">
                    <summary className="cursor-pointer text-slate-500 underline-offset-4 hover:text-red-700 hover:underline">Remover</summary>
                    <ActionForm action={requestRemoval} submitLabel="Pedir remoção" className="mt-2 flex flex-wrap items-end gap-2">
                      <input type="hidden" name="id" value={v.id} />
                      <label className="text-xs text-slate-600">Motivo
                        <input name="reason" required className="mt-1 block w-56 rounded-lg border border-slate-300 px-2 py-1.5 text-sm" placeholder="ex.: viatura vendida" />
                      </label>
                    </ActionForm>
                  </details>
                )}
                </div>
              </div>
              {v.status === "removal_pending" && v.removal_reason && <p className="mt-1 text-xs text-slate-500">Motivo: {v.removal_reason}</p>}
            </li>
          ))}
        </ul>
      </div>

      {replacements.length > 0 && (
        <section className="rounded-xl border border-brand-400 bg-white p-5" aria-labelledby="substituicoes">
          <h2 id="substituicoes" className="font-semibold text-ink-900">Substituições em curso</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {replacements.map((r) => (
              <li key={r.id} data-testid="substituicao" className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p><strong>{label(byId(r.to_vehicle_id))}</strong> no lugar de <strong>{label(byId(r.from_vehicle_id))}</strong></p>
                  <p className="text-slate-500">{r.ends_on ? (r.ends_on === r.starts_on ? `Só ${ddmm(r.starts_on)}` : `De ${ddmm(r.starts_on)} até ${ddmm(r.ends_on)}`) : `Desde ${ddmm(r.starts_on)}`}{r.reason ? ` · ${r.reason}` : ""}</p>
                </div>
                <ActionForm action={endReplacement} submitLabel="Viatura reparada — terminar">
                  <input type="hidden" name="id" value={r.id} />
                </ActionForm>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="mb-4 font-semibold text-ink-900">Adicionar viatura</h2>
        <ActionForm action={addVehicle} submitLabel="Adicionar viatura" className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Matrícula *<input name="plate" required className={inputClass} placeholder="LD-00-00-AA" /></label>
            <label className={labelClass}>Nome (como os pais a conhecem)<input name="nickname" className={inputClass} placeholder="ex.: Autocarro Azul" /></label>
            <label className={labelClass}>Modelo<input name="model" className={inputClass} placeholder="ex.: Toyota Hiace" /></label>
            <label className={labelClass}>Cor<input name="color" className={inputClass} /></label>
            <label className={labelClass}>Lugares<input name="capacity" type="number" min={1} defaultValue={15} className={inputClass} /></label>
          </div>
        </ActionForm>
      </section>
    </div>
  );
}

function SwapForm({ v, others, today }: { v: Vehicle; others: Vehicle[]; today: string }) {
  return (
    <details className="w-full text-sm sm:w-auto">
      <summary className="cursor-pointer font-medium text-ink-700 underline-offset-4 hover:underline">Trocar viatura</summary>
      <ActionForm action={swapVehicle} submitLabel="Passar as crianças" className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3">
        <input type="hidden" name="from" value={v.id} />
        <p className="text-xs text-slate-600">Avariou ou está em reparação? Todas as crianças de <strong>{v.nickname ?? v.plate}</strong> passam para outra viatura, com a mesma equipa. Os pais recebem um aviso com o nome e a matrícula.</p>
        <label className={labelClass}>Nova viatura
          <select name="to" defaultValue={others[0]?.id ?? "new"} className={inputClass}>
            {others.map((o) => <option key={o.id} value={o.id}>{o.nickname ?? o.plate} · {o.plate}{o.temporary_until ? " (substituição)" : ""}</option>)}
            <option value="new">+ Viatura de substituição (alugada/emprestada)</option>
          </select>
        </label>
        <fieldset className="grid gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-2">
          <legend className="px-1 text-xs text-slate-500">Só se escolher “Viatura de substituição”</legend>
          <label className={labelClass}>Matrícula<input name="new_plate" className={inputClass} placeholder="LD-00-00-AA" /></label>
          <label className={labelClass}>Nome para os pais<input name="new_nickname" className={inputClass} placeholder="ex.: Hiace Branca" /></label>
          <label className={labelClass}>Modelo<input name="new_model" className={inputClass} /></label>
          <label className={labelClass}>Cor<input name="new_color" className={inputClass} /></label>
          <label className={labelClass}>Lugares<input name="new_capacity" type="number" min={1} defaultValue={v.capacity} className={inputClass} /></label>
        </fieldset>
        <fieldset className="space-y-1">
          <legend className="text-sm font-medium text-slate-700">Durante quanto tempo?</legend>
          <label className="flex items-center gap-2"><input type="radio" name="period" value="today" defaultChecked /> Só hoje</label>
          <label className="flex flex-wrap items-center gap-2"><input type="radio" name="period" value="until" /> Até
            <input type="date" name="until" min={today} className="rounded-lg border border-slate-300 px-2 py-1 text-sm" aria-label="Até ao dia" />
            <span className="text-xs text-slate-500">(inclusive; depois volta à viatura habitual)</span>
          </label>
          <label className="flex items-center gap-2"><input type="radio" name="period" value="forever" /> De vez (as rotas passam para a nova viatura)</label>
        </fieldset>
        <label className={labelClass}>Razão (os pais veem)<input name="reason" className={inputClass} placeholder="ex.: avaria no motor" /></label>
      </ActionForm>
    </details>
  );
}
