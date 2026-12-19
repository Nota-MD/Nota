import type { Ctx } from "@milkdown/kit/ctx";
import { $view } from "@milkdown/kit/utils";

import { commonStyleCurrent } from "./math-current";
import { inlineMathBoundaryEditing } from "./math-inline-boundary";
import type { MathRenderOptions } from "./math-options";
import {
  mathOptionsCtx,
  mathBlockSchema,
  mathInlineSchema,
} from "./math-schema";
import { createCommonStyleView } from "./math-view";

function readOption(ctx: Ctx): MathRenderOptions {
  try {
    return ctx.get(mathOptionsCtx.key) ?? {};
  } catch {
    return {};
  }
}

export const commonStyleInlineView = $view(mathInlineSchema.node, (ctx) =>
  createCommonStyleView("inline", readOption(ctx)),
);

export const commonStyleBlockView = $view(mathBlockSchema.node, (ctx) =>
  createCommonStyleView("block", readOption(ctx)),
);

export const mathView = [
  commonStyleInlineView,
  commonStyleBlockView,
  commonStyleCurrent,
  inlineMathBoundaryEditing,
];
