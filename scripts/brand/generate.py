"""Gera todos os ficheiros de marca a partir de brand/source (logótipo Kando Kids).
Uso: python3 scripts/brand/generate.py"""
from pathlib import Path
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "brand" / "source"
NAVY, GOLD, WHITE = (26, 49, 87), (205, 156, 68), (255, 255, 255)


def square(img: Image.Image, size: int, fill: float, bg=(0, 0, 0, 0)) -> Image.Image:
    """Coloca a imagem centrada num quadrado, ocupando `fill` do lado."""
    canvas = Image.new("RGBA", (size, size), bg)
    scale = fill * size / max(img.size)
    im = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas


def white_to_alpha(img: Image.Image) -> Image.Image:
    """Fundo branco → transparente, recuperando a cor original nas margens (sem "lavar" o dourado)."""
    rgb = img.convert("RGB")
    out = Image.new("RGBA", rgb.size)
    src, dst = rgb.load(), out.load()
    for y in range(rgb.height):
        for x in range(rgb.width):
            r, g, b = src[x, y]
            a = max(255 - r, 255 - g, 255 - b) / 255  # quanto se afasta do branco
            a = 0.0 if a < 0.05 else min(1.0, a / 0.75)
            if a == 0:
                dst[x, y] = (0, 0, 0, 0)
            else:
                un = lambda c: max(0, min(255, round((c - (1 - a) * 255) / a)))
                dst[x, y] = (un(r), un(g), un(b), round(a * 255))
    return out.crop(out.getbbox())


def recolor_navy(img: Image.Image, to=WHITE) -> Image.Image:
    """Versão clara: o azul passa a branco (para fundos escuros); o dourado mantém-se."""
    px = img.load()
    out = img.copy()
    po = out.load()
    for y in range(img.height):
        for x in range(img.width):
            r, g, b, a = px[x, y]
            if a and b > r + 15:  # tons azuis
                po[x, y] = (*to, a)
    return out


icon = Image.open(SRC / "logo-icon.png").convert("RGBA")
full = Image.open(SRC / "logo-full.png").convert("RGBA")
wordmark = white_to_alpha(Image.open(SRC / "wordmark.png"))

outputs = {}

# --- Web (Next.js) ---
web = ROOT / "apps" / "web"
(web / "public" / "brand").mkdir(parents=True, exist_ok=True)
outputs[web / "app" / "icon.png"] = square(icon, 512, 0.92)
outputs[web / "app" / "apple-icon.png"] = square(icon, 180, 0.8, (255, 255, 255, 255))
outputs[web / "public" / "brand" / "logo-icon.png"] = square(icon, 256, 1.0)
outputs[web / "public" / "brand" / "logo-full.png"] = full.resize((600, round(600 * full.height / full.width)), Image.LANCZOS)
outputs[web / "public" / "brand" / "wordmark.png"] = wordmark.resize((480, round(480 * wordmark.height / wordmark.width)), Image.LANCZOS)
outputs[web / "public" / "brand" / "wordmark-light.png"] = recolor_navy(outputs[web / "public" / "brand" / "wordmark.png"])

# --- App (Expo) ---
mob = ROOT / "apps" / "mobile" / "assets" / "images"
outputs[mob / "icon.png"] = square(icon, 1024, 0.78, (255, 255, 255, 255))
outputs[mob / "android-icon-foreground.png"] = square(icon, 1024, 0.58)
outputs[mob / "android-icon-background.png"] = Image.new("RGBA", (1024, 1024), (255, 255, 255, 255))
mono = square(icon, 1024, 0.58)
mono_px = mono.load()
for y in range(mono.height):
    for x in range(mono.width):
        a = mono_px[x, y][3]
        mono_px[x, y] = (255, 255, 255, a)
outputs[mob / "android-icon-monochrome.png"] = mono
outputs[mob / "splash-icon.png"] = square(icon, 512, 1.0)
outputs[mob / "favicon.png"] = square(icon, 48, 0.95)
outputs[mob / "logo-icon.png"] = square(icon, 256, 1.0)
outputs[mob / "wordmark.png"] = outputs[web / "public" / "brand" / "wordmark.png"]
outputs[mob / "wordmark-light.png"] = outputs[web / "public" / "brand" / "wordmark-light.png"]

# --- App web instalável (PWA) ---
pub = ROOT / "apps" / "mobile" / "public"
outputs[pub / "pwa-192.png"] = square(icon, 192, 0.86, (255, 255, 255, 255))
outputs[pub / "pwa-512.png"] = square(icon, 512, 0.86, (255, 255, 255, 255))
outputs[pub / "pwa-maskable-512.png"] = square(icon, 512, 0.62, (255, 255, 255, 255))  # zona segura do Android
outputs[pub / "apple-touch-icon.png"] = square(icon, 180, 0.8, (255, 255, 255, 255))
outputs[pub / "badge-96.png"] = outputs[mob / "android-icon-monochrome.png"].resize((96, 96), Image.LANCZOS)

for path, img in outputs.items():
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, optimize=True)
    print(f"{path.relative_to(ROOT)}  {img.size[0]}x{img.size[1]}")
