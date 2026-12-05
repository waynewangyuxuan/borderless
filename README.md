# 无界 Borderless

把网页原地换成你的语言。按一下 ⌥A，整页文字变成中文，排版、链接、代码都不动；再按一下回到原文。默认用 DeepSeek 翻译（一篇长文几分钱人民币），也可以换成 Claude；用你自己的 API key。

## 它做得好的地方

- **原位替换**：不是在原文下面塞一段译文，而是让页面看起来本来就是中文。
- **保留结构**：链接、加粗、行内代码、代码块、数学公式原样保留。
- **术语不乱翻**：英文技术术语、人名、产品名保持英文，全文译法一致（模型能看到整页上下文）。
- **中文排版**：衬线字体的页面配宋体，无衬线配苹方；去掉中文斜体和英文标题的负字距。
- **不跳行**：译文比原文短，页面会变短，但你正在读的那段不会跑掉。
- **快**：屏幕上能看到的部分先翻；整页内容走 prompt 缓存；翻过的段落永久缓存。

## 安装

从 [Chrome 应用商店](https://chromewebstore.google.com/detail/olnmmnkfpaeplofagjninkmgimfodjde) 安装。Edge、Dia、Arc、Brave 这些 Chromium 内核的浏览器也能从这里装。首次安装会打开设置页，粘贴 DeepSeek API key 即可。

## 从源码安装（开发版）

```bash
npm install
npm run build
```

然后打开 `chrome://extensions`，开启「开发者模式」，「加载已解压的扩展程序」选 `.output/chrome-mv3`。首次安装会打开设置页，粘贴 DeepSeek API key 并验证即可。想要更高质量，可以在「高级」里填 Claude key，把翻译模型换成 Claude，或打开校对。

开发时用 `npm run dev`，会自动打开一个带插件的 Chrome 并热更新。

## 结构

- `lib/segment.ts`：把页面切成段，每段内的链接、加粗等记成 `<gN>…</gN>`，代码等不翻的内容记成 `<xN/>`。
- `lib/translate.ts`：整页作为缓存前缀发给模型（DeepSeek 或 Claude），按批流式返回 `<t id="N">…</t>`。
- `lib/render.ts`：按标签重建段落、恢复原文、调整中文字体。
- `lib/page.ts`：调度批次、按阅读顺序翻译、固定阅读位置。
- `entrypoints/`：后台、页面脚本（含右下角状态条）、弹出面板、设置页。
