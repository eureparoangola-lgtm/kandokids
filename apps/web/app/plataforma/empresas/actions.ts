"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { requirePlatformAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export async function setStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const suspend = formData.get("suspend") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_set_company_status", {
    p_company_id: String(formData.get("company_id")), p_suspend: suspend,
    p_reason: String(formData.get("reason") ?? "").trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma", "layout");
  return { ok: suspend ? "Empresa suspensa." : "Empresa reativada." };
}

export async function setPlan(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const plan = String(formData.get("plan"));
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_set_company_plan", {
    p_company_id: String(formData.get("company_id")), p_plan: plan,
    p_expires_on: String(formData.get("expires_on") ?? "") || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma", "layout");
  return { ok: plan === "pro" ? "Plano Pro ativado." : "Passou para o plano gratuito." };
}

export async function setPayments(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const on = formData.get("on") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_set_feature", {
    p_company_id: String(formData.get("company_id")), p_feature_key: "parent_payments", p_on: on,
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma", "layout");
  return { ok: on ? "Pagamentos na app ativados." : "Pagamentos na app desativados." };
}

export async function extendPro(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("platform_extend_pro", {
    p_company_id: String(formData.get("company_id")), p_months: Number(formData.get("months") ?? 1),
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma", "layout");
  return { ok: `Pro pago até ${new Date(String(data) + "T00:00:00").toLocaleDateString("pt-AO")}.` };
}
