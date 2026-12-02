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

type Vehicle = {
  id: string; plate: string; nickname: string | null; model: string | null; color: string | null; capacity: number;
  status: "active" | "removal_pending" | "removed"; removal_reason: string | null; removal_requested_at: string | null;
  is_main: boolean;
};

export default async function VehiclesPage() {
  const session = await requireManager();
  const supabase = await createClient();
  const { data } = await supabase.from("vehicles")
    .select("id, plate, nickname, model, color, capacity, status, removal_reason, removal_requested_at, is_main")
    .eq("company_id", session.companyId).neq("status", "removed").order("is_main", { ascending: false }).order("plate").returns<Vehicle[]>();
  const vehicles = data ?? [];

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
          <p className="mt-2 text-sm text-slate-500">{vehicles.length} de {session.plan.maxVehicles} viaturas do seu plano.</p>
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
                    {!v.is_main && !session.plan.isPro && <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-800">SEM SERVIÇO PARA OS PAIS</span>}
                  </p>
                  <p className="text-sm text-slate-500">{[v.model, v.color, `${v.capacity} lugares`].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                {!v.is_main && v.status === "active" && session.plan.isPro && (
                  <ActionForm action={makeMain} submitLabel="Tornar principal">
                    <input type="hidden" name="id" value={v.id} />
                  </ActionForm>
                )}
                {v.status === "removal_pending" ? (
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
