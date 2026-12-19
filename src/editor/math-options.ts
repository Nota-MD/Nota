export interface MathRenderOptions {
  readonly macros?: Readonly<Record<string, string>>;
  readonly displayMode?: boolean;
  readonly throwOnError?: boolean;
  readonly fontFamily?: string;
}
