import { chromium } from "playwright-core";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";

const here = new URL(".", import.meta.url).pathname;
const only = process.argv.slice(2);
const pages = readFileSync(here + "pages.txt", "utf8")
  .trim()
  .split("\n")
  .map((l) => l.trim().split(/\s+/))
  .filter(([slug]) => !only.length || only.includes(slug));
const inpage = readFileSync(here + "inpage.js", "utf8");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const BLOCKED = /just a moment|access denied|attention required|verify you are human|captcha|forbidden/i;

async function survey(browser, slug, url) {
  const dir = `${here}out/${slug}/`;
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, userAgent: UA, locale: "en-US" });
  const page = await ctx.newPage();
  const result = { slug, url };
  try {
    const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
    result.status = res?.status();
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    result.title = await page.title();
    if (BLOCKED.test(result.title) || (result.status ?? 200) >= 400) {
      result.blocked = true;
      await page.screenshot({ path: dir + "blocked.png" });
      return result;
    }
    const h0 = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < Math.min(h0, 30000); y += 1500) {
      await page.evaluate((yy) => window.scrollTo(0, yy), y);
      await page.waitForTimeout(120);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(600);
    result.lazyGrowth = (await page.evaluate(() => document.documentElement.scrollHeight)) - h0;
    await page.evaluate(inpage);
    result.metrics = await page.evaluate(() => window.__survey.analyze());
    const hasAnchor = await page.evaluate(() => window.__survey.anchor());

    await page.screenshot({ path: dir + "a-before.png" });
    if (hasAnchor) {
      await page.evaluate(() => {
        const p = document.querySelector("[data-survey-anchor]");
        window.scrollBy(0, p.getBoundingClientRect().top - 300);
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: dir + "b-before.png" });
    }
    const topBefore = await page.evaluate(() => window.__survey.anchorTop());
    result.replace = await page.evaluate(() => window.__survey.replaceAll());
    await page.waitForTimeout(800);
    result.anchorJump = hasAnchor ? (await page.evaluate(() => window.__survey.anchorTop())) - topBefore : null;
    if (hasAnchor) {
      await page.screenshot({ path: dir + "b-after-jump.png" });
      await page.evaluate(() => {
        const p = document.querySelector("[data-survey-anchor]");
        window.scrollBy(0, p.getBoundingClientRect().top - 300);
      });
      await page.waitForTimeout(300);
      await page.screenshot({ path: dir + "b-after.png" });
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: dir + "a-after.png" });
  } catch (err) {
    result.error = String(err.message || err).slice(0, 300);
  } finally {
    writeFileSync(dir + "metrics.json", JSON.stringify(result, null, 2));
    await ctx.close();
  }
  return result;
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
const queue = [...pages];
const results = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const [slug, url] = queue.shift();
      const r = await survey(browser, slug, url);
      results.push(r);
      console.log(`${slug}\t${r.blocked ? "BLOCKED" : r.error ? "ERROR " + r.error.slice(0, 80) : "ok"}\tjump=${r.anchorJump}\tnewOverflow=${r.replace?.newOverflow}`);
    }
  }),
);
await browser.close();
if (!only.length) writeFileSync(here + "out/summary.json", JSON.stringify(results, null, 2));
