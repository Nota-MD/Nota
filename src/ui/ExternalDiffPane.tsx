




























import { useT } from "@/i18n";
import { PanelBody } from "@/ui/PanelBody";
import type { PanelNode } from "@/ui/panel-nodes";
import type { ExternalDiffComparison } from "@/ui/useExternalChanges";

interface Props {
  comparison: ExternalDiffComparison;

  onClose: () => void;
}


const diffOnlyNodes = (
  lines: ExternalDiffComparison["lines"],
): PanelNode[] => [{ kind: "diff", items: lines }];

export function ExternalDiffPane({ comparison, onClose }: Props) {

  const t = useT();

  return (
    <div className="review-pane external-diff-pane">
      <div className="review-bar">
        <span className="review-title" title={comparison.title}>
          {t("Changes on disk")} / {comparison.title}
        </span>
        <span className="review-spacer" />
        <button
          type="button"
          className="btn review-back"
          onClick={onClose}
          title={t("Hide the comparison and go back to the document (the file on disk is left alone)")}
        >
          {t("Back to the document")}
        </button>
      </div>

      <div className="review-body">
        {comparison.lines.length === 0 ? (



          <p className="panel-empty">
            {t("The file on disk and the editor match.")}
          </p>
        ) : (
          <PanelBody




            //



            plugin=""
            nodes={diffOnlyNodes(comparison.lines)}
            onCall={async () => {}}
            askPrompt={async () => null}
            busy={null}
          />
        )}
      </div>
    </div>
  );
}
