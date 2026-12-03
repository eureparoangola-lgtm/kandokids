// Notificações push na app web (telemóvel ou computador, incluindo "Adicionar ao ecrã principal").
import { Platform } from "react-native";
import { supabase } from "./supabase";

export type PushState =
  | "unsupported"     // navegador sem suporte (ou app nativa: usará outro método)
  | "not-configured"  // a Kandokids ainda não ativou o envio
  | "needs-install"   // iPhone: tem de abrir a partir do ecrã principal
  | "denied"          // o utilizador recusou nas definições do navegador
  | "off"             // pode ativar
  | "on";             // ativo neste dispositivo

const isWeb = Platform.OS === "web" && typeof window !== "undefined";
const base = () => (isWeb && window.location.pathname.startsWith("/app") ? "/app" : "");

function isIos() {
  return isWeb && /iPad|iPhone|iPod/.test(navigator.userAgent);
}
function isStandalone() {
  return isWeb && (window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
}
function supported() {
  return isWeb && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function keyToBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function registration() {
  return navigator.serviceWorker.register(`${base()}/sw.js`, { scope: `${base()}/` });
}

async function publicKey(): Promise<string | null> {
  const { data } = await supabase.rpc("get_push_public_key");
  return (data as string | null) ?? null;
}

export async function getPushState(): Promise<PushState> {
  if (!isWeb) return "unsupported";
  if (isIos() && !isStandalone()) return "needs-install";
  if (!supported()) return "unsupported";
  if (!(await publicKey())) return "not-configured";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration(`${base()}/`);
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

async function save(sub: PushSubscription) {
  const json = sub.toJSON();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: json.endpoint, p_p256dh: json.keys?.p256dh, p_auth: json.keys?.auth, p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

/** Pede autorização e liga este dispositivo à conta. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return "unsupported";
  const key = await publicKey();
  if (!key) return "not-configured";
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  // Chaves novas na Kandokids: renovar a subscrição.
  const current = sub?.options.applicationServerKey;
  if (sub && current && btoa(String.fromCharCode(...new Uint8Array(current))) !== btoa(String.fromCharCode(...keyToBytes(key)))) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyToBytes(key) });
  await save(sub);
  return "on";
}

/** Ao entrar: se este dispositivo já tem notificações, passa a recebê-las para a conta atual. */
export async function syncPush() {
  try {
    if (!supported() || Notification.permission !== "granted") return;
    await registration();
    const reg = await navigator.serviceWorker.getRegistration(`${base()}/`);
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await save(sub);
    else await enablePush();
  } catch {
    /* sem rede ou sem suporte: tenta de novo na próxima abertura */
  }
}

/** Ao terminar sessão: este dispositivo deixa de receber as notificações desta conta. */
export async function disablePush() {
  try {
    if (!supported()) return;
    const reg = await navigator.serviceWorker.getRegistration(`${base()}/`);
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await supabase.rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch {
    /* ignorar */
  }
}

/** Regista o service worker cedo (para a app ser instalável). */
export function registerServiceWorker() {
  if (supported()) registration().catch(() => undefined);
}
