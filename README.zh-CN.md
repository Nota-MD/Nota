<p align="center">
  <img src="https://nota-md.github.io/assets/nota.svg" width="92" alt="Nota 图标">
</p>

<h1 align="center">Nota</h1>

<p align="center">
  你最后需要的所见即所得 Markdown 编辑器。
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <strong>简体中文</strong> ·
  <a href="https://github.com/Nota-MD/Nota/releases">下载</a> ·
  <a href="https://nota-md.github.io/zh-CN.html">官网</a> ·
  <a href="https://nota-md.github.io/docs/">文档</a>
</p>

<p align="center">
  <a href="https://github.com/Nota-MD/Nota/releases">
    <img alt="版本" src="https://img.shields.io/badge/release-v0.23.2--unstable-e95420?style=flat-square">
  </a>
  <a href="https://www.npmjs.com/package/@nota-md/core">
    <img alt="npm 上的 Nota Core" src="https://img.shields.io/npm/v/@nota-md/core?label=core&style=flat-square">
  </a>
  <a href="LICENSE">
    <img alt="许可证" src="https://img.shields.io/badge/license-BSD--2--Clause-2e3440?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota/releases">
    <img alt="平台" src="https://img.shields.io/badge/platforms-Linux%20%7C%20Windows%20%7C%20macOS-5e6272?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota-plugins">
    <img alt="拓展" src="https://img.shields.io/badge/extensions-Nota--plugins-6f42c1?style=flat-square">
  </a>
  <a href="https://github.com/Nota-MD/Nota-themes">
    <img alt="主题" src="https://img.shields.io/badge/themes-Nota--themes-eda870?style=flat-square">
  </a>
</p>

<p align="center">
  <img src="docs/images/nota-editing-demo.gif" width="960" alt="在 Nota 中逐字输入 Markdown，标题、粗体、链接和列表随输入即时排版">
</p>

## 获取 Nota

前往 [GitHub Releases](https://github.com/Nota-MD/Nota/releases/latest) 下载适合你的平台的安装包。遇到问题，或希望申请支持新的平台，请提交 [Issue](https://github.com/Nota-MD/Nota/issues)。

macOS 安装包目前未签名，也未经过公证。首次启动若被 Gatekeeper 拦截，请先核对发布页提供的 `SHA256SUMS.txt`，再按发布说明解除隔离。

### Arch Linux（AUR）

Arch Linux 用户可以安装预编译的 [AUR nota-md-bin](https://aur.archlinux.org/packages/nota-md-bin)，或使用 [AUR nota-md](https://aur.archlinux.org/packages/nota-md) 从源码构建。二者只需安装一个。

## Nota 是什么

Nota 是一个基于 Tauri 构建的自由、开源 Markdown 编辑器，采用 [BSD 2-Clause](LICENSE) 许可证。它面向习惯 Typora 工作流的用户，提供本地优先、所见即所得的写作体验。

Nota 首先关注写作与编辑的连贯感。性能和 AI 能力应当服务于这一目标，而不是反过来支配编辑器。

### npm 上的 Nota Core

与宿主无关的编辑器内核以
[`@nota-md/core`](https://www.npmjs.com/package/@nota-md/core) 发布。它在独立的
[`nota-core`](https://github.com/nota-md/nota-core) 仓库中开发，桌面外壳通过
包依赖使用：

```sh
npm install @nota-md/core
```

## 独特能力

- 接近 Typora 的编辑体验。输入处理、编辑模式、菜单和快捷键经过统一设计，便于从原有工作流迁移。
- 所见即所得，同时保留源码模式。保存到磁盘的始终是普通、可移植的 Markdown。
- 使用 MathJax 排版 LaTeX，并支持文档主题自带的数学字体。
- 在所见即所得模式下可选择 Knuth-Plass 段落断行。
- 本地优先。文档不依赖私有格式或云端账户，可由其他编辑器读取，也可在 Git diff 中正常审阅。
- 基于 Lua 的拓展系统。只安装需要的拓展，可随时启用、禁用或卸载。
- 支持 [Distribution Profile](distributions/README.md)。通过编辑配置文件和品牌资源，制作组织或企业专属发行版。
- 界面主题与文档主题相互独立，也支持转换来自 Typora 和 Linux 桌面环境的主题样式。

## 以人为本

Nota 的诞生并不是为了名誉或利益，而是为了切实改善每一个人的书写和编辑体验。

软件应当适配人，而不是要求人去适应软件。

## 完全自由

Nota 使用 [BSD 2-Clause](LICENSE) 发行。这是经过 OSI 认证的宽松自由软件许可证，允许使用、修改和再发布，同时要求保留版权声明与免责声明。

Nota 也受 UNIX 与 KISS 理念影响：把复杂任务拆成清晰、可组合的小块，只做必要的事，并把它们做好。

## Nota 生态

[Nota-MD](https://github.com/Nota-MD) 不只维护 Nota 主程序，还维护以下项目：

| 仓库 | 内容 |
|---|---|
| [Nota-plugins](https://github.com/Nota-MD/Nota-plugins) | 官方维护的 Lua 拓展 |
| [Nota-themes](https://github.com/Nota-MD/Nota-themes) | 官方维护的界面主题与文档主题 |
| [Nota-devkit](https://github.com/Nota-MD/Nota-devkit) | 官方开发套件、校验器与实时预览工具 |
| [Nota-docs](https://github.com/Nota-MD/Nota-docs) | 用户文档与开发者文档 |
| [Nota-public-relations](https://github.com/Nota-MD/Nota-public-relations) | 公共关系、品牌与发布资料 |

## 从源码构建

需要 Rust 1.85 或更高版本，以及 Node.js。Linux 使用 WebKitGTK 4.1；Windows 使用 Microsoft Edge WebView2，不使用 WebKitGTK。

```sh
npm install
npm run app
```

提交前的常用检查：

```sh
npm run verify:light
npm run verify:full
```

轻量检查适合日常开发；完整检查还会运行 Chromium 与 WebKitGTK 浏览器测试、完整 Rust 测试、文档同步检查和生产构建。各平台依赖与无头测试方法见 [`docs/06-build-run-test.md`](docs/06-build-run-test.md)。

## 参与贡献

Nota 欢迎任何人参与贡献，也欢迎使用 AI 辅助开发。提交者必须理解提交内容、确认许可证，并亲自完成相关测试。

开始之前请阅读 [贡献规则](CONTRIBUTING.md)。

## 项目状态

Nota 当前通过 unstable 通道发布测试版本。功能完成度与缺陷状态以 [`docs/10-feature-matrix.md`](docs/10-feature-matrix.md) 和 [`docs/07-feature-status.md`](docs/07-feature-status.md) 为准。

## 许可证

Nota 使用 [BSD 2-Clause License](LICENSE)。第三方组件、字体、图标与其他资源的来源和许可证见 [`THIRD-PARTY.md`](THIRD-PARTY.md)。

## 其他支持

本项目认可并支持 [LINUX DO 社区](https://linux.do/)。

感谢 LINUX DO 为开发者提供分享技术知识与开源工作的平台。
