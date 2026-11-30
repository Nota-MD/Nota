/**
 * 图片显示地址的**纯路径判据**。
 *
 * 节点里的 `attrs.src` 必须保持 Markdown 原文；这里只算“屏幕上的 `<img>` 应该
 * 从哪个本机绝对路径加载”。真正转成 Tauri asset URL 的一步不在这里测（要真宿主）。
 */

import { api } from "../src/bridge/ipc";
import {
  localLocalImageSliceAbsoluteCorrectPath,
  readLocalImagePreview,
  resolveLocalImagePreviewPaths,
} from "../src/editor/video-view";

let pass = 0;
let fail = 0;

async function testCase(
  name: string,
  body3: () => void | Promise<void>,
): Promise<void> {
  try {
    await body3();
    pass++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    fail++;
    console.log(`  ✘ ${name}`);
    console.log(`      ${e instanceof Error ? e.message : String(e)}`);
  }
}

function equal(actual: unknown, expected: unknown, description: string): void {
  if (actual !== expected) throw new Error(`${description}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
}

console.log("\n【图片本地路径】");

await testCase("Unix 绝对路径原样交给宿主读成 data URL", () => {
  equal(localLocalImageSliceAbsoluteCorrectPath("/home/lqy/下载/monoton_n.svg", null), "/home/lqy/下载/monoton_n.svg", "绝对路径");
});

await testCase("相对路径按当前文档目录解析", () => {
  equal(
    localLocalImageSliceAbsoluteCorrectPath("./assets/a.png", "/home/lqy/稿子/甲.md"),
    "/home/lqy/稿子/assets/a.png",
    "当前目录",
  );
  equal(
    localLocalImageSliceAbsoluteCorrectPath("../img/a.png", "/home/lqy/稿子/甲.md"),
    "/home/lqy/img/a.png",
    "上级目录",
  );
});

await testCase("Windows 盘符与反斜杠相对路径", () => {
  equal(localLocalImageSliceAbsoluteCorrectPath("C:\\图\\a.png", null), "C:\\图\\a.png", "盘符绝对路径");
  equal(
    localLocalImageSliceAbsoluteCorrectPath("assets\\a.png", "C:\\稿子\\甲.md"),
    "C:\\稿子\\assets\\a.png",
    "Windows 相对路径",
  );
});

await testCase("file:// 地址去掉协议并解码", () => {
  equal(localLocalImageSliceAbsoluteCorrectPath("file:///home/lqy/a%20b.png", null), "/home/lqy/a b.png", "file URL");
  equal(
    localLocalImageSliceAbsoluteCorrectPath("file:///C:/Users/Nota/a.png", null),
    "C:/Users/Nota/a.png",
    "Windows file URL",
  );
  equal(
    localLocalImageSliceAbsoluteCorrectPath("file://server/share/a.png", null),
    "//server/share/a.png",
    "UNC file URL",
  );
});

await testCase("网络 / data / blob / asset 地址不碰", () => {
  for (const address of [
    "https://example.com/a.png",
    "http://localhost/a.png",
    "data:image/png;base64,AA==",
    "blob:http://localhost/x",
    "asset://localhost/a.png",
  ]) {
    equal(localLocalImageSliceAbsoluteCorrectPath(address, "/home/lqy/甲.md"), null, address);
  }
});

await testCase("没存过盘的文档无法猜相对路径", () => {
  equal(localLocalImageSliceAbsoluteCorrectPath("./a.png", null), null, "没有文档路径");
  equal(localLocalImageSliceAbsoluteCorrectPath("", "/home/lqy/a.md"), null, "空地址");
});

await testCase("URL-escaped relative paths keep a decoded fallback", () => {
  equal(
    JSON.stringify(
      resolveLocalImagePreviewPaths(
        "images/note%20image.png",
        "/home/lqy/docs/note.md",
      ),
    ),
    JSON.stringify({
      path: "/home/lqy/docs/images/note%20image.png",
      decodedPath: "/home/lqy/docs/images/note image.png",
    }),
    "relative fallback",
  );
});

await testCase("URL-escaped absolute paths decode every path segment", () => {
  equal(
    JSON.stringify(
      resolveLocalImagePreviewPaths(
        "/home/lqy/My%20Notes/image%20one.png",
        null,
      ),
    ),
    JSON.stringify({
      path: "/home/lqy/My%20Notes/image%20one.png",
      decodedPath: "/home/lqy/My Notes/image one.png",
    }),
    "absolute fallback",
  );
});

await testCase("encoded traversal and separators never change path boundaries", () => {
  const traversal = resolveLocalImagePreviewPaths(
    "%2e%2e/secret%20image.png",
    "/home/lqy/docs/note.md",
  );
  equal(
    traversal?.decodedPath,
    "/home/lqy/docs/%2e%2e/secret image.png",
    "encoded parent segment",
  );

  const slash = resolveLocalImagePreviewPaths(
    "folder/name%2Fhidden%20image.png",
    "/home/lqy/docs/note.md",
  );
  equal(
    slash?.decodedPath,
    undefined,
    "encoded slash segment",
  );

  const backslash = resolveLocalImagePreviewPaths(
    "folder/name%5Chidden%20image.png",
    "/home/lqy/docs/note.md",
  );
  equal(
    backslash?.decodedPath,
    undefined,
    "encoded backslash segment",
  );
});

await testCase("malformed escapes and file URLs do not create a second read", () => {
  equal(
    JSON.stringify(
      resolveLocalImagePreviewPaths(
        "images/bad%ZZimage.png",
        "/home/lqy/docs/note.md",
      ),
    ),
    JSON.stringify({ path: "/home/lqy/docs/images/bad%ZZimage.png" }),
    "malformed escape",
  );
  equal(
    JSON.stringify(
      resolveLocalImagePreviewPaths("file:///home/lqy/note%20image.png", null),
    ),
    JSON.stringify({ path: "/home/lqy/note image.png" }),
    "file URL",
  );
});

await testCase("preview reading falls back only after the original path fails", async () => {
  const originalDataUrl = api.image.dataUrl;
  const calls: string[] = [];
  try {
    api.image.dataUrl = async (path) => {
      calls.push(path);
      if (path.includes("%20")) throw new Error("missing escaped path");
      return "data:image/png;base64,decoded";
    };
    equal(
      await readLocalImagePreview({
        path: "/home/lqy/note%20image.png",
        decodedPath: "/home/lqy/note image.png",
      }),
      "data:image/png;base64,decoded",
      "fallback result",
    );
    equal(
      JSON.stringify(calls),
      JSON.stringify([
        "/home/lqy/note%20image.png",
        "/home/lqy/note image.png",
      ]),
      "fallback order",
    );

    calls.length = 0;
    api.image.dataUrl = async (path) => {
      calls.push(path);
      return "data:image/png;base64,original";
    };
    equal(
      await readLocalImagePreview({
        path: "/home/lqy/note%20image.png",
        decodedPath: "/home/lqy/note image.png",
      }),
      "data:image/png;base64,original",
      "original result",
    );
    equal(
      JSON.stringify(calls),
      JSON.stringify(["/home/lqy/note%20image.png"]),
      "original success must not retry",
    );
  } finally {
    api.image.dataUrl = originalDataUrl;
  }
});

console.log(`\n通过 ${pass} 条，失败 ${fail} 条`);
if (fail > 0) process.exitCode = 1;
