import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import { defineConfig } from "vite";

const version = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version as string;
const revision = process.env.NOTA_WEB_DEMO_REVISION ?? version;

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  resolve: {
    alias: [
      {
        find: "@",
        replacement: fileURLToPath(new URL("../src", import.meta.url)),
      },
      {
        find: /micromark-extension-math\/lib\/html\.js$/,
        replacement: fileURLToPath(
          new URL("../src/editor/micromark-math-html-placeholder.ts", import.meta.url),
        ),
      },
    ],
  },
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    emptyOutDir: true,
    target: "es2021",
    modulePreload: false,
    rollupOptions: {
      output: {
        entryFileNames: `nota-demo-${revision}.js`,
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: (asset) =>
          asset.names?.some((name) => name.endsWith(".css"))
            ? `nota-demo-${revision}.css`
            : "assets/[name]-[hash][extname]",
      },
    },
  },
});
