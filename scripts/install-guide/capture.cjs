// Ecrãs reais da app para o guia de instalação (iPhone e Android).
const { chromium } = require("playwright");
const APP = process.env.APP || "http://localhost:8081";
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "pt-PT" });
  // Telemóvel novo: notificações ainda não perguntadas (o Chromium sem ecrã diria "bloqueadas").
  await ctx.addInitScript(() => Object.defineProperty(Notification, "permission", { get: () => "default" }));
  const p = await ctx.newPage();
  await p.goto(`${APP}/`); await p.getByLabel("Email").waitFor(); await p.waitForTimeout(800);
  await p.screenshot({ path: "shots/login.png" });
  await p.getByLabel("Email").fill("joana@exemplo.ao"); await p.getByLabel("Palavra-passe").fill("kandokids123");
  await p.getByRole("button", { name: "Entrar" }).click();
  const btn = p.getByTestId("push-card").getByRole("button", { name: "Ativar notificações" }); await btn.waitFor(); await p.waitForTimeout(1200);
  const b = await btn.boundingBox(); await p.screenshot({ path: "shots/home.png" });
  require("fs").writeFileSync("shots/boxes.json", JSON.stringify({ pushBtn: [b.x, b.y, b.width, b.height] }));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
