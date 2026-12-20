
























import { useCallback, useEffect, useState } from "react";

import type { previewMode } from "@nota-md/core/editor/review";
import type { PluginReview, PluginReviewDiff, PluginReviewPanel } from "@/bridge/types";

export interface ReviewViewWiring {

  preview: PluginReview | null;




  invokePlugin: (plugin: string, command: string) => Promise<boolean>;

  receivePreview: () => void;
}

export interface ReviewViewOutput {








  activeJumpPreview: PluginReviewDiff | null;

  panelPreview: PluginReviewPanel | null;

  viewMode: previewMode;
  setViewMode: (v: previewMode) => void;

  dismissPreview: () => void;
}

export function useReviewView(wiring: ReviewViewWiring): ReviewViewOutput {
  const { preview, invokePlugin, receivePreview } = wiring;


  const activeJumpPreview = preview?.kind === "diff" ? preview : null;
  const panelPreview = preview?.kind === "panel" ? preview : null;

  const [viewMode, setViewMode] = useState<previewMode>("diff");


  const previewText = activeJumpPreview?.text ?? null;
  useEffect(() => {


    //



    setViewMode("diff");
  }, [previewText]);

  const dismissPreview = useCallback(() => {
    const releaseDiscard = activeJumpPreview?.reject;
    if (releaseDiscard && activeJumpPreview) {
      void invokePlugin(activeJumpPreview.plugin, releaseDiscard.command).then((succeeded) => {
        if (succeeded) void receivePreview();
      });
    }
    else void receivePreview();
  }, [activeJumpPreview, invokePlugin, receivePreview]);

  return {
    activeJumpPreview,
    panelPreview,
    viewMode,
    setViewMode,
    dismissPreview,
  };
}
