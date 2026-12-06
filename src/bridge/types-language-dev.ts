export interface DevLanguagePack {
  schema: number;
  id: string;
  base: string;
  entries: Record<string, string>;
}

export interface DevLanguagePackResult {
  created: boolean;
  pack: DevLanguagePack;
}
