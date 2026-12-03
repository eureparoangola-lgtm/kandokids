import { createDecipheriv, createECDH, createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type http from "node:http";
import https from "node:https";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

// Web Push de ponta a ponta: chaves criadas no painel → telemóvel subscreve → mensagem da viatura →
// base de dados → site (/api/push/send) → serviço de push (simulado) recebe a notificação cifrada.
test.describe.configure({ mode: "serial" });

const env = Object.fromEntries(readFileSync(path.join(__dirname, "../.env.local"), "utf8").split("\n").filter(Boolean).map((l) => l.split("=")));
const url = env.NEXT_PUBLIC_SUPABASE_URL, key = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PUSH_PORT = 9911;

// Decifrar aes128gcm (RFC 8291) como faria o telemóvel.
function hkdf(salt: Buffer, ikm: Buffer, info: Buffer, len: number) {
  const prk = createHmac("sha256", salt).update(ikm).digest();
  return createHmac("sha256", prk).update(Buffer.concat([info, Buffer.from([1])])).digest().subarray(0, len);
}
function decrypt(body: Buffer, ecdh: ReturnType<typeof createECDH>, auth: Buffer) {
  const salt = body.subarray(0, 16), idlen = body[20], serverKey = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
  const shared = ecdh.computeSecret(serverKey);
  const ikm = hkdf(auth, shared, Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), serverKey]), 32);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
}

test("Kandokids activates push; a message from the vehicle reaches the parent's phone", async ({ page }) => {
  test.setTimeout(60_000);
  const received: { headers: http.IncomingHttpHeaders; body: Buffer }[] = [];
  // Serviço de push simulado em HTTPS (certificado só de teste; o site confia nele via NODE_EXTRA_CA_CERTS).
  const server = https.createServer({
    key: readFileSync(path.join(__dirname, "fixtures/push-test.key")),
    cert: readFileSync(path.join(__dirname, "fixtures/push-test.crt")),
  }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => { received.push({ headers: req.headers, body: Buffer.concat(chunks) }); res.writeHead(201).end(); });
  });
  await new Promise<void>((r) => server.listen(PUSH_PORT, "127.0.0.1", r));

  try {
    // 1. A equipa Kandokids ativa as notificações (cria as chaves)
    await page.goto("/login");
    await page.getByLabel("Email").fill("plataforma@kandokids.ao");
    await page.getByLabel("Palavra-passe").fill("kandokids123");
    await page.getByRole("button", { name: "Entrar" }).click();
    await page.getByRole("navigation").getByRole("link", { name: "Definições" }).click();
    await page.getByRole("button", { name: "Ativar notificações push" }).click();
    await expect(page.getByText(/Notificações push ativas/)).toBeVisible();

    // 2. O telemóvel da Joana subscreve (chaves como as de um navegador)
    const joana = createClient(url, key, { auth: { persistSession: false } });
    await joana.auth.signInWithPassword({ email: "joana@exemplo.ao", password: "kandokids123" });
    const ecdh = createECDH("prime256v1"); ecdh.generateKeys();
    const auth = randomBytes(16);
    const { error } = await joana.rpc("save_push_subscription", {
      p_endpoint: `https://127.0.0.1:${PUSH_PORT}/push/joana`, p_p256dh: ecdh.getPublicKey().toString("base64url"), p_auth: auth.toString("base64url"),
    });
    expect(error).toBeNull();
    const { data: conversation } = await joana.rpc("open_vehicle_conversation", { p_student_id: "44444444-0000-0000-0000-000000000001" });

    // 3. A assistente responde
    const teresa = createClient(url, key, { auth: { persistSession: false } });
    const { data: login } = await teresa.auth.signInWithPassword({ email: "teresa@kianda.ao", password: "kandokids123" });
    await teresa.from("messages").insert({ conversation_id: conversation, sender_id: login.user!.id, body: "Chegamos em 5 minutos." });

    // 4. O serviço de push recebe a notificação assinada e cifrada
    await expect.poll(() => received.length, { timeout: 20_000 }).toBeGreaterThan(0);
    const { headers, body } = received[0];
    expect(headers["content-encoding"]).toBe("aes128gcm");
    expect(String(headers.authorization)).toMatch(/^vapid t=.+, k=.+/);
    const payload = JSON.parse(decrypt(body, ecdh, auth));
    expect(payload.title).toBe("Mensagem da viatura");
    expect(payload.body).toContain("Chegamos em 5 minutos.");
    expect(payload.url).toBe(`/app/conversa/${conversation}`);
  } finally {
    server.close();
  }
});

test("the send endpoint refuses keys that are not Kandokids'", async ({ request }) => {
  const res = await request.post("/api/push/send", {
    data: { vapid: { publicKey: "BOGUS", privateKey: "x", subject: "mailto:a@b.c" }, subscriptions: [], payload: { title: "x", body: "y", url: "/" } },
  });
  expect(res.status()).toBe(403);
});
