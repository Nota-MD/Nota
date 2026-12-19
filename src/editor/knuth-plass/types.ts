export type KpAlignment = "justify" | "ragged";

export interface KpUnit {
  readonly text: string;
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly fontSize: number;
  readonly cjk: boolean;
  readonly whiteSpace: boolean;
  readonly styleKey: string;
}

export interface KpItem {
  readonly kind: "box" | "glue";
  readonly from: number;
  readonly to: number;
  readonly width: number;
  readonly stretch: number;
  readonly shrink: number;
  readonly breakable: boolean;
  readonly whiteSpace: boolean;
  readonly cjk: boolean;
  readonly fontSize: number;
  readonly afterBox?: number;
}

export interface KpLine {
  readonly start: number;
  readonly end: number;
  readonly breakItem: number;
  readonly width: number;
  readonly naturalWidth: number;
  readonly ratio: number;
  readonly final: boolean;
  readonly adjustments: ReadonlyMap<number, number>;
}

export interface KpPlan {
  readonly items: readonly KpItem[];
  readonly lines: readonly KpLine[];
  readonly alignment: KpAlignment;
  readonly contentWidth: number;
  readonly firstIndent: number;
}
