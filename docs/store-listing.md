# Chrome Web Store listing

Copy these fields into the developer dashboard. The name and the short description come from
`public/_locales/*/messages.json` and are not typed in the dashboard.

## Store listing

**Category:** Productivity → Tools
**Language:** English, plus a Chinese (Simplified) listing below

### Detailed description (English)

Borderless translates the page you are reading into your language, in place. The page keeps its
layout, links, formatting and code, so it reads like it was written in your language.

- Click the icon or press Alt+A. The part of the page you are looking at comes first, then the rest.
- Links, bold and italic text, inline code and code blocks stay where they were. Code is never translated.
- One page uses one set of terms. A word is translated the same way from the first paragraph to the last.
- Pages that change keep getting translated: new items in a feed, sections you expand, text the page updates.
- Click again to see the original page, exactly as it is now.
- Turn on "always translate" for a site, and its pages are translated as they load.

Translate into Simplified Chinese, Traditional Chinese, Japanese, Korean or English.

Borderless uses your own API key. DeepSeek is the default translator; Claude models from Anthropic
are also available, with an optional second pass by a stronger model that reviews the translation.
Translations are cached on your device, so a page you have already read costs nothing to read again.

Private by design: no account, no server of our own, no analytics. Page text goes from your browser
straight to the provider you chose, and only for pages you translate.

Open source: https://github.com/waynewangyuxuan/borderless

### 详细说明（简体中文）

无界把你正在读的网页原地翻译成你的语言。排版、链接、格式和代码都保持原样，读起来就像这页本来就是用你的语言写的。

- 点一下图标，或者按 Alt+A。你正在看的那一屏最先翻好，然后是其余部分。
- 链接、加粗、斜体、行内代码和代码块都留在原处。代码不会被翻译。
- 一页只用一套术语。同一个词从第一段到最后一段译法一致。
- 页面自己变化时会接着翻：信息流里新出现的条目、你展开的段落、页面更新的文字。
- 再点一下就回到原文，看到的是页面此刻的样子。
- 对某个网站打开"总是翻译"，它的页面一打开就会翻译。

可以翻译成简体中文、繁體中文、日本語、한국어 或 English。

无界使用你自己的 API key。默认用 DeepSeek 翻译；也可以选 Anthropic 的 Claude 模型，还可以打开一道校对：让更强的模型再检查一遍译文。译文缓存在你的设备上，读过的页面再打开不会再花钱。

不收集任何数据：没有账号，没有我们自己的服务器，没有统计。网页文字只在你翻译时，从你的浏览器直接发给你选的翻译服务。

开源：https://github.com/waynewangyuxuan/borderless

### Graphics

- Icon: `public/icon/128.png` (already in the zip).
- Screenshots, 1280×800: from `verify.mjs screens` (see `.wayne/verify/features/release.md`); upload
  the translated shots, optionally with one original for contrast. Up to 5.
- Small promo tile 440×280: `node .wayne/verify/scripts/render-tile.mjs <out.png>` (icon and wordmark).
- `.output/store-upload/` holds the zip, icon, screenshots and tile, ready to upload.

## Privacy practices

**Single purpose:**
Translate the web page the user is reading into the user's language, in place.

**Permission justifications:**

| Permission | Why |
|---|---|
| activeTab | Run on the current page only after the user clicks the toolbar icon or presses the shortcut. |
| scripting | Insert the translation script into that page after the user's click or shortcut, or on page load for sites the user chose to always translate. |
| storage | Keep the user's settings, API keys and the list of always-translated sites on the device. |
| unlimitedStorage | Keep translated text on the device so a page read before is not translated, or paid for, again. The cache grows with use. |
| Host permission: api.deepseek.com, api.anthropic.com | Send the page text to the translation provider the user chose, with the user's own API key. |
| Optional host permissions (http/https sites) | Requested for one site at a time, only when the user turns on "always translate" for it, so that site's pages are translated as they load. Not requested otherwise. |

**Remote code:** No. All code is in the package.

**Data usage:**
- Collected: Website content. The text of a page the user chooses to translate is sent to the
  translation provider the user configured (DeepSeek or Anthropic), to translate it. Nothing else.
- Certify: not sold to third parties; not used or transferred for purposes unrelated to the single
  purpose; not used to determine creditworthiness or for lending.

**Privacy policy URL:**
https://github.com/waynewangyuxuan/borderless/blob/main/docs/privacy.md

## Distribution

Free. All regions. Public.
