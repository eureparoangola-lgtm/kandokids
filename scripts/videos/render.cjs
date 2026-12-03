// Renderiza um vídeo frame a frame (30 fps) e codifica em MP4 com o ffmpeg.
const { chromium } = require("playwright");
const { spawn } = require("child_process");
const path = require("path");
const { company, parents, manifest } = require("./scenes.cjs");
const [which, out, onlyFrames] = process.argv.slice(2);
const FPS = 30;

(async () => {
  const scenes = (which === "empresa" ? company : parents).map((s) => ({ ...s }));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await page.goto("file://" + path.join(__dirname, "stage.html"));
  const total = await page.evaluate(([s, m]) => init(s, m), [scenes, manifest]);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(1500); // imagens carregadas
  if (onlyFrames) { // pré-visualização de alguns instantes
    for (const t of onlyFrames.split(",").map(Number)) { await page.evaluate((t) => render(t), t); await page.screenshot({ path: `${out}-${t}.jpg`, quality: 85, type: "jpeg" }); }
    await browser.close(); return;
  }
  const n = Math.round(total * FPS);
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { stdio: ["pipe", "inherit", "inherit"] });
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => render(t), i / FPS);
    const buf = await page.screenshot({ type: "jpeg", quality: 92 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 300 === 0) console.log(`${which}: ${i}/${n} (${(i / FPS).toFixed(0)}s de ${total.toFixed(0)}s)`);
  }
  ff.stdin.end(); await new Promise((r) => ff.on("close", r));
  console.log("done", out, total.toFixed(1) + "s"); await browser.close();
})();
