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
};

export default async function VehiclesPage() {
  const session = await requireManager();
  const supabase = await createClient();
  const { data } = await supabase.from("vehicles")
    .select("id, plate, nickname, model, color, capacity, status, removal_reason, removal_requested_at")
    .eq("company_id", session.companyId).neq("status", "removed").order("plate").returns<Vehicle[]>();
  const vehicles = data ?? [];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Viaturas</h1>
        <p className="mt-1 max-w-2xl text-slate-600">
          Os pais veem o nome e a matrícula para saberem exatamente em que carro está o filho.
          Cada matrícula só pode estar registada numa empresa; a remoção de uma viatura é confirmada pela Kandokids.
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
                  <p className="font-semibold">{v.nickname ?? v.plate} <span className="font-normal text-slate-500">· {v.plate}</span></p>
                  <p className="text-sm text-slate-500">{[v.model, v.color, `${v.capacity} lugares`].filter(Boolean).join(" · ")}</p>
                </div>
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
