import { codeBlockSchema } from "@milkdown/kit/preset/commonmark";

interface CodeMarkdownNode {
  lang?: string | null;
  meta?: string | null;
  value?: string;
}

export const codeBlockSchemaWithMeta = codeBlockSchema.extendSchema(
  (previous) => (ctx) => {
    const spec = previous(ctx);
    type ParserRunner = NonNullable<typeof spec.parseMarkdown.runner>;
    type SerializerRunner = NonNullable<typeof spec.toMarkdown.runner>;
    return {
      ...spec,
      attrs: {
        ...spec.attrs,
        meta: { default: "", validate: "string" },
      },
      parseMarkdown: {
        ...spec.parseMarkdown,
        runner: ((state, node, type) => {
          const source = node as CodeMarkdownNode;
          state.openNode(type, {
            language: source.lang ?? "",
            meta: source.meta ?? "",
          });
          if (source.value) state.addText(source.value);
          state.closeNode();
        }) satisfies ParserRunner,
      },
      toMarkdown: {
        ...spec.toMarkdown,
        runner: ((state, node) => {
          const meta = node.attrs.meta as string;
          state.addNode(
            "code",
            undefined,
            node.content.firstChild?.text || "",
            {
              lang: node.attrs.language,
              ...(meta ? { meta } : {}),
            },
          );
        }) satisfies SerializerRunner,
      },
    };
  },
);
