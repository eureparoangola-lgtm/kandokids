// Depois do "expo export": liga o manifesto e os ícones ao index.html (app instalável no telemóvel).
// Uso: node scripts/pwa.mjs <pasta-exportada>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2] ?? "dist";
const base = (process.env.EXPO_BASE_URL ?? "").replace(/\/$/, "");
const file = join(dir, "index.html");
let html = readFileSync(file, "utf8");
const tags = `
    <link rel="manifest" href="${base}/manifest.webmanifest" />
    <meta name="theme-color" content="#1a3157" />
    <link rel="apple-touch-icon" href="${base}/apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="Kando Kids" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />`;
if (!html.includes('rel="manifest"')) html = html.replace("</head>", `${tags}\n  </head>`);
html = html.replace(/<html lang="[^"]*"/, '<html lang="pt"').replace(/<title>[^<]*<\/title>/, "<title>Kando Kids</title>");
writeFileSync(file, html);
console.log("PWA: manifesto ligado em", file, base ? `(base ${base})` : "");
