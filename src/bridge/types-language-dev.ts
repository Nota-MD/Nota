export interface DevLanguagePack {
  schema: number;
  id: string;
  label?: string;
  base: string;
  entries: Record<string, string>;
}

export interface DevLanguagePackResult {
  created: boolean;
  pack: DevLanguagePack;
}

export interface ExternalLanguagePackInfo {
  id: string;
  label: string;
  base: string;
  external: boolean;
}

export interface ExternalLanguagePackCatalog {
  packs: ExternalLanguagePackInfo[];
  problems: string[];
}
