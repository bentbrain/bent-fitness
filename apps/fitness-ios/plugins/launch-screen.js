// The launch screen iOS shows before the app starts: the byo.fitness wordmark
// centred on the page colour, graphite letters on the light page and light
// letters with a cyan dot on graphite in dark mode. It follows the
// device's appearance, since the app's own Appearance setting applies once
// the app runs.
const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");
const wordmark = require("@bent/fitness-contracts/wordmark.json");

/** The page colours and the wordmark's colours, from global.css. */
const colours = {
  light: { page: "#F4F9FA", letters: "#10151A", dot: "#10151A" },
  dark: { page: "#10151A", letters: "#F4F9FA", dot: "#50E7F5" },
};

/** The wordmark's width on the launch screen, in points. */
const width = 192;

/** The wordmark as an SVG in one appearance's colours, sized in points. */
function wordmarkSvg({ letters, dot }) {
  const [, , w, h] = wordmark.viewBox.split(" ").map(Number);
  const height = Math.round((width * h) / w);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${wordmark.viewBox}">
  <path fill="${letters}" fill-rule="evenodd" d="${wordmark.letters}"/>
  <path fill="${dot}" fill-rule="evenodd" d="${wordmark.dot}"/>
</svg>
`;
}

/** An sRGB colour component for an asset catalog, such as "0.063". */
function component(hex, index) {
  return (parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255).toFixed(3);
}

function colourEntry(hex) {
  return {
    "color-space": "srgb",
    components: { red: component(hex, 0), green: component(hex, 1), blue: component(hex, 2), alpha: "1.000" },
  };
}

const dark = [{ appearance: "luminosity", value: "dark" }];
const info = { author: "xcode", version: 1 };

/** The asset catalog entries: the page colour and the wordmark, each with a dark variant. */
function assets() {
  return {
    "SplashScreenBackground.colorset/Contents.json": JSON.stringify({
      colors: [
        { idiom: "universal", color: colourEntry(colours.light.page) },
        { idiom: "universal", appearances: dark, color: colourEntry(colours.dark.page) },
      ],
      info,
    }),
    "SplashScreen.imageset/Contents.json": JSON.stringify({
      images: [
        { idiom: "universal", filename: "wordmark-light.svg" },
        { idiom: "universal", appearances: dark, filename: "wordmark-dark.svg" },
      ],
      info,
      properties: { "preserves-vector-representation": true },
    }),
    "SplashScreen.imageset/wordmark-light.svg": wordmarkSvg(colours.light),
    "SplashScreen.imageset/wordmark-dark.svg": wordmarkSvg(colours.dark),
  };
}

/** The storyboard with the page colour behind the centred wordmark. */
function brandStoryboard(source) {
  const background = '<color key="backgroundColor" systemColor="systemBackgroundColor"/>';
  if (!source.includes(background)) throw new Error("The launch screen storyboard has an unexpected background.");
  const page = colours.light.page;
  return source
    .replace(background, '<color key="backgroundColor" name="SplashScreenBackground"/>')
    .replace(
      "<resources>",
      `<resources>\n        <namedColor name="SplashScreenBackground">\n            <color red="${component(page, 0)}" green="${component(page, 1)}" blue="${component(page, 2)}" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>\n        </namedColor>`,
    );
}

/** @type {import("expo/config-plugins").ConfigPlugin} */
function withLaunchScreen(config) {
  return withDangerousMod(config, [
    "ios",
    (mod) => {
      const dir = path.join(mod.modRequest.platformProjectRoot, mod.modRequest.projectName);
      for (const [file, contents] of Object.entries(assets())) {
        const target = path.join(dir, "Images.xcassets", file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, contents);
      }
      const storyboard = path.join(dir, "SplashScreen.storyboard");
      fs.writeFileSync(storyboard, brandStoryboard(fs.readFileSync(storyboard, "utf8")));
      return mod;
    },
  ]);
}

module.exports = withLaunchScreen;
module.exports.assets = assets;
module.exports.brandStoryboard = brandStoryboard;
