import Link from "next/link";
import { revalidatePath } from "next/cache";
import { ActionForm, inputClass, labelClass, type ActionState } from "@/components/action-form";
import { DIRECTION_LABELS, TRIP_STATUS_LABELS, type BoardingStatus, type TripDirection, type TripStatus } from "@kandokids/shared";
import { requireManager } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

async function reassignCrew(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  await requireManager();
  const supabase = await createClient();
  const { error } = await supabase.rpc("reassign_trip_crew", {
    p_trip_id: String(formData.get("trip")),
    p_assistant_id: String(formData.get("assistant") ?? "") || null,
    p_driver_id: String(formData.get("driver") ?? "") || null,
    p_from_now_on: formData.get("from_now_on") === "on",
  });
  if (error) return { error: error.message };
  revalidatePath("/painel", "layout");
  return { ok: formData.get("from_now_on") === "on" ? "Equipa trocada hoje e nos próximos dias. A equipa foi avisada." : "Equipa trocada só nesta viagem. A equipa foi avisada." };
}

type TripRow = {
  id: string;
  assistant_id: string | null;
  driver_id: string | null;
  direction: TripDirection;
  status: TripStatus;
  vehicles: { plate: string; nickname: string | null } | null;
  routes: { name: string } | null;
  trip_students: { status: BoardingStatus }[];
};

const STATUS_STYLE: Record<TripStatus, string> = {
  scheduled: "bg-slate-100 text-slate-700",
  in_progress: "bg-green-100 text-green-800",
  completed: "bg-ink-900/10 text-ink-800",
  cancelled: "bg-red-100 text-red-700",
};

