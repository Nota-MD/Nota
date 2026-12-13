import { invoke } from "@tauri-apps/api/core";

import type {
  DevLanguagePack,
  DevLanguagePackResult,
  ExternalLanguagePackCatalog,
  ExternalLanguagePackInfo,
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

export const languagePacksApi = {
  list: () => invoke<ExternalLanguagePackCatalog>("nota_language_packs_list"),
  importPath: (path: string) =>
    invoke<ExternalLanguagePackInfo>("nota_language_pack_import", { path }),
  entries: (id: string) =>
    invoke<Record<string, string>>("nota_language_pack_entries", { id }),
  openDir: () => invoke<string>("nota_language_packs_open_dir"),
};
