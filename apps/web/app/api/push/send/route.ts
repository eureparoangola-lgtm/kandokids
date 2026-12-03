import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config";

// Recebe as notificações da base de dados (pg_net) e envia-as como push aos telemóveis.
// Só aceita pedidos assinados com o par de chaves VAPID guardado na base de dados.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  vapid: { publicKey: string; privateKey: string; subject: string };
  subscriptions: { endpoint: string; keys: { p256dh: string; auth: string } }[];
  payload: { title: string; body: string; url: string; tag?: string; urgent?: boolean };
};

const db = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
let cached: { key: string | null; at: number } | null = null;

async function knownPublicKey() {
  if (cached && Date.now() - cached.at < 60_000) return cached.key;
  const { data } = await db.rpc("get_push_public_key");
  cached = { key: (data as string | null) ?? null, at: Date.now() };
  return cached.key;
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }
  const { vapid, subscriptions, payload } = body ?? ({} as Body);
  if (!vapid?.publicKey || !vapid.privateKey || !Array.isArray(subscriptions) || !payload?.title) {
    return Response.json({ error: "Pedido incompleto" }, { status: 400 });
  }
  // Sem a chave privada certa (a que corresponde à chave pública da Kandokids) não há envio.
  if (vapid.publicKey !== (await knownPublicKey())) {
    cached = null;
    return Response.json({ error: "Chaves desconhecidas" }, { status: 403 });
  }

  const proof = createHash("sha256").update(vapid.privateKey).digest("hex");
  const message = JSON.stringify({ title: payload.title, body: payload.body, url: payload.url, tag: payload.tag });
  let sent = 0, gone = 0, failed = 0;

  await Promise.all(subscriptions.slice(0, 50).map(async (sub) => {
    try {
      await sendNotification(sub, message, {
        vapidDetails: vapid,
        TTL: 60 * 60 * 6,
        urgency: payload.urgent ? "high" : "normal",
      });
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        gone++;
        await db.rpc("push_subscription_gone", { p_endpoint: sub.endpoint, p_proof: proof });
      } else {
        failed++;
        console.error("push falhou", status, (e as Error).message);
      }
    }
  }));
  return Response.json({ sent, gone, failed });
}
