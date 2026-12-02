import { expect, test, type Page } from "@playwright/test";

// Company side of the in-app tuition payments, plus vehicle rules (seed-e2e.sql).
test.describe.configure({ mode: "serial" });

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill("admin@kianda.ao");
  await page.getByLabel("Palavra-passe").fill("kandokids123");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Bom dia/);
}

test("company confirms a parent's payment and creates this month's fees", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("navigation").getByRole("link", { name: "Pagamentos" }).click();
  await expect(page.getByRole("heading", { name: "Pagamentos" })).toBeVisible();
  await expect(page.getByLabel("IBAN")).toHaveValue(/AO06/);

  const ana = page.getByTestId("mensalidade-Ana Neto");
  await expect(ana).toContainText("Pago — confirmar");
  await expect(ana).toContainText("ref. TRF-E2E-001");
  await ana.getByRole("button", { name: "Confirmar pagamento" }).click();
  await expect(ana).toContainText("Pago");
  await expect(ana).not.toContainText("confirmar");

  await page.getByRole("button", { name: "Criar mensalidades deste mês" }).click();
  await expect(page.getByText("3 mensalidade(s) criada(s).", { exact: false })).toBeVisible();
  await expect(page.getByTestId("mensalidade-Rita Domingos")).toContainText("Por pagar");
});

test("a plate can only exist once, and removal waits for Kandokids", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("navigation").getByRole("link", { name: "Viaturas" }).click();
  await page.getByLabel("Matrícula *").fill("ld 67 89 cd");
  await page.getByRole("button", { name: "Adicionar viatura" }).click();
  await expect(page.getByText(/já está registada na Kandokids/)).toBeVisible();

  // Main vehicle: one per company, switchable while on Pro
  await expect(page.getByTestId("viatura-LD-23-45-AB")).toContainText("PRINCIPAL");
  const white = page.getByTestId("viatura-LD-67-89-CD");
  await white.getByRole("button", { name: "Tornar principal" }).click();
  await expect(white).toContainText("PRINCIPAL");
  await expect(page.getByTestId("viatura-LD-23-45-AB")).not.toContainText("PRINCIPAL");
  await page.getByTestId("viatura-LD-23-45-AB").getByRole("button", { name: "Tornar principal" }).click();
  await expect(page.getByTestId("viatura-LD-23-45-AB")).toContainText("PRINCIPAL");

  await expect(page.getByTestId("viatura-LD-77-77-RR")).toContainText("Remoção pendente");
  const blue = page.getByTestId("viatura-LD-23-45-AB");
  await blue.getByText("Remover").click();
  await blue.getByLabel("Motivo").fill("Avariada sem reparação");
  await blue.getByRole("button", { name: "Pedir remoção" }).click();
  await expect(blue).toContainText("Remoção pendente");
});

test("the payments switch is not shown to the company", async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("navigation").getByRole("link", { name: "Funcionalidades" }).click();
  await expect(page.getByRole("heading", { name: "Funcionalidades" })).toBeVisible();
  await expect(page.getByText("Pagamento da mensalidade na app")).toHaveCount(0);
});
