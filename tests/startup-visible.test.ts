/** 主窗口只在编辑器可输入后显示。 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  ✔ ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  ✘ ${name}`);
    console.log(`      ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertValue(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

console.log("\n【启动窗口可见性】");

testCase("主窗口先隐藏预热，就绪后再显示", () => {
  const config = JSON.parse(
    readFileSync(join(process.cwd(), "src-tauri/tauri.conf.json"), "utf8"),
  ) as {
    app: {
      windows: Array<{
        label: string;
        visible?: boolean;
        skipTaskbar?: boolean;
        x?: number;
        y?: number;
        minWidth?: number;
        minHeight?: number;
      }>;
    };
  };
  const main = config.app.windows.find((window) => window.label === "main");
  assertValue(main?.visible === false, "主窗口不能在编辑器可输入前露出");
  assertValue(main?.skipTaskbar === true, "预热阶段不能提前占用任务栏");
  assertValue(main?.x === undefined && main?.y === undefined, "不能把主窗口预创建在屏幕外");
});

testCase("主窗口保留设置页与编辑区所需的最小尺寸", () => {
  const config = JSON.parse(
    readFileSync(join(process.cwd(), "src-tauri/tauri.conf.json"), "utf8"),
  ) as {
    app: { windows: Array<{ label: string; minWidth?: number; minHeight?: number }> };
  };
  const main = config.app.windows.find((window) => window.label === "main");
  assertValue(main?.minWidth === 720, "主窗口最小宽度不是 720px");
  assertValue(main?.minHeight === 520, "主窗口最小高度不是 520px");
});

testCase("入口不再绘制 Nota 加载动画", () => {
  const html = readFileSync(join(process.cwd(), "windows/index.html"), "utf8");
  assertValue(!html.includes('id="nota-boot"'), "仍有启动文字层");
  assertValue(!html.includes("html:not([data-booted]) #root"), "应用内容仍被启动层遮住");
});

testCase("the no-document state has no landing screen", () => {
  const area = readFileSync(join(process.cwd(), "src/ui/EditorArea.tsx"), "utf8");
  assertValue(!area.includes("@/ui/Home"), "EditorArea still imports the landing screen");
  assertValue(!area.includes("<Home"), "EditorArea still renders the landing screen");
  assertValue(!existsSync(join(process.cwd(), "src/ui/Home.tsx")), "Home.tsx still exists");
  assertValue(!existsSync(join(process.cwd(), "src/styles/home.css")), "home.css still exists");
});

testCase("closing the final tab closes its editor window", () => {
  const documents = readFileSync(join(process.cwd(), "src/ui/useDocuments.ts"), "utf8");
  const area = readFileSync(join(process.cwd(), "src/ui/EditorArea.tsx"), "utf8");
  assertValue(
    documents.includes("if (list.length === 0) {") &&
      documents.includes("await api.window.quit();"),
    "closeDoc does not terminate the editor process when no tabs remain",
  );
  assertValue(
    area.includes("else void closeDoc(activeDoc.id);"),
    "the shared Vim close command no longer uses the final-tab close path",
  );
});

testCase("编辑器聚焦后才宣告 ready", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/EditorPane.tsx"), "utf8");
  const boot = readFileSync(join(process.cwd(), "src/ui/useBootReveal.ts"), "utf8");
  assertValue(source.includes("finishEditorBootstrap("), "EditorPane 没有走统一启动收尾");
  const helper = boot.indexOf("export function finishEditorBootstrap");
  const focusFirst = boot.indexOf("editor.focusAtStart()", helper);
  const editable = boot.indexOf('contenteditable="true"', helper);
  const ready = boot.indexOf("markEditorReady();", helper);
  assertValue(helper >= 0, "缺少编辑器启动收尾函数");
  assertValue(focusFirst > helper && editable > focusFirst, "没有在聚焦后确认可编辑面");
  assertValue(ready > editable, "markEditorReady 必须排在聚焦和可编辑面确认之后");
});

testCase("startup does not restore settings or about windows", () => {
  const startup = readFileSync(join(process.cwd(), "src/ui/useStartup.ts"), "utf8");
  assertValue(
    !startup.includes("session?.windows?.settings") &&
      !startup.includes("session?.windows?.about"),
    "startup reopens utility windows and creates duplicate windows",
  );
});

testCase("Milkdown 根节点在创建视图前接入文档", () => {
  const source = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/assemble.ts"), "utf8");
  const attach = source.indexOf("root.replaceChildren(mount)");
  const create = source.indexOf("const editor = await Editor.make()");
  assertValue(attach >= 0, "缺少 Milkdown 根节点接入");
  assertValue(
    create >= 0 && attach < create,
    "Milkdown 在游离节点中创建，WebKit 不会挂载 ProseMirror",
  );
});

testCase("旧编辑器销毁不会清空替代实例的挂载点", () => {
  const source = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/editor/create.ts"), "utf8");
  const destroy = source.indexOf("destroy: () => {");
  const destroyEnd = source.indexOf("};", destroy);
  const block = source.slice(destroy, destroyEnd);
  assertValue(destroy >= 0 && destroyEnd > destroy, "缺少编辑器销毁实现");
  assertValue(
    !block.includes("root.replaceChildren()"),
    "旧实例销毁会清空 React 严格模式下新实例的挂载点",
  );
});

testCase("窗口同时等待界面主题和文档主题", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/useBootReveal.ts"), "utf8");
  assertValue(source.includes("documentThemeReady"), "揭幕没有等待文档主题");
  assertValue(source.includes("DOCUMENT_THEME_READY_EVENT"), "文档主题完成时不会唤醒揭幕");
});

testCase("字体诊断排在窗口揭幕后的空闲帧", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/useDocTheme.ts"), "utf8");
  const gate = source.indexOf("deferUntilWindowIdle(() =>");
  const load = source.indexOf("document.fonts.load", gate);
  assertValue(gate >= 0, "字体诊断没有等待窗口揭幕");
  assertValue(load > gate, "字体诊断仍在揭幕前主动加载全部主题字体");
  assertValue(
    !source.includes('t("Missing font")') &&
      !source.includes("missingPreferredFontFamily"),
    "切换文档主题时仍会弹出缺少字体提示",
  );
});

testCase("大体积文档主题只保留最后一份绘制缓存", () => {
  const source = readFileSync(join(process.cwd(), "src/styles/doc-theme.ts"), "utf8");
  assertValue(
    /paintedThemeCacheLimit\s*=\s*1\b/.test(source),
    "大型导入主题仍可能同时保留四份 CSS 与绘制结果",
  );
});

testCase("macOS 开关跟随主题色", () => {
  const color = readFileSync(join(process.cwd(), "src/styles/theme/color.css"), "utf8");
  const mac = color.match(/\[data-ui-style="macos"\]\[data-ui-mode="(?:light|dark)"\][\s\S]*?\n\}/g) ?? [];
  assertValue(mac.length >= 2, "找不到 macOS 两档颜色");
  for (const block of mac) {
    assertValue(block.includes("--switch-on: var(--accent)"), "macOS 开关仍绕过主题色");
  }
});

testCase("enabled switches follow the active accent across imported themes", () => {
  const controls = readFileSync(join(process.cwd(), "src/styles/settings-controls.css"), "utf8");
  const rule = /\.stg-switch\[aria-checked="true"\]\s*\{([\s\S]*?)\}/.exec(controls)?.[1] ?? "";
  assertValue(rule.includes("background: var(--accent) !important"), "switch fill can be overridden by a theme");
  assertValue(rule.includes("border-color: var(--accent) !important"), "switch border ignores the accent");

  const theme = readFileSync(join(process.cwd(), "src/styles/applyTheme.ts"), "utf8");
  assertValue(
    theme.includes('root.style.setProperty(property, value, "important")'),
    "user accent variables can be overridden by an imported theme",
  );
});

testCase("窗口真正显示后重新把焦点交给正文", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/EditorPane.tsx"), "utf8");
  const handler = source.indexOf("const focusAfterReveal");
  assertValue(
    source.includes('window.addEventListener("nota-window-shown"'),
    "没有监听窗口显示完成事件",
  );
  assertValue(
    handler >= 0 && source.indexOf("handleRef.current?.focus()", handler) > handler,
    "原生窗口显示后没有重新聚焦正文",
  );
});

testCase("source mode fills the editor viewport without a lower boundary", () => {
  const css = readFileSync(join(process.cwd(), "node_modules/@nota-md/core/src/styles/editor.css"), "utf8");
  const paneRule = /\.editor-pane-source\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
  const rule = /\.editor-pane-source\s+\.editor-mount\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
  const editorRule =
    /\.editor-pane-source\s+\.editor-mount\s+\.cm-editor\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
  assertValue(paneRule.includes("display: flex;"), "source mode is not a flex column");
  assertValue(
    paneRule.includes("flex-direction: column;"),
    "source mode does not stack its editor vertically",
  );
  assertValue(
    paneRule.includes("overflow: hidden;"),
    "source mode still scrolls outside CodeMirror",
  );
  assertValue(paneRule.includes("height: 100%;"), "source pane does not fill the editor column");
  assertValue(rule.includes("flex: 1 1 0;"), "source mount does not consume remaining height");
  assertValue(rule.includes("height: auto;"), "source mount still depends on percentage height");
  assertValue(rule.includes("min-height: 0;"), "source mount cannot shrink inside the pane");
  assertValue(rule.includes("display: flex;"), "source mount does not establish the CodeMirror height chain");
  assertValue(
    rule.includes("flex-direction: column;"),
    "source mount cannot stretch CodeMirror vertically",
  );
  assertValue(editorRule.includes("flex: 1 1 auto;"), "CodeMirror root does not grow inside the mount");
  assertValue(editorRule.includes("height: 100%;"), "CodeMirror root does not fill the source mount");
  assertValue(editorRule.includes("min-height: 0;"), "CodeMirror root cannot shrink inside the mount");
  const scrollerRule =
    /\.editor-pane-source\s+\.editor-mount\s+\.cm-scroller\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
  const contentRule =
    /\.editor-pane-source\s+\.editor-mount\s+\.cm-content\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
  assertValue(scrollerRule.includes("height: 100%;"), "source scroller does not fill CodeMirror");
  assertValue(
    scrollerRule.includes("overflow-y: auto !important;"),
    "source CodeMirror cannot scroll to the document end",
  );
  assertValue(
    contentRule.includes("min-height: 100%;"),
    "short source documents leave an undefined area below the content",
  );
  assertValue(
    contentRule.includes("padding-bottom: max(24px, 10vh) !important;"),
    "source mode keeps a fixed bottom spacer",
  );
  assertValue(
    contentRule.includes("max-width: none;"),
    "source mode still caps content to the WYSIWYG paper width",
  );
  assertValue(
    contentRule.includes("margin: 0;"),
    "source content retains the centred paper margins",
  );
  assertValue(
    contentRule.includes("padding-right: 56px !important;") &&
      contentRule.includes("padding-left: 24px !important;") &&
      scrollerRule.includes("padding-left: 32px;"),
    "source line numbers are not placed beside the content inside the left paper margin",
  );
  assertValue(
    !/\.editor-pane-source\s+\.editor-mount\s+\.cm-gutters\s*\{[^}]*padding-top:/s.test(css),
    "source gutters add a second top offset that misaligns line numbers",
  );
  assertValue(
    /\.editor-pane-source\s+\.editor-mount\s+\.cm-gutters\s*\{[^}]*align-items:\s*flex-start\s*!important;/.test(
      css,
    ) &&
      /\.editor-pane-source\s+\.editor-mount\s+\.cm-gutter\s*\{[^}]*justify-content:\s*flex-start\s*!important;/.test(
        css,
      ),
    "document themes can vertically centre the source gutter",
  );
  assertValue(
    /\.editor-pane-source\s+\.editor-mount\s+\.cm-lineNumbers\s+\.cm-gutterElement\s*\{[^}]*display:\s*block\s*!important;[^}]*align-items:\s*initial\s*!important;[^}]*line-height:\s*inherit\s*!important;/s.test(
      css,
    ),
    "wrapped source lines can vertically centre their line numbers",
  );
  assertValue(
    /\.editor-pane-source\s+\.editor-mount\s+\.cm-line\.cm-activeLine\s*\{[^}]*background-color:\s*transparent\s*!important/s.test(
      css,
    ),
    "source mode paints the active-line strip",
  );
});

testCase("揭幕动作是显示原生窗口，而不是播放网页动画", () => {
  const source = readFileSync(join(process.cwd(), "src/ui/useBootReveal.ts"), "utf8");
  assertValue(/api\.window\s*\.showMain\(\)/.test(source), "没有调用宿主显示窗口");
  assertValue(!source.includes("opacity"), "仍有网页透明度动画");
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail > 0) process.exitCode = 1;
