// Captura dos ecrãs reais (dados de demonstração) para os vídeos Kando Kids.
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2];
const WEB = "http://localhost:3000", APP = "http://localhost:8081";
const manifest = {};
const log = (...a) => console.log("•", ...a);

async function shot(page, key, targets = {}, extra = {}) {
  await page.waitForTimeout(700);
  const vp = page.viewportSize();
  const boxes = {};
  for (const [name, loc] of Object.entries(targets)) {
    try { await loc.first().scrollIntoViewIfNeeded({ timeout: 3000 }); } catch {}
  }
  await page.waitForTimeout(300);
  for (const [name, loc] of Object.entries(targets)) {
    try { const b = await loc.first().boundingBox({ timeout: 3000 }); if (b) boxes[name] = [b.x, b.y, b.width, b.height]; }
    catch { log("  (sem caixa)", key, name); }
  }
  const file = `${key}.png`;
  await page.screenshot({ path: `${OUT}/${file}` });
  manifest[key] = { file, w: vp.width, h: vp.height, boxes, ...extra };
  log("shot", key, Object.keys(boxes).join(","));
}
async function step(name, fn) { try { await fn(); } catch (e) { console.log("✗", name, e.message.split("\n")[0]); } }

(async () => {
  const browser = await chromium.launch();
  const desktop = () => browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, locale: "pt-PT" });
  const phone = (geo) => browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: "pt-PT", ...(geo ? { geolocation: geo, permissions: ["geolocation"] } : {}) })
    // O Chromium sem ecrã diz sempre "notificações bloqueadas": esconde o cartão de ativação nos vídeos.
    .then(async (ctx) => { await ctx.addInitScript(() => { delete window.PushManager; }); return ctx; });
  const webLogin = async (p, email) => { await p.goto(`${WEB}/login`); await p.getByLabel("Email").fill(email); await p.getByLabel("Palavra-passe").fill("kandokids123");
    await p.getByRole("button", { name: "Entrar" }).click(); await p.getByRole("heading", { level: 1 }).waitFor(); };
  const appLogin = async (p, email) => { await p.goto(`${APP}/`); await p.getByLabel("Email").fill(email); await p.getByLabel("Palavra-passe").fill("kandokids123");
    await p.getByRole("button", { name: "Entrar" }).click(); };
  const nav = (p, label) => p.getByRole("navigation").getByRole("link", { name: label, exact: true }).click();

  // ---------------- A. Nova empresa (computador) ----------------
  const ctxA = await desktop(); const c = await ctxA.newPage();
  await step("registo", async () => {
    await c.goto(`${WEB}/registar`);
    await c.getByLabel("Nome da empresa *").fill("Transportes Girassol");
    await c.getByLabel("Telefone *").fill("+244 923 456 789");
    await c.getByLabel("NIF").fill("5000123456");
    await c.getByLabel("O seu nome *").fill("Helena Capita");
    await c.getByLabel("Email *").fill(`helena+${Date.now()}@girassol.ao`);
    await c.getByLabel(/Palavra-passe/).fill("kandokids123");
    await shot(c, "c_registar", { btn: c.getByRole("button", { name: "Criar conta grátis" }) });
    await c.getByRole("button", { name: "Criar conta grátis" }).click();
    await c.getByText(/Primeiros passos/).waitFor();
    await shot(c, "c_checklist", { list: c.locator("section", { hasText: "Primeiros passos" }) });
  });
  await step("viatura", async () => {
    await nav(c, "Viaturas"); await c.getByLabel("Matrícula *").waitFor();
    await c.getByLabel("Matrícula *").fill("LD-12-34-GS");
    await c.getByLabel("Nome (como os pais a conhecem)").fill("Hiace Amarela");
    await c.getByLabel("Modelo").fill("Toyota Hiace"); await c.getByLabel("Cor").fill("Amarela");
    await shot(c, "c_viatura_form", { btn: c.getByRole("button", { name: "Adicionar viatura" }) });
    await c.getByRole("button", { name: "Adicionar viatura" }).click();
    await c.getByText("Viatura LD-12-34-GS adicionada.").waitFor();
    await shot(c, "c_viatura_ok", { row: c.getByTestId("viatura-LD-12-34-GS") });
  });
  await step("importar", async () => {
    await nav(c, "Alunos");
    const names = [["Ana Paula Mendes", "Rosa Mendes", "1 010"], ["Bruno Tavares", "Carlos Tavares", "1 011"], ["Clara Neto", "Joana Neto", "1 012"],
      ["David Sebastião", "Marta Sebastião", "1 013"], ["Eva Lopes", "Pedro Lopes", "1 014"], ["Filipe Cardoso", "Inês Cardoso", "1 015"]];
    const csv = ["Nome;Classe;Escola;Morada;Encarregado;Telefone;Parentesco",
      ...names.map(([n, g, t], i) => `${n};${i % 3 + 2}ª classe;Colégio Girassol;Talatona;${g};+244 931 00${t};${i % 2 ? "Pai" : "Mãe"}`)].join("\n");
    await c.getByLabel("Ficheiro Excel ou CSV").setInputFiles({ name: "alunos.xlsx.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
    await c.getByRole("button", { name: /Importar 6 alunos/ }).waitFor();
    await shot(c, "c_import_preview", { btn: c.getByRole("button", { name: /Importar 6 alunos/ }), table: c.locator("table").last() });
    await c.getByRole("button", { name: /Importar 6 alunos/ }).click();
    await c.getByText("6 alunos importados.", { exact: false }).waitFor();
    const wa = c.getByRole("link", { name: "Enviar por WhatsApp" }).first();
    const href = await wa.getAttribute("href");
    await shot(c, "c_import_result", { wa, status: c.getByText("6 alunos importados.", { exact: false }) },
      { invite: decodeURIComponent(href.split("text=")[1]) });
  });
  await step("equipa", async () => {
    await nav(c, "Equipa");
    await c.getByLabel("Nome *").fill("Teresa Manuel"); await c.getByLabel("Telefone").fill("+244 923 000 222");
    await c.getByRole("button", { name: "Criar convite" }).click(); await c.getByText(/Convite criado para Teresa/).waitFor();
    await c.getByLabel("Nome *").fill("Manuel Kiala"); await c.getByLabel("Telefone").fill("+244 923 000 333");
    await c.getByLabel("Função").selectOption("driver");
    await c.getByRole("button", { name: "Criar convite" }).click(); await c.getByText(/Convite criado para Manuel/).waitFor();
    await shot(c, "c_equipa", { invite: c.locator("li", { hasText: "Teresa Manuel" }).getByRole("link", { name: "Enviar por WhatsApp" }),
      driver: c.locator("li", { hasText: "Manuel Kiala" }) });
  });
  await step("rota", async () => {
    await nav(c, "Rotas");
    const f = c.locator("section", { hasText: "Nova rota" });
    await f.getByLabel("Nome *").fill("Talatona → Colégio Girassol (manhã)");
    await f.getByLabel("Hora de partida").fill("06:40");
    await f.getByLabel("Viatura *").selectOption({ label: "Hiace Amarela · LD-12-34-GS" });
    for (const box of await f.locator('input[name="students"]').all()) await box.check();
    await shot(c, "c_rota_form", { btn: f.getByRole("button", { name: "Criar rota" }), students: f.locator("fieldset").last() });
    await f.getByRole("button", { name: "Criar rota" }).click(); await c.getByText("Rota criada.").waitFor();
    await c.getByRole("button", { name: "Criar as viagens de hoje agora" }).click();
    await c.getByText(/viagem\(ns\) criada|já existiam/).waitFor();
    await shot(c, "c_rotas", { gen: c.getByRole("button", { name: "Criar as viagens de hoje agora" }), route: c.locator("details").first() });
    await nav(c, "Início"); await c.getByText(/Primeiros passos/).waitFor();
    await shot(c, "c_painel_new", { trips: c.locator("section", { hasText: "Viagens de hoje" }) });
  });

  // ---------------- B. Kianda (empresa já a funcionar) ----------------
  const ctxB = await desktop(); const k = await ctxB.newPage();
  await webLogin(k, "admin@kianda.ao");
  await step("funcionalidades", async () => {
    await nav(k, "Funcionalidades"); const pin = k.locator("article", { hasText: "PIN de entrega" });
    await pin.getByRole("radio", { name: "Ativo" }).click(); await pin.getByText("Guardado ✓").waitFor();
    await shot(k, "k_func", { pin, toggle: pin.getByRole("radiogroup") });
  });
  await step("viaturas kianda", async () => {
    await nav(k, "Viaturas"); await k.getByTestId("viatura-LD-23-45-AB").waitFor();
    await shot(k, "k_viaturas", { main: k.getByTestId("viatura-LD-23-45-AB").getByText("PRINCIPAL"),
      make: k.getByRole("button", { name: "Tornar principal" }), remove: k.getByTestId("viatura-LD-67-89-CD").getByText("Remover") });
  });
  await step("plano", async () => { await nav(k, "Plano"); await shot(k, "k_plano", { table: k.locator("table"), more: k.locator("section", { hasText: "Precisa de mais viaturas" }) }); });
  await step("pagamentos 1", async () => { await nav(k, "Pagamentos"); await shot(k, "k_pag", { list: k.locator("ul").first(), bank: k.getByLabel("IBAN") }); });
  await step("pagamentos dados", async () => { await k.getByLabel("IBAN").scrollIntoViewIfNeeded();
    await shot(k, "k_pag_dados", { bank: k.locator("section", { hasText: "Dados bancários e mensalidade" }) }); });

  // ---------------- C. Encarregado: registo e PIN ----------------
  const ctxN = await phone(); const n = await ctxN.newPage();
  await step("registo pai", async () => {
    await n.goto(`${APP}/registo?codigo=DEMOPAIS`); await n.getByLabel("Código de convite", { exact: true }).waitFor();
    await n.getByLabel("Nome completo").fill("Maria Domingos"); await n.getByLabel("Email").fill("maria@exemplo.ao");
    await shot(n, "p_registo", { code: n.getByLabel("Código de convite", { exact: true }), btn: n.getByRole("button", { name: "Criar conta" }) });
  });
  const ctxP = await phone(); const p = await ctxP.newPage();
  await appLogin(p, "joana@exemplo.ao");
  await step("home pai", async () => { await p.getByTestId("child-Ana").waitFor(); await shot(p, "p_home", { ana: p.getByTestId("child-Ana"), bell: p.getByLabel("Notificações") }); });
  await step("pin", async () => {
    await p.getByTestId("child-Ana").click(); await p.getByText("PIN de entrega").first().waitFor();
    await shot(p, "p_pin_card", { card: p.getByText("PIN de entrega").first() });
    await p.getByText("PIN de entrega").first().click();
    await p.getByLabel("Novo PIN (4 dígitos)").fill("4821"); await p.getByLabel("Confirmar PIN").fill("4821");
    await shot(p, "p_pin", { btn: p.getByRole("button", { name: "Guardar PIN" }) });
    await p.getByRole("button", { name: "Guardar PIN" }).click(); await p.getByText(/PIN guardado/).waitFor();
  });
  await step("vai nao vai", async () => {
    await p.goto(`${APP}/encarregado`); await p.getByTestId("child-Miguel").click();
    const tomorrow = p.getByLabel("Vai à escola amanhã"); await tomorrow.waitFor(); await tomorrow.click();
    await p.getByText("Não vai").first().waitFor();
    await shot(p, "p_vai", { toggles: p.getByText("Vai à escola?"), tomorrow });
  });

  // ---------------- D. Assistente: viagem da manhã ----------------
  const ctxT = await phone({ latitude: -8.9905, longitude: 13.2688 }); const t = await ctxT.newPage();
  await appLogin(t, "teresa@kianda.ao");
  await step("assistente home", async () => { await t.getByText("Kilamba → Colégio (manhã)").waitFor();
    await shot(t, "a_home", { trip: t.getByText("Kilamba → Colégio (manhã)"), bell: t.getByLabel("Notificações") }); });
  await step("iniciar", async () => {
    await t.getByText("Kilamba → Colégio (manhã)").click(); await t.getByRole("button", { name: /Iniciar viagem/ }).waitFor();
    await shot(t, "a_trip_before", { start: t.getByRole("button", { name: /Iniciar viagem/ }) });
    await t.getByRole("button", { name: /Iniciar viagem/ }).click(); await t.getByTestId("gps-state").getByText(/GPS ativo/).waitFor({ timeout: 15000 });
    await shot(t, "a_trip_started", { gps: t.getByTestId("gps-state"), scan: t.getByRole("button", { name: /Ler cartão/ }) });
  });
  await step("qr", async () => {
    await t.getByRole("button", { name: /Ler cartão/ }).click();
    const code = t.getByLabel("Código do cartão"); await code.fill("demo-kiame"); await t.getByRole("button", { name: "Registar código" }).click();
    await t.getByText(/Deve ir na viatura/).waitFor();
    await shot(t, "a_scan_wrong", { alert: t.getByText(/Deve ir na viatura/) });
    await code.fill("demo-ana"); await t.getByRole("button", { name: "Registar código" }).click(); await t.getByText("Ana Neto a bordo", { exact: true }).waitFor();
    await shot(t, "a_scan_ok", { ok: t.getByText("Ana Neto a bordo", { exact: true }) });
    await t.getByRole("button", { name: "Voltar à lista" }).click();
  });
  await step("lista", async () => { await t.getByTestId("student-Miguel Neto").waitFor();
    await shot(t, "a_list", { pick: t.getByTestId("student-Rita Domingos").getByRole("button", { name: /Entrou na viatura/ }),
      noshow: t.getByTestId("student-Rita Domingos").getByRole("button", { name: /Não apareceu/ }) }); });

  // ---------------- E. Encarregado acompanha ----------------
  await step("pai a bordo", async () => {
    await p.goto(`${APP}/encarregado`); await p.getByText(/Ana está na viatura/).first().waitFor({ timeout: 25000 });
    await shot(p, "p_home_onboard", { ana: p.getByTestId("child-Ana") });
    await p.getByTestId("child-Ana").click(); await p.getByTestId("vehicle-map").waitFor();
    await p.getByText(/Posição atualizada/).waitFor({ timeout: 20000 }); await p.waitForTimeout(2500);
    await shot(p, "p_map", { map: p.getByTestId("vehicle-map"), status: p.getByText(/Ana está na viatura/).first() });
    await p.getByText("Viagens de hoje", { exact: false }).last().scrollIntoViewIfNeeded();
    await shot(p, "p_timeline", { tl: p.getByText("Ida para a escola").first() });
  });
  await step("notificacoes pai", async () => { await p.goto(`${APP}/encarregado/notificacoes`); await p.getByText(/está na viatura/).first().waitFor();
    await shot(p, "p_notif", { first: p.getByText(/está na viatura/).first(), near: p.getByText("A viatura está a chegar").first() }); });
  await step("chat", async () => {
    await p.goto(`${APP}/encarregado`); await p.getByTestId("child-Ana").click();
    await p.getByRole("button", { name: /Enviar mensagem à viatura/ }).click();
    await p.getByLabel("Mensagem", { exact: true }).fill("Bom dia! A Ana leva hoje a mochila azul da educação física.");
    await p.getByRole("button", { name: "Enviar", exact: true }).click(); await p.getByText("mochila azul").waitFor();
    await shot(p, "p_chat", { quick: p.getByRole("button", { name: "Vou atrasar 2 minutos" }), send: p.getByRole("button", { name: "Enviar", exact: true }) });
  });
  await step("assistente mensagens", async () => {
    await t.goto(`${APP}/assistente/mensagens`); await t.getByText(/mochila azul/).waitFor();
    await shot(t, "a_msgs", { conv: t.getByText(/mochila azul/) });
    await t.getByText(/mochila azul/).click(); await t.getByRole("button", { name: "Recebido, obrigado" }).click(); await t.getByText("Recebido, obrigado").last().waitFor();
    await shot(t, "a_chat", { quick: t.getByRole("button", { name: "Estamos a 5 minutos" }) });
  });

  // ---------------- F. Assistente: avisos, entrega, terminar ----------------
  await t.goto(`${APP}/assistente`); await t.getByText("Kilamba → Colégio (manhã)").click(); await t.getByTestId("gps-state").waitFor();
  await step("aviso", async () => {
    await t.getByRole("button", { name: /Avisar pais/ }).click(); await t.getByRole("radio", { name: /Atraso/ }).click();
    await t.getByLabel("Mensagem").fill("Trânsito intenso na Via Expressa, cerca de 15 min de atraso.");
    await shot(t, "a_incident", { send: t.getByRole("button", { name: "Enviar aviso" }) });
    await t.getByRole("button", { name: "Enviar aviso" }).click(); await t.getByText(/Aviso enviado/).waitFor();
  });
  await step("sos", async () => { await t.getByRole("button", { name: "SOS" }).click(); await t.getByRole("button", { name: "Enviar alerta SOS" }).waitFor();
    await shot(t, "a_sos", { sos: t.getByRole("button", { name: "Enviar alerta SOS" }) }); await t.getByRole("button", { name: "Cancelar" }).click(); });
  await step("entrega escola", async () => {
    await t.getByTestId("student-Ana Neto").getByRole("button", { name: /Entregue na escola/ }).click();
    await t.getByRole("button", { name: "Confirmar entrega na escola" }).waitFor();
    await shot(t, "a_drop_school", { btn: t.getByRole("button", { name: "Confirmar entrega na escola" }) });
    await t.getByRole("button", { name: "Confirmar entrega na escola" }).click(); await t.getByText("Ana Neto entregue.").waitFor();
    for (const s of ["Miguel Neto", "Rita Domingos"]) { const b = t.getByTestId(`student-${s}`).getByRole("button", { name: /Não apareceu/ }); if (await b.count()) await b.click(); await t.waitForTimeout(800); }
  });
  await step("terminar", async () => {
    await t.getByRole("button", { name: /Terminar viagem/ }).click(); const chk = t.getByRole("checkbox"); await chk.waitFor();
    await shot(t, "a_end_before", { chk, btn: t.getByRole("button", { name: "Terminar viagem" }).last() });
    await chk.click(); await shot(t, "a_end", { chk, btn: t.getByRole("button", { name: "Terminar viagem" }).last() });
    await t.getByRole("button", { name: "Terminar viagem" }).last().click(); await t.getByText(/Viagem terminada/).waitFor();
  });
  await step("tarde pin", async () => {
    await t.goto(`${APP}/assistente`); await t.getByText("Colégio → Kilamba (tarde)").click();
    await t.getByRole("button", { name: /Iniciar viagem/ }).click(); await t.getByText(/Viagem iniciada/).waitFor();
    await t.getByTestId("student-Ana Neto").getByRole("button", { name: /Entrou na viatura/ }).click(); await t.getByText("Ana Neto a bordo.").waitFor();
    await t.getByTestId("student-Ana Neto").getByRole("button", { name: /Entregar em casa/ }).click();
    await t.getByLabel("PIN", { exact: true }).fill("4821"); await t.getByLabel("Nome de quem recebe (opcional)").fill("Avó Luísa");
    await shot(t, "a_pin", { pin: t.getByLabel("PIN", { exact: true }), btn: t.getByRole("button", { name: "Confirmar com PIN" }) });
    await t.getByRole("button", { name: "Confirmar com PIN" }).click(); await t.getByText("Ana Neto entregue.").waitFor();
  });
  await step("assistente notificacoes", async () => { await t.goto(`${APP}/encarregado/notificacoes`); await t.waitForTimeout(1500);
    await shot(t, "a_notif", { first: t.getByText(/Miguel não vai|Joana Neto:/).first() }); });

  // ---------------- G. Encarregado: chegada, pagamentos, extras ----------------
  await step("pai chegou", async () => { await p.goto(`${APP}/encarregado/notificacoes`); await p.getByText(/chegou a casa|entregue em casa/i).first().waitFor({ timeout: 15000 });
    await shot(p, "p_notif2", { home: p.getByText(/Ana chegou a casa/).first(), pin: p.getByText(/PIN confirmado/).first() }); });
  await step("pagamentos pai", async () => {
    await p.goto(`${APP}/encarregado`); await p.getByRole("button", { name: /Pagamentos/ }).click();
    const ana = p.getByTestId("mensalidade-Ana Neto"); await ana.waitFor();
    await shot(p, "p_pag", { ana, pay: ana.getByRole("button", { name: "Já paguei" }) });
    await p.getByTestId("dados-bancarios").scrollIntoViewIfNeeded(); await shot(p, "p_pag_banco", { bank: p.getByTestId("dados-bancarios") });
    await ana.getByRole("button", { name: "Já paguei" }).click(); await p.getByRole("radio", { name: "Multicaixa Express" }).click();
    await p.getByLabel("Referência ou nº do comprovativo").fill("MCX-482193");
    await shot(p, "p_pag_sheet", { btn: p.getByRole("button", { name: "Avisar a empresa" }) });
    await p.getByRole("button", { name: "Avisar a empresa" }).click(); await ana.getByText("A confirmar pela empresa").waitFor();
    await shot(p, "p_pag_done", { ana });
  });
  await step("extras", async () => { await p.goto(`${APP}/encarregado/extras`); await p.getByTestId("extra-sms_alerts").waitFor();
    await shot(p, "p_extras", { sms: p.getByTestId("extra-sms_alerts"), btn: p.getByTestId("extra-sms_alerts").getByRole("button") }); });
  await step("pai bloqueado", async () => { const ctxL = await phone(); const l = await ctxL.newPage(); await appLogin(l, "lucia@exemplo.ao");
    await l.getByTestId("child-Tomás").waitFor(); await shot(l, "p_blocked", { card: l.getByTestId("child-Tomás") }); });

  // ---------------- H. Empresa: painel, confirmar pagamento, telemóvel, motorista ----------------
  await step("kianda painel", async () => { await k.goto(`${WEB}/painel`); await k.getByText("Bom dia").first().waitFor();
    await shot(k, "k_painel", { stats: k.locator("section").first(), trips: k.locator("section", { hasText: "Viagens de hoje" }) }); });
  await step("confirmar pagamento", async () => { await nav(k, "Pagamentos"); const ana = k.getByTestId("mensalidade-Ana Neto"); await ana.getByText("Pago — confirmar").waitFor();
    await shot(k, "k_pag_confirm", { ana, btn: ana.getByRole("button", { name: "Confirmar pagamento" }) }); });
  await step("menu telemovel", async () => { const ctxM = await phone(); const m = await ctxM.newPage(); await webLogin(m, "admin@kianda.ao");
    await shot(m, "k_phone", { menu: m.getByRole("button", { name: "Abrir menu" }) });
    await m.getByRole("button", { name: "Abrir menu" }).click(); await m.getByRole("dialog", { name: "Menu" }).waitFor();
    await shot(m, "k_phone_menu", { nav: m.getByRole("dialog", { name: "Menu" }).getByRole("navigation") }); });
  await step("motorista", async () => { const ctxD = await phone(); const d = await ctxD.newPage(); await appLogin(d, "manuel@kianda.ao");
    await d.getByText("As suas viagens de hoje.").waitFor(); await shot(d, "d_home", { trips: d.getByText("Kilamba → Colégio (manhã)") }); });

  fs.writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));
  console.log("TOTAL", Object.keys(manifest).length);
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
