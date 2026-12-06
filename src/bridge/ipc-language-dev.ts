import { invoke } from "@tauri-apps/api/core";

import type {
  DevLanguagePack,
  DevLanguagePackResult,
} from "./types-language-dev";

export const languageDevApi = {
  ensure: (base: string, entries: Record<string, string>) =>
    invoke<DevLanguagePackResult>("nota_language_dev_ensure", { base, entries }),
  load: () => invoke<DevLanguagePack | null>("nota_language_dev_load"),
  set: (key: string, value: string) =>
    invoke<DevLanguagePack>("nota_language_dev_set", { key, value }),
  import: (path: string) =>
    invoke<DevLanguagePack>("nota_language_dev_import", { path }),
  export: (path: string) =>
    invoke<string>("nota_language_dev_export", { path }),
};
