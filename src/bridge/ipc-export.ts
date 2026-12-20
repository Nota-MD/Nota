import { invoke } from "@tauri-apps/api/core";
import type { exportPageLayout } from "@nota-md/core/editor/export";

import type {
  PandocExport,
  PandocImport,
  PandocProbe,
  PrintBackend,
  PrintEnvironment,
  PrintPreview,
} from "./types";

export const printApi = {
  supported: () => invoke<boolean>("nota_print_supported"),
  backend: () => invoke<PrintBackend>("nota_print_backend"),
  printers: () => invoke<PrintEnvironment>("nota_print_printers"),
  prepare: (req: {
    html: string;
    baseDir: string | null;
    paper: string;
    landscape: boolean;
    marginMm: number;
    pageLayout?: exportPageLayout | null;
  }) => invoke<PrintPreview>("nota_print_prepare", req),
  system: (req: {
    html: string;
    baseDir: string | null;
    paper: string;
    landscape: boolean;
    marginMm: number;
    pageLayout?: exportPageLayout | null;
  }) => invoke<void>("nota_print_system", req),
  send: (req: {
    pdf: string;
    printer: string;
    copies: number;
    ranges: string | null;
  }) => invoke<string>("nota_print_send", req),
  savePdf: (pdf: string, target: string) =>
    invoke<string>("nota_print_save_pdf", { pdf, target }),
};

export const pandocApi = {
  probe: () => invoke<PandocProbe>("nota_pandoc_probe"),
  export: (args: {
    format: string;
    markdown: string;
    target: string;
    docPath: string | null;
    html: string | null;
    themeCss: string;
    pandocArgs: string;
    pageLayout?: exportPageLayout | null;
  }) =>
    invoke<PandocExport>("nota_pandoc_export", {
      format: args.format,
      markdown: args.markdown,
      target: args.target,
      docPath: args.docPath,
      html: args.html,
      themeCss: args.themeCss,
      pandocArgs: args.pandocArgs,
      pageLayout: args.pageLayout ?? null,
    }),
  importFile: (format: string, source: string) =>
    invoke<PandocImport>("nota_pandoc_import", { format, source }),
};