export default async function PainelHome() {
  const session = await requireManager();
  const supabase = await createClient();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Luanda" }).format(new Date());

  const [{ data: trips }, { data: incidents }, { data: staff }] = await Promise.all([
    supabase
      .from("trips")
      .select("id, assistant_id, driver_id, direction, status, vehicles(plate, nickname), routes(name), trip_students(status)")
      .eq("company_id", session.companyId)
      .eq("service_date", today)
      .order("direction")
      .returns<TripRow[]>(),
    supabase
      .from("incidents")
      .select("id, type, message, created_at, vehicles(plate)")
      .eq("company_id", session.companyId)
      .is("resolved_at", null)
      .order("created_at", { ascending: false })
      .limit(5)
      .returns<{ id: string; type: string; message: string | null; created_at: string; vehicles: { plate: string } | null }[]>(),
    supabase.from("profiles").select("id, full_name, role").eq("company_id", session.companyId)
      .in("role", ["assistant", "driver", "dispatcher", "company_admin"]).order("full_name")
      .returns<{ id: string; full_name: string; role: string }[]>(),
  ]);
  const people = staff ?? [];
  const nameOf = (id: string | null) => people.find((p) => p.id === id)?.full_name ?? null;
  const assistants = people.filter((p) => p.role !== "driver");
  const drivers = people.filter((p) => p.role === "driver");

  const [{ count: nVehicles }, { count: nStudents }, { count: nRoutes }, { count: nStaff }, { count: nParents }] = await Promise.all([
    supabase.from("vehicles").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("active", true),
    supabase.from("students").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("active", true),
    supabase.from("routes").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).eq("active", true),
    supabase.from("profiles").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).in("role", ["assistant", "driver"]),
    supabase.from("guardian_invites").select("id", { count: "exact", head: true }).eq("company_id", session.companyId).not("accepted_at", "is", null),
  ]);
  const steps = [
    { done: (nVehicles ?? 0) > 0, label: "Adicionar a viatura", href: "/painel/viaturas" },
    { done: (nStudents ?? 0) > 0, label: "Importar ou adicionar os alunos", href: "/painel/alunos" },
    { done: (nStaff ?? 0) > 0, label: "Convidar o assistente da viatura", href: "/painel/equipa" },
    { done: (nRoutes ?? 0) > 0, label: "Criar a rota (viatura + assistente + alunos)", href: "/painel/rotas" },
    { done: (nParents ?? 0) > 0, label: "Convidar os pais por WhatsApp", href: "/painel/alunos" },
  ];
  const all = (trips ?? []).flatMap((t) => t.trip_students);
  const stats = [
    { label: "Viagens hoje", value: trips?.length ?? 0 },
    { label: "Crianças a bordo agora", value: all.filter((s) => s.status === "on_board").length },
    { label: "Entregues", value: all.filter((s) => s.status === "delivered").length },
    { label: "Ausentes hoje", value: all.filter((s) => s.status === "absent").length },
  ];

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Bom dia 👋</h1>
        <p className="text-slate-500">Resumo de hoje, {new Date().toLocaleDateString("pt-AO", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Luanda" })}.</p>
      </header>

      {steps.some((s) => !s.done) && (
        <section className="rounded-xl border border-brand-400 bg-white p-5" aria-labelledby="primeiros-passos">
          <h2 id="primeiros-passos" className="font-semibold text-ink-900">Primeiros passos ({steps.filter((s) => s.done).length}/{steps.length})</h2>
          <ol className="mt-3 space-y-2">
            {steps.map((s, i) => (
              <li key={s.label} className="flex items-center gap-3 text-sm">
                <span className={`grid size-6 place-items-center rounded-full text-xs font-bold ${s.done ? "bg-green-600 text-white" : "bg-slate-100 text-slate-600"}`}>{s.done ? "✓" : i + 1}</span>
                {s.done ? <span className="text-slate-500 line-through">{s.label}</span>
                  : <Link href={s.href} className="font-medium text-ink-800 underline underline-offset-4">{s.label}</Link>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-3xl font-bold text-ink-900">{s.value}</p>
            <p className="text-sm text-slate-500">{s.label}</p>
          </div>
        ))}
      </section>

      {incidents && incidents.length > 0 && (
        <section className="rounded-xl border border-red-200 bg-red-50 p-4">
          <h2 className="font-semibold text-red-800">Incidentes por resolver</h2>
          <ul className="mt-2 space-y-1 text-sm text-red-900">
            {incidents.map((i) => (
              <li key={i.id}>
                <strong>{i.vehicles?.plate}</strong> · {i.message ?? i.type} ·{" "}
                {new Date(i.created_at).toLocaleTimeString("pt-AO", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Luanda" })}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-semibold text-ink-900">Viagens de hoje</h2>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          {(trips ?? []).length === 0 && <p className="p-6 text-sm text-slate-500">Sem viagens agendadas para hoje.</p>}
          <ul className="divide-y divide-slate-100">
            {(trips ?? []).map((t) => {
              const onBoard = t.trip_students.filter((s) => s.status === "on_board").length;
              const total = t.trip_students.filter((s) => s.status !== "transferred").length;
              return (
                <li key={t.id} data-testid={`viagem-${t.vehicles?.plate}-${t.direction}`} className="px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{t.vehicles?.nickname ?? t.vehicles?.plate} <span className="text-slate-400">· {t.vehicles?.plate}</span></p>
                      <p className="text-sm text-slate-500">{t.routes?.name ?? DIRECTION_LABELS[t.direction]}</p>
                      <p className="text-xs text-slate-500">
                        Assistente: <strong className="font-medium text-slate-700">{nameOf(t.assistant_id) ?? "—"}</strong> · Motorista: <strong className="font-medium text-slate-700">{nameOf(t.driver_id) ?? "—"}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <span className="text-slate-600">{onBoard} a bordo · {total} {total === 1 ? "criança" : "crianças"}</span>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[t.status]}`}>{TRIP_STATUS_LABELS[t.status]}</span>
                    </div>
                  </div>
                  {(t.status === "scheduled" || t.status === "in_progress") && (
                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer font-medium text-ink-700 underline-offset-4 hover:underline">Substituir equipa</summary>
                      <ActionForm action={reassignCrew} submitLabel="Trocar equipa" className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3">
                        <input type="hidden" name="trip" value={t.id} />
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className={labelClass}>Assistente
                            <select name="assistant" defaultValue={t.assistant_id ?? ""} className={inputClass}>
                              <option value="">— Nenhum —</option>
                              {assistants.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                            </select>
                          </label>
                          <label className={labelClass}>Motorista
                            <select name="driver" defaultValue={t.driver_id ?? ""} className={inputClass}>
                              <option value="">— Nenhum —</option>
                              {drivers.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                            </select>
                          </label>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-slate-700">
                          <input type="checkbox" name="from_now_on" /> Também nos próximos dias (muda a rota)
                        </label>
                        <p className="text-xs text-slate-500">Sem marcar, a troca é só nesta viagem. Quem entra e quem sai recebe um aviso na app.</p>
                      </ActionForm>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {session.canAdmin && (
        <p className="text-sm text-slate-500">
          Configure o que os encarregados podem usar em <Link href="/painel/funcionalidades" className="font-medium text-ink-700 underline">Funcionalidades</Link>.
        </p>
      )}
    </div>
  );
}
