// Faz de pg_net na stack de testes: entrega por HTTP os pedidos guardados em net._requests.
import { execFileSync } from "node:child_process";

const db = process.env.KK_DB ?? "kandokids_e2e";
const psql = (sql) => execFileSync("psql", ["-U", process.env.PGUSER ?? "postgres", "-d", db, "-qAtX", "-c", sql], { encoding: "utf8" });

async function tick() {
  let rows = [];
  try {
    const out = psql(`update net._requests set sent_at = now()
      where id in (select id from net._requests where sent_at is null order by id limit 20)
      returning json_build_object('url', url, 'body', body)`);
    rows = out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch { /* base de dados a reiniciar */ }
  for (const r of rows) {
    try {
      const res = await fetch(r.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(r.body) });
      console.log(new Date().toISOString(), r.url, res.status, await res.text());
    } catch (e) { console.log("falhou", r.url, e.message); }
  }
}
setInterval(tick, 700);
console.log("net-relay a correr para", db);
