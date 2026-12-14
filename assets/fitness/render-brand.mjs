/** Run with Bun at the repository root after updating the vector masters. */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import wordmark from "../../packages/fitness-contracts/src/wordmark.json" with { type: "json" };

const web = new URL("../../apps/fitness/public/", import.meta.url);
const native = new URL(
  "../../packages/fitness-contracts/assets/ket/",
  import.meta.url,
);
const sharp = createRequire(new URL("../package.json", web))("sharp");
const source = await readFile(new URL("icon.svg", web), "utf8");
// Apple applies a platform mask to the full-bleed artwork.
const full = source.replace(/ rx="[^"]+"/, "");
function png(svg, size) {
  return sharp(Buffer.from(svg), { density: 288 })
    .resize(size, size)
    .removeAlpha()
    .png()
    .toBuffer();
}
for (const [name, size] of [
  ["apple-touch-icon", 180],
  ["icon-192", 192],
  ["icon-512", 512],
  ["favicon-32x32", 32],
]) {
  await writeFile(new URL(name + ".png", web), await png(full, size));
}
await writeFile(new URL("icon.png", native), await png(full, 1024));
await writeFile(
  new URL("icon-tinted.png", native),
  await png(
    full.replaceAll("#50E7F5", "#191919").replaceAll("#10151A", "#FFFFFF"),
    1024,
  ),
);

// ICO directory with one 32-bit PNG entry at each common browser size.
const sizes = [16, 32, 48];
const directory = Buffer.alloc(6 + sizes.length * 16);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
const images = [];
for (const [i, size] of sizes.entries()) {
  const image = await sharp(Buffer.from(source), { density: 144 })
    .resize(size)
    .png()
    .toBuffer();
  const pos = 6 + i * 16;
  directory[pos] = directory[pos + 1] = size;
  directory.writeUInt16LE(1, pos + 4);
  directory.writeUInt16LE(32, pos + 6);
  directory.writeUInt32LE(image.length, pos + 8);
  directory.writeUInt32LE(offset, pos + 12);
  images.push(image);
  offset += image.length;
}
await writeFile(
  new URL("favicon.ico", web),
  Buffer.concat([directory, ...images]),
);

// The social card uses the icon's silhouette directly on graphite.
const mark = source
  .slice(source.indexOf("<g>"), source.indexOf("</svg>"))
  .replace(/<rect [^>]*\/>/, "")
  .replace("#10151A", "#50E7F5");
const social = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
<rect width="1200" height="630" fill="#10151A"/>
<g transform="translate(83 155) scale(0.625)">${mark}</g>
<g transform="translate(407 315) scale(1.61)" fill-rule="evenodd">
<path fill="#F4F9FA" d="${wordmark.letters}"/>
<path fill="#50E7F5" d="${wordmark.dot}"/>
</g></svg>`;
await writeFile(
  new URL("byo-fitness.png", web),
  await sharp(Buffer.from(social)).removeAlpha().png().toBuffer(),
);
