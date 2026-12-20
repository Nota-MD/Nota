






















import type { CaretBlinkStyle, LineEnding, SourceOverflow } from "@/bridge/ipc";
import { useT } from "@/i18n";
import {
  NumberInput,
  Radio,
  Range,
  SettingRow,
  SettingsGroup,
  Toggle,
} from "../primitives";
import { paneWriter, type PaneProps } from "./props";
import { SpellLangPicker } from "./SpellLangPicker";

export function EditorPane({ settings, onChange }: PaneProps) {


  const t = useT();
  const write = paneWriter(settings, onChange, "editor");
  const e = settings.editor;
  const smoothCaretEnabled = e.smooth_caret ?? settings.appearance.smooth_caret ?? true;





  const LINE_ENDINGS: Array<{ value: LineEnding; label: string }> = [
    { value: "lf", label: t("LF (\\n)") },
    { value: "crlf", label: t("CRLF (\\r\\n)") },
  ];

  const SOURCE_OVERFLOW: Array<{ value: SourceOverflow; label: string }> = [
    { value: "wrap", label: t("Wrap long lines downward") },
    { value: "horizontal", label: t("Allow horizontal scrolling") },
  ];

  const CARET_BLINK: Array<{ value: CaretBlinkStyle; label: string }> = [
    { value: "step", label: t("Step (Windows/Linux)") },
    { value: "fade", label: t("Fade (macOS)") },
    { value: "steady", label: t("Steady (no blinking)") },
  ];

  return (
    <>
      <SettingsGroup title={t("Text width")}>
        <SettingRow label={t("Limit text width")}>
          <Toggle
            checked={settings.limit_text_width}
            onChange={(limit_text_width) => onChange({ limit_text_width })}
          />
        </SettingRow>
        {
                                 }
        {settings.limit_text_width && (
          <SettingRow>
            <Range
              value={settings.content_width}
              min={480}
              max={1200}
              step={20}
              suffix="px"
              onChange={(content_width) => onChange({ content_width })}
            />
          </SettingRow>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("Page margins")}>
        <SettingRow label={t("Limit page margins")}>
          <Toggle
            checked={settings.limit_page_margin}
            onChange={(limit_page_margin) => onChange({ limit_page_margin })}
          />
        </SettingRow>
        {settings.limit_page_margin && (
          <>
            <SettingRow label={t("Top margin")}>
              <NumberInput
                value={settings.page_margin_top}
                min={0}
                max={400}
                suffix="px"
                onChange={(page_margin_top) => onChange({ page_margin_top })}
              />
            </SettingRow>
            <SettingRow label={t("Bottom margin")}>
              <NumberInput
                value={settings.page_margin_bottom}
                min={0}
                max={400}
                suffix="px"
                onChange={(page_margin_bottom) =>
                  onChange({ page_margin_bottom })
                }
              />
            </SettingRow>
            <SettingRow label={t("Left margin")}>
              <NumberInput
                value={settings.page_margin_left}
                min={0}
                max={400}
                suffix="px"
                onChange={(page_margin_left) => onChange({ page_margin_left })}
              />
            </SettingRow>
            <SettingRow label={t("Right margin")}>
              <NumberInput
                value={settings.page_margin_right}
                min={0}
                max={400}
                suffix="px"
                onChange={(page_margin_right) =>
                  onChange({ page_margin_right })
                }
              />
            </SettingRow>
          </>
        )}
      </SettingsGroup>

      <SettingsGroup title={t("Default indent")}>
        <SettingRow>
          <NumberInput
            value={e.default_indent}
            min={1}
            max={8}
            onChange={(default_indent) => write({ default_indent })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("First-line indent")}>
        <SettingRow>
          <Toggle
            checked={e.paragraph_indent}
            onChange={(paragraph_indent) => write({ paragraph_indent })}
          />
        </SettingRow>
        <SettingRow label={t("Indent width")}>
          <NumberInput
            value={e.paragraph_indent_chars}
            min={1}
            max={8}
            disabled={!e.paragraph_indent}
            onChange={(paragraph_indent_chars) => write({ paragraph_indent_chars })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Line breaking")}>
        <SettingRow
          label={t("Knuth-Plass line breaking")}
          description={t(
            "Optimizes line breaks across each WYSIWYG paragraph while preserving the document text and undo history. Turn this off to use the browser's normal greedy wrapping.",
          )}
        >
          <Toggle
            checked={e.knuth_plass}
            onChange={(knuth_plass) => write({ knuth_plass })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Auto pair")}>
        <SettingRow label={t("Pair brackets, quotes and Markdown markers while typing")}>
          <Toggle checked={e.auto_pair} onChange={(auto_pair) => write({ auto_pair })} />
        </SettingRow>
        <SettingRow
          label={t("Complete HTML tags while typing")}
          description={t(
            "Typing > after an opening tag adds its closing tag. Void elements stay self-contained, and block containers receive an indented empty body.",
          )}
        >
          <Toggle
            checked={e.html_tag_autocomplete}
            onChange={(html_tag_autocomplete) => write({ html_tag_autocomplete })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Focus mode")}>
        <SettingRow
          label={t("Focus range")}
          description={t(
            "Paragraph keeps the whole current block bright. Sentence dims the rest of the paragraph and follows punctuation boundaries.",
          )}
        >
          <Radio
            value={e.focus_scope}
            options={[
              { value: "paragraph", label: t("Paragraph") },
              { value: "sentence", label: t("Sentence") },
            ]}
            onChange={(focus_scope) => write({ focus_scope })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Editor motion")}>
        <SettingRow
          label={t("Smooth caret movement")}
          help={t(
            "Animate carets in the document and CodeMirror editors between text positions for about 190 milliseconds. Turn this off for immediate movement.",
          )}
        >
          <Toggle
            checked={smoothCaretEnabled}
            onChange={(smooth_caret) =>
              onChange({
                editor: { ...e, smooth_caret },
                appearance: { ...settings.appearance, smooth_caret },
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("Caret blinking")}
          layout="stacked"
          description={t(
            "Step switches the caret between visible and hidden. Fade uses the smooth macOS-style breathing transition. Steady keeps the caret always visible.",
          )}
        >
          <Radio
            value={e.caret_blink_style ?? "step"}
            options={CARET_BLINK}
            onChange={(caret_blink_style) => write({ caret_blink_style })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Keyboard experience optimization")}>
        <SettingRow
          label={t("Reveal link and image source at the caret")}
          description={t(
            "Show Markdown around links and images when the caret reaches them. Clicking a link also stays in the editor instead of opening the link dialog.",
          )}
        >
          <Toggle
            checked={e.keyboard_experience}
            onChange={(keyboard_experience) => write({ keyboard_experience })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Emoji autocomplete")}>
        <SettingRow>
          <Toggle
            checked={e.emoji_autocomplete}
            onChange={(emoji_autocomplete) => write({ emoji_autocomplete })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Line endings")}>
        <SettingRow>
          <Radio
            value={e.line_ending}
            options={LINE_ENDINGS}
            onChange={(line_ending) => write({ line_ending })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Source mode")}>
        <SettingRow
          description={t(
            "Wrap long source lines at the editor width, or keep each line on one row and scroll sideways.",
          )}
        >
          <Radio
            value={e.source_overflow ?? "wrap"}
            options={SOURCE_OVERFLOW}
            onChange={(source_overflow) => write({ source_overflow })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Spell check")}>
        <SettingRow>
          <Toggle checked={e.spellcheck} onChange={(spellcheck) => write({ spellcheck })} />
        </SettingRow>
        {
                                                   }
        {e.spellcheck && (



          <SettingRow
            label={t("Languages")}
            layout="stacked"
            description={t(
              "More than one can be checked at once — words are checked against all of them. Nota ships no dictionaries; if a language has none on this machine, it will say so.",
            )}
          >
            <SpellLangPicker
              value={e.spellcheck_langs}
              onChange={(spellcheck_langs) => write({ spellcheck_langs })}
            />
          </SettingRow>
        )}
      </SettingsGroup>

    </>
  );
}
