# MyTranslator

个人版双语网页翻译插件（Chrome MV3）。点图标或按 Alt+A，译文出现在每段原文下面；再按一次全部移除。

引擎：Claude、OpenAI、DeepSeek，用你自己的 API key。

## 安装

1. 打开 `chrome://extensions`，打开右上角「开发者模式」。
2. 点「加载已解压的扩展程序」，选这个文件夹。
3. 右键插件图标 →「选项」，选引擎、填 key，保存。

不需要 Node，也没有构建步骤；改完代码在 `chrome://extensions` 点刷新即可。

## 结构

- `src/background.js`：点击图标时注入页面脚本；替页面调用翻译 API，并做内存缓存。
- `src/engines.js`：三个引擎。Claude 走 Messages API，OpenAI / DeepSeek 走 Chat Completions。
- `src/content.js`：找段落，进入视口附近才翻译，按批发送，插入译文。
- `src/options.*`：设置页，key 存在 `chrome.storage.local`。
