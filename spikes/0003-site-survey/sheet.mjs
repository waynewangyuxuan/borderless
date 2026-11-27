import { chromium } from "playwright-core";
import { readdirSync, existsSync, readFileSync } from "node:fs";
const uri = (f) => `data:image/png;base64,${readFileSync(f).toString("base64")}`;

const out = new URL("./out/", import.meta.url).pathname;
const slugs = readdirSync(out).filter((s) => existsSync(`${out}${s}/a-before.png`));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1320, height: 960 } });

for (const slug of slugs) {
  const m = JSON.parse(readFileSync(`${out}${slug}/metrics.json`, "utf8"));
  const pair = (b, a) =>
    existsSync(`${out}${slug}/${b}`)
      ? `<div class=row><img src="${uri(`${out}${slug}/${b}`)}"><img src="${uri(`${out}${slug}/${a}`)}"></div>`
      : "";
  await page.setContent(
    `<style>body{margin:0;font:16px sans-serif;background:#222;color:#fff}.row{display:flex;gap:10px;margin:5px}img{width:640px;height:450px}</style>
     <div style="padding:4px 10px">${slug} · jump=${m.anchorJump} · newOverflow=${m.replace?.newOverflow}</div>
     ${pair("a-before.png", "a-after.png")}${pair("b-before.png", "b-after.png")}`,
    { waitUntil: "load" },
  );
  await page.screenshot({ path: `${out}${slug}/sheet.jpg`, fullPage: true, type: "jpeg", quality: 70 });
}
await browser.close();
console.log(`sheets: ${slugs.length}`);
