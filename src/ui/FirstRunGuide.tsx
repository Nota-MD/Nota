import DOMPurify from "dompurify";
import { useEffect, useMemo, useRef, useState } from "react";

import { api, type DistributionOnboarding } from "@/bridge/ipc";
import { distribution } from "@/distribution";
import { useLanguage, useT } from "@/i18n";
import { DialogClose } from "@/ui/DialogClose";
import { useModalTrap } from "@/ui/useModalTrap";

export function FirstRunGuide({
  onDone,
  presentation = "embedded",
}: {
  onDone: () => void;
  presentation?: "embedded" | "full";
}) {
  const t = useT();
  const uiLanguage = useLanguage();
  const configuredMode =
    distribution.onboarding.mode as DistributionOnboarding["mode"];
  const [page, setPage] = useState(0);
  const [custom, setCustom] = useState<DistributionOnboarding | null>(null);
  const [customLoading, setCustomLoading] = useState(
    configuredMode !== "default" && configuredMode !== "disabled",
  );
  const [customRetry, setCustomRetry] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);

  useModalTrap(root, { onEscape: onDone });

  useEffect(() => {
    let alive = true;
    setCustomLoading(configuredMode !== "default" && configuredMode !== "disabled");
    void api.distribution
      .onboarding()
      .then((next) => {
        if (alive) {
          setCustom(next);
          setCustomLoading(false);
        }
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setCustom({
          mode: configuredMode,
          source: distribution.onboarding.source.type,
          status: "unavailable",
          locale: uiLanguage,
          title: null,
          html: null,
          error: String(error),
        });
        setCustomLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [configuredMode, customRetry, uiLanguage]);

  useEffect(() => {
    primary.current?.focus();
  }, [page]);

  const mode = custom?.mode ?? configuredMode;
  const hasCustom =
    mode !== "default" &&
    mode !== "disabled";
  const pageCount =
    hasCustom && mode === "replace-welcome"
      ? 1
      : 1 + (hasCustom ? 1 : 0);
  const customPageIndex =
    hasCustom && (mode === "before-default" || mode === "replace-welcome")
      ? 0
      : hasCustom && mode === "after-default"
        ? 1
        : -1;
  const basePageIndex =
    hasCustom && (mode === "before-default" || mode === "replace-welcome")
      ? page - 1
      : page;
  const showCustom = hasCustom && page === customPageIndex;
  const sanitizedGuide = useMemo(
    () =>
      custom?.html
        ? DOMPurify.sanitize(custom.html, {
            FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "link", "meta"],
            FORBID_ATTR: ["srcdoc"],
          })
        : "",
    [custom?.html],
  );
  const finish = () => onDone();
  const next = () => {
    if (page === pageCount - 1) finish();
    else setPage((value) => value + 1);
  };

  return (
      <div
        className="confirm-backdrop"
        data-window-presentation={presentation}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) finish();
        }}
      >
        <div
          ref={root}
          className="confirm-dialog first-run-dialog"
          data-window-presentation={presentation}
          role="dialog"
          aria-modal="true"
          aria-label={t("Getting started with Nota")}
          tabIndex={-1}
          onMouseDown={(event) => event.stopPropagation()}
          data-page={page}
        >
          {presentation !== "full" && <DialogClose onClose={finish} />}
          <div className="first-run-progress" aria-label={t("Step {0} of {1}", page + 1, pageCount)}>
            {Array.from({ length: pageCount }, (_, index) => (
              <span key={index} data-active={index === page || undefined} />
            ))}
          </div>

          {showCustom && (
            <section className="first-run-page first-run-custom-page">
              <p className="first-run-kicker">{custom?.title ?? t("Welcome")}</p>
              {customLoading ? (
                <p className="first-run-lead">{t("Loading…")}</p>
              ) : custom?.status === "unavailable" ? (
                <div className="first-run-remote-error" role="status">
                  <p>
                    {custom.source === "remote"
                      ? t("Unable to display the guide because the network request failed.")
                      : t("The guide could not be displayed.")}
                  </p>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setCustomRetry((value) => value + 1)}
                  >
                    {t("Retry")}
                  </button>
                </div>
              ) : (
                <div
                  className="first-run-notice-text first-run-custom-html"
                  role="document"
                  tabIndex={0}
                  dangerouslySetInnerHTML={{ __html: sanitizedGuide }}
                />
              )}
            </section>
          )}

          {!showCustom && basePageIndex === 0 && (
            <section className="first-run-page">
              <p className="first-run-kicker">{t("A quick look")}</p>
              <h2>{t("Write Markdown. See the document.")}</h2>
              <p className="first-run-lead">
                {t("Nota is a local-first writing app. Your notes stay ordinary Markdown files.")}
              </p>
              <ul className="first-run-points">
                <li>{t("Formatting appears in place while you type.")}</li>
                <li>{t("Themes and extensions are optional and installed separately.")}</li>
                <li>{t("No account and no telemetry. Your writing stays on your device.")}</li>
              </ul>
            </section>
          )}

          <div className="first-run-actions">
            {page < pageCount - 1 ? (
              <button type="button" className="btn first-run-skip" onClick={finish}>
                {t("Skip")}
              </button>
            ) : <span />}
            <div className="first-run-next">
              {page > 0 && (
                <button type="button" className="btn" onClick={() => setPage((value) => value - 1)}>
                  {t("Back")}
                </button>
              )}
              <button ref={primary} type="button" className="btn btn-primary" onClick={next}>
                {page === pageCount - 1 ? t("Start writing") : t("Next")}
              </button>
            </div>
          </div>
        </div>
      </div>
  );
}
