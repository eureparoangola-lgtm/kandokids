// Gera as imagens do guia de instalação (1080×1920) a partir de guide.html e dos ecrãs reais (capture.cjs).
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const OUT = process.argv[2] || "out";
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const html = fs.readFileSync(path.join(__dirname, "guide.html"), "utf8").replace("__BOXES__", fs.readFileSync(path.join(__dirname, "shots/boxes.json"), "utf8"));
  fs.writeFileSync(path.join(__dirname, ".guide.html"), html);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
  await page.goto("file://" + path.join(__dirname, ".guide.html"));
  for (const pf of ["ios", "android"]) {
    const n = await page.evaluate((pf) => STEPS[pf].length, pf);
    const name = pf === "ios" ? "iPhone" : "Android";
    await page.evaluate((pf) => summary(pf), pf); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${name}-0-resumo.png` });
    for (let i = 0; i < n; i++) {
      await page.evaluate(([pf, i]) => step(pf, i), [pf, i]); await page.waitForTimeout(300);
      await page.screenshot({ path: `${OUT}/${name}-${i + 1}.png` });
    }
  }
  await browser.close(); fs.unlinkSync(path.join(__dirname, ".guide.html"));
  console.log("ok", fs.readdirSync(OUT).join(" "));
})();
