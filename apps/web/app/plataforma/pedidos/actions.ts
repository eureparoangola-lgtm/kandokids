"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/components/action-form";
import { requirePlatformAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

export async function resolveRemoval(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const approve = formData.get("approve") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_resolve_vehicle_removal", {
    p_vehicle_id: String(formData.get("id")), p_approve: approve, p_note: String(formData.get("note") ?? "").trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma", "layout");
  return { ok: approve ? "Viatura removida." : "Pedido recusado." };
}

export async function resolveLimit(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePlatformAdmin();
  const approve = formData.get("approve") === "true";
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_resolve_vehicle_limit", {
    p_request_id: String(formData.get("id")), p_approve: approve,
    p_total: Number(formData.get("total")) || null, p_note: String(formData.get("note") ?? "").trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma", "layout");
  return { ok: approve ? "Limite aumentado." : "Pedido recusado." };
}
