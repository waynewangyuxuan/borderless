import { chromium } from "playwright-core";
import { mkdtempSync } from "node:fs";
const ext = "/Users/wang/mytranslator";
const profile = mkdtempSync("/tmp/mt-spike-");
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: chromium.executablePath(),
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 10000 });
console.log("sw:", sw.url());
const page = await ctx.newPage();
await page.goto("https://paulgraham.com/greatwork.html");
const r = await sw.evaluate(async () => {
  const tabs = await chrome.tabs.query({}); const tab = tabs[tabs.length - 1];
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["src/content.js"] });
  return await chrome.tabs.sendMessage(tab.id, { type: "toggle" });
});
console.log("toggle reply:", JSON.stringify(r));
await page.waitForTimeout(1500);
console.log("slots:", await page.locator(".mt-translation").count());
await ctx.close();
