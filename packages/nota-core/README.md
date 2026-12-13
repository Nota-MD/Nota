# @nota-md/core

Nota Core is the host-neutral Markdown editor engine used by Nota.

```ts
import {
  createNotaCore,
  type NotaCoreHost,
} from "@nota-md/core";
import "@nota-md/core/styles.css";

const host: NotaCoreHost = {
  translate: (source) => source,
  spellCheck: async () => [],
  imageDataUrl: async (path) => {
    const response = await fetch(path);
    const blob = await response.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener("load", () => resolve(String(reader.result)));
      reader.addEventListener("error", () => reject(reader.error));
      reader.readAsDataURL(blob);
    });
  },
};

const editor = await createNotaCore({
  root: document.querySelector("#editor")!,
  initialMarkdown: "# Hello",
  host,
});
```

The package contains the editor and its baseline CSS. File access, native
dialogs, application translations, spell-check engines, plugin installation and
Lua execution belong to the embedding host.

The application plugin platform is not part of Core. Hosts may expose their own
plugin manager and call the public editor API.
