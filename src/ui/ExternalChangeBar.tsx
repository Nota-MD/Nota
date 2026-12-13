





























import { useT } from "@/i18n";
import type { ExternalChange } from "@/ui/useExternalChanges";

interface Props {
  changes: ExternalChange[];
  ignoreChange: (id: number) => void;
  reloadFromDisk: (id: number) => void;
  inspectExternalChange: (id: number) => void;

  inspectedChangeId: number | null;

  closeComparison: () => void;
}

export function ExternalChangeBar({
  changes,
  ignoreChange,
  reloadFromDisk,
  inspectExternalChange,
  inspectedChangeId,
  closeComparison,
}: Props) {

  const t = useT();


  if (changes.length === 0) return null;

  return (
    <div className="external-change-bar" role="status">
      {changes.map((change) => (
        <div className="external-change-row" key={change.id}>
          {
                                                   }
          <span className="external-change-text" title={change.path}>
            {t("“{0}” was changed on disk by another program.", change.title)}
          </span>
          <span className="external-change-spacer" />
          <button
            type="button"
            className="btn external-change-btn"
            onClick={() =>
              inspectedChangeId === change.id
                ? closeComparison()
                : inspectExternalChange(change.id)
            }
            title={t("Show what differs between the file on disk and what is in the editor")}
          >
            {inspectedChangeId === change.id
              ? t("Hide comparison")
              : t("View changes")}
          </button>
          <button
            type="button"
            className="btn external-change-btn"
            onClick={() => void reloadFromDisk(change.id)}
            title={t("Replace the editor contents with the file on disk (unsaved changes are lost — you are asked first)")}
          >
            {t("Reload from disk")}
          </button>
          <button
            type="button"
            className="btn external-change-btn"
            onClick={() => ignoreChange(change.id)}
            title={t("Leave it alone: keep editing, and overwrite the file on disk when you save")}
          >
            {t("Ignore")}
          </button>
        </div>
      ))}
    </div>
  );
}
