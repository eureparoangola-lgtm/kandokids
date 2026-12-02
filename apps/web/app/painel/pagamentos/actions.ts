"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { requireManager } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim() || null;

export async function saveSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireManager();
  if (!session.canAdmin) return { error: "Apenas o administrador pode alterar os dados bancários." };
  const fee = Number(formData.get("monthly_fee_kz"));
  const supabase = await createClient();
  const { error } = await supabase.from("company_payment_settings").upsert({
    company_id: session.companyId,
    bank_name: text(formData, "bank_name"),
    account_holder: text(formData, "account_holder"),
    iban: text(formData, "iban")?.toUpperCase() ?? null,
    mcx_express_phone: text(formData, "mcx_express_phone"),
    instructions: text(formData, "instructions"),
    monthly_fee_kz: fee > 0 ? fee : null,
    due_day: Number(formData.get("due_day") || 5),
    updated_at: new Date().toISOString(),
  });
  if (error) return { error: error.message };
  revalidatePath("/painel/pagamentos");
  return { ok: "Dados guardados." };
}

export async function saveStudentFees(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireManager();
  const supabase = await createClient();
  for (const [key, value] of formData.entries()) {
    if (!key.startsWith("fee:")) continue;
    const fee = Number(value);
    const { error } = await supabase.from("students").update({ monthly_fee_kz: String(value).trim() && fee > 0 ? fee : null }).eq("id", key.slice(4));
    if (error) return { error: error.message };
  }
  revalidatePath("/painel/pagamentos");
  return { ok: "Valores guardados." };
}

export async function generateCharges(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const session = await requireManager();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generate_monthly_charges", {
    p_company_id: session.companyId, p_period: String(formData.get("period")),
  });
  if (error) return { error: error.message };
  revalidatePath("/painel/pagamentos");
  return { ok: data === 0 ? "As mensalidades deste mês já existiam." : `${data} mensalidade(s) criada(s). Os encarregados foram avisados.` };
}

export async function decide(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireManager();
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const action = String(formData.get("action"));
  const { error } = action === "cancel"
    ? await supabase.rpc("cancel_tuition_charge", { p_charge_id: id })
    : await supabase.rpc("confirm_tuition_payment", { p_charge_id: id, p_confirm: action === "confirm", p_note: text(formData, "note") });
  if (error) return { error: error.message };
  revalidatePath("/painel/pagamentos");
  return { ok: action === "confirm" ? "Pagamento confirmado." : action === "cancel" ? "Mensalidade anulada." : "Pagamento recusado." };
}
