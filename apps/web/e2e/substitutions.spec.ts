import { expect, test, type Page } from "@playwright/test";

// A driver is missing / a vehicle broke down. Demo data: supabase/seed.sql (password kandokids123).
// The Camama trip (Carrinha Branca, LD-67-89-CD) has Esperança as assistant and no driver.

test.describe.configure({ mode: "serial" });

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("admin@kianda.ao");
  await page.getByLabel("Palavra-passe").fill("kandokids123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Bom dia/);
}

test("a driver is missing: the manager puts another driver on today's trip", async ({ page }) => {
  await loginAsAdmin(page);
  const trip = page.getByTestId("viagem-LD-67-89-CD-to_school");
  await expect(trip).toContainText("Motorista: —");
  await trip.getByText("Substituir equipa").click();
  await trip.getByLabel("Motorista").selectOption({ label: "Manuel Kiala" });
  await trip.getByRole("button", { name: "Trocar equipa" }).click();
  await expect(trip).toContainText("Motorista: Manuel Kiala");
  await expect(trip).toContainText("Assistente: Esperança Lopes");
});

test("a vehicle broke down: all its children move to a borrowed vehicle for today, then back", async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/painel/viaturas");
  const van = page.getByTestId("viatura-LD-67-89-CD");
  await van.getByText("Trocar viatura").click();
  await van.locator('select[name="to"]').selectOption("new");
  await van.getByLabel("Matrícula").fill("LD-90-90-TS");
  await van.getByLabel("Nome para os pais").fill("Hiace Emprestada");
  await van.getByLabel("Cor").fill("Cinzenta");
  await van.getByLabel("Só hoje").check();
  await van.getByLabel("Razão (os pais veem)").fill("avaria no motor");
  await van.getByRole("button", { name: "Passar as crianças" }).click();

  const temp = page.getByTestId("viatura-LD-90-90-TS");
  await expect(temp).toContainText("SUBSTITUIÇÃO ATÉ");
  await expect(temp.getByText("Remover")).toHaveCount(0);
  await expect(page.getByText(/\d+ de 10 viaturas do seu plano\. As viaturas de substituição não contam\./)).toBeVisible();
  const rep = page.getByTestId("substituicao");
  await expect(rep).toContainText("Hiace Emprestada · LD-90-90-TS no lugar de Carrinha Branca · LD-67-89-CD");
  await expect(rep).toContainText("avaria no motor");

  await page.goto("/painel");
  await expect(page.getByTestId("viagem-LD-90-90-TS-to_school")).toContainText("Camama → Colégio (manhã)");
  await expect(page.getByTestId("viagem-LD-67-89-CD-to_school")).toHaveCount(0);

  await page.goto("/painel/viaturas");
  await page.getByTestId("substituicao").getByRole("button", { name: "Viatura reparada — terminar" }).click();
  await expect(page.getByTestId("substituicao")).toHaveCount(0);
  await page.goto("/painel");
  await expect(page.getByTestId("viagem-LD-67-89-CD-to_school")).toContainText("Camama → Colégio (manhã)");
});
