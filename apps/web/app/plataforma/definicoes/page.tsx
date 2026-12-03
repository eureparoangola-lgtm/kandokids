import { revalidatePath } from "next/cache";
import { generateVAPIDKeys } from "web-push";
import { siteOrigin } from "@/lib/origin";
import { ActionForm, inputClass, labelClass, type ActionState } from "@/components/action-form";
import { requirePlatformAdmin } from "@/lib/session";
import { createClient } from "@/lib/supabase/server";

const KEYS = ["payment_instructions", "support_phone", "support_whatsapp", "pro_price_kz"] as const;

async function saveSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { error } = await supabase.from("platform_settings").upsert(
    KEYS.map((key) => ({ key, value: String(formData.get(key) ?? "").trim(), updated_at: new Date().toISOString() })));
  if (error) return { error: error.message };
  revalidatePath("/plataforma/definicoes");
  return { ok: "Definições guardadas." };
}

async function enablePush(_prev: ActionState): Promise<ActionState> {
  "use server";
  await requirePlatformAdmin();
  const origin = await siteOrigin();
  const keys = generateVAPIDKeys();
  const supabase = await createClient();
  const { error } = await supabase.rpc("platform_configure_push", {
    p_public: keys.publicKey, p_private: keys.privateKey,
    p_subject: origin.startsWith("https://") ? origin : "mailto:notificacoes@kandokids.local",
    p_dispatch_url: `${origin}/api/push/send`, p_app_base: "/app",
  });
  if (error) return { error: error.message };
  revalidatePath("/plataforma/definicoes");
  return { ok: "Notificações push ativas. Os pais e assistentes já podem ativá-las na app." };
}

type PushStatus = { configured: boolean; dispatch_url: string | null; updated_at: string | null; devices: number; users: number };

export default async function SettingsPage() {
  await requirePlatformAdmin();
  const supabase = await createClient();
  const { data } = await supabase.from("platform_settings").select("key, value");
  const v = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
  const { data: pushData } = await supabase.rpc("platform_push_status");
  const push = pushData as PushStatus | null;

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-ink-900">Definições</h1>
        <p className="mt-1 text-slate-600">Informação mostrada aos encarregados e às empresas.</p>
      </header>
      <section className="rounded-xl border border-slate-200 bg-white p-5" aria-labelledby="push-title">
        <h2 id="push-title" className="font-semibold text-ink-900">Notificações no ecrã do telemóvel</h2>
        {push?.configured ? (
          <p className="mt-1 text-sm text-slate-600">
            <span className="font-semibold text-green-700">Ativas</span> · enviadas por {push.dispatch_url} ·{" "}
            {push.users} {push.users === 1 ? "utilizador" : "utilizadores"} em {push.devices} {push.devices === 1 ? "dispositivo" : "dispositivos"}
          </p>
        ) : (
          <p className="mt-1 text-sm text-slate-600">Ainda não estão ativas. Um clique cria as chaves de segurança; depois cada pai ou assistente ativa no seu telemóvel.</p>
        )}
        <ActionForm action={enablePush} submitLabel={push?.configured ? "Gerar novas chaves (os dispositivos têm de reativar)" : "Ativar notificações push"}
          variant={push?.configured ? "danger-link" : "brand"} className="mt-4">
          <span />
        </ActionForm>
        <p className="mt-3 text-xs text-slate-500">Faça isto a partir do endereço definitivo do site (o envio usa este endereço). Ao mudar de servidor ou de domínio, volte a clicar.</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <ActionForm action={saveSettings} submitLabel="Guardar" className="space-y-4">
          <label className={labelClass}>Instruções de pagamento dos extras (aparecem na app dos pais)
            <textarea name="payment_instructions" rows={4} defaultValue={v.payment_instructions} className={inputClass}
              placeholder="ex.: Pague por Multicaixa Express para o número 9XX XXX XXX (Kandokids) e envie o comprovativo por WhatsApp." />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelClass}>Telefone de apoio<input name="support_phone" type="tel" defaultValue={v.support_phone} className={inputClass} placeholder="+244 9XX XXX XXX" /></label>
            <label className={labelClass}>WhatsApp de apoio<input name="support_whatsapp" type="tel" defaultValue={v.support_whatsapp} className={inputClass} placeholder="+244 9XX XXX XXX" /></label>
            <label className={labelClass}>Preço mensal do plano Pro (Kz)<input name="pro_price_kz" type="number" min={0} step={1000} defaultValue={v.pro_price_kz ?? "475000"} className={inputClass} /></label>
          </div>
        </ActionForm>
      </section>
    </div>
  );
}
