import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vite";

const version = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
).version as string;

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@",
        replacement: fileURLToPath(new URL("../../src", import.meta.url)),
      },
      {
        find: /micromark-extension-math\/lib\/html\.js$/,
        replacement: fileURLToPath(
          new URL("../../src/editor/micromark-math-html-placeholder.ts", import.meta.url),
        ),
      },
    ],
  },
  define: {
    __NOTA_CORE_VERSION__: JSON.stringify(version),
  },
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    emptyOutDir: true,
    target: "es2021",
    cssCodeSplit: false,
    lib: {
      entry: fileURLToPath(new URL("../../src/editor/core-entry.ts", import.meta.url)),
      formats: ["es"],
      fileName: () => "nota-core.js",
      cssFileName: "nota-core",
    },
    rollupOptions: {
      external(id) {
        if (id.endsWith(".css")) return false;
        if (id.startsWith("@/")) return false;
        if (id.startsWith(".") || id.startsWith("/") || id.startsWith("\0")) {
          return false;
        }
        return true;
      },
    },
  },
});
