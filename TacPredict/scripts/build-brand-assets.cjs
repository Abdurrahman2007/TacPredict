// Materialize TacPredict brand rasters from scripts/brand-source.jpg (InShot master).
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const sourceJpg = path.join(root, "scripts/brand-source.jpg");
const brandDir = path.join(root, "public/brand");

if (!fs.existsSync(sourceJpg)) {
  console.warn("[brand] scripts/brand-source.jpg missing — keeping existing public/brand assets");
  process.exit(0);
}

fs.mkdirSync(brandDir, { recursive: true });

const script = `
from PIL import Image
from pathlib import Path
src = Image.open(${JSON.stringify(sourceJpg)}).convert("RGBA")
w, h = src.size
side = min(w, h)
left = (w - side) // 2
top = (h - side) // 2
src = src.crop((left, top, left + side, top + side))
# Square masters ship with a large blue field. Crop to the mark so header, favicon, and OG fill the frame.
w, h = src.size
bg = src.getpixel((2, 2))[:3]
step = 4
minx, miny, maxx, maxy = w, h, 0, 0
for y in range(0, h, step):
    for x in range(0, w, step):
        p = src.getpixel((x, y))
        if abs(p[0] - bg[0]) + abs(p[1] - bg[1]) + abs(p[2] - bg[2]) > 52:
            if x < minx: minx = x
            if y < miny: miny = y
            if x > maxx: maxx = x
            if y > maxy: maxy = y
if maxx > minx and maxy > miny:
    pad = int(max(maxx - minx, maxy - miny) * 0.08)
    cx = (minx + maxx) // 2
    cy = (miny + maxy) // 2
    half = max(maxx - minx, maxy - miny) // 2 + pad
    box = (max(0, cx - half), max(0, cy - half), min(w, cx + half), min(h, cy + half))
    src = src.crop(box)
    side = min(src.size)
    src = src.crop((0, 0, side, side))
out = Path(${JSON.stringify(brandDir)})

def save(name, size):
    im = src.resize((size, size), Image.Resampling.LANCZOS)
    im.save(out / name, format="PNG", optimize=True)

save("app-icon-v2.png", 512)
save("apple-touch-icon-v2.png", 180)
save("social-logo-v2.png", 1200)
save("tacpredict-logo.png", 512)
for name in ("screenshot-markets.png", "screenshot-portfolio.png", "screenshot-leaderboard.png"):
    save(name, 1200)
icons = [src.resize((s, s), Image.Resampling.LANCZOS) for s in (16, 32, 48)]
icons[0].save(
    Path(${JSON.stringify(path.join(root, "public/favicon.ico"))}),
    format="ICO",
    sizes=[(16, 16), (32, 32), (48, 48)],
    append_images=icons[1:],
)
print("[brand] refreshed from brand-source.jpg")
`;

try {
  execFileSync("python3", ["-c", script], { stdio: "inherit" });
} catch (err) {
  const committed = path.join(brandDir, "tacpredict-logo.png");
  if (fs.existsSync(committed)) {
    console.warn("[brand] Pillow is not available — keeping the committed public/brand assets");
    process.exit(0);
  }
  throw err;
}
