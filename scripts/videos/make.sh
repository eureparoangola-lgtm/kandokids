#!/usr/bin/env bash
# Regenera os vídeos de demonstração (empresa e pais) a partir dos ecrãs reais.
# Requer: a stack de teste com os dados da app (scripts/test-stack/up.sh apps/mobile/e2e/seed-e2e.sql),
# o painel em http://localhost:3000 e a app web em http://localhost:8081 (ver README), ffmpeg e Playwright.
set -euo pipefail
cd "$(dirname "$0")"
OUT=${1:-out}
mkdir -p shots "$OUT"
cp ../../apps/web/public/brand/{logo-icon.png,wordmark-light.png} .
node capture.cjs shots
python3 - <<'PY'
import json
from PIL import Image
m = json.load(open("shots/manifest.json"))
for v in m.values():
    if v["w"] == 390:
        v["top"] = "#%02x%02x%02x" % Image.open("shots/" + v["file"]).convert("RGB").getpixel((10, 4))
json.dump(m, open("shots/manifest.json", "w"), indent=1)
PY
node render.cjs empresa "$OUT/KandoKids-Empresas-vertical.mp4"
node render.cjs pais "$OUT/KandoKids-Pais-vertical.mp4"
