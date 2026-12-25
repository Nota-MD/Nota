import { strict as assert } from "node:assert";

const driver = process.env.WEBKIT_DRIVER_URL ?? "http://127.0.0.1:4445";
const page =
  process.env.WEBKIT_E2E_URL ??
  "http://127.0.0.1:5274/e2e/index.html?webkitProbe=1";

const key = {
  backspace: "\ue003",
  escape: "\ue00c",
  left: "\ue012",
  down: "\ue015",
  up: "\ue013",
  right: "\ue014",
  delete: "\ue017",
  enter: "\ue006",
};

async function request(path, init = {}) {
  const response = await fetch(`${driver}${path}`, {
    ...init,
    signal: AbortSignal.timeout(600_000),
    headers: {
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  const body = await response.json();
  if (!response.ok || body.value?.error) {
    throw new Error(`${path}: ${body.value?.message ?? JSON.stringify(body)}`);
  }
  return body.value;
}

function post(path, value) {
  return request(path, {
    method: "POST",
    body: JSON.stringify(value),
  });
}

async function main() {
  const session = await post("/session", {
    capabilities: { alwaysMatch: { browserName: "MiniBrowser" } },
  });
  const sessionPath = `/session/${session.sessionId}`;

  try {
    await post(`${sessionPath}/url`, { url: page });
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const probeReady = await post(`${sessionPath}/execute/sync`, {
        script: "return !!window.__notaWebkitProbe;",
        args: [],
      });
      if (probeReady) {
        ready = true;
        break;
      }
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
    assert.ok(ready, "WebKit probe did not become ready");

    await post(`${sessionPath}/execute/async`, {
      script:
        "const done=arguments[arguments.length-1];" +
        "window.__notaWebkitProbe.mount(arguments[0]).then(done,e=>done(String(e)));",
      args: [""],
    });

    const element = async (selector) => {
      const found = await post(`${sessionPath}/element`, {
        using: "css selector",
        value: selector,
      });
      return found["element-6066-11e4-a52e-4f735466cecf"];
    };
    const press = (keys) => {
      const actions = [];
      for (const character of keys) {
        actions.push(
          { type: "keyDown", value: character },
          { type: "keyUp", value: character },
          { type: "pause", duration: 40 },
        );
      }
      return post(`${sessionPath}/actions`, {
        actions: [{ type: "key", id: "keyboard", actions }],
      });
    };
    const execute = async (script) => {
      const result = await post(`${sessionPath}/execute/sync`, {
        script,
        args: [],
      });
      return result;
    };
    const mount = async (markdown = "", options = {}) => {
      await post(`${sessionPath}/execute/async`, {
        script:
          "const done=arguments[arguments.length-1];" +
          "window.__notaWebkitProbe.mount(arguments[0],arguments[1]).then(done,e=>done(String(e)));",
        args: [markdown, options],
      });
      return element(".ProseMirror");
    };
    const state = () =>
      execute(
        "return {md:window.__notaWebkitProbe.markdown()," +
          "html:window.__notaWebkitProbe.html()," +
          "sel:window.__notaWebkitProbe.selectionRange()," +
          "dom:window.__notaWebkitProbe.domSelection()};",
      );

    await post(`${sessionPath}/execute/async`, {
      script:
        "const done=arguments[arguments.length-1];" +
        "window.__notaWebkitProbe.prepareLiteralParagraphForPointerPromotion()" +
        ".then(done,e=>done(String(e)));",
      args: [],
    });
    const targetParagraph = await element(".ProseMirror p:last-child");
    await post(`${sessionPath}/element/${targetParagraph}/click`, {});
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    assert.equal(
      await execute(
        "return document.querySelector('.ProseMirror strong')?.textContent || '';",
      ),
      "1",
      "a pointer selection outside the literal paragraph did not promote it",
    );

    await execute("document.documentElement.dataset.codeLineNumbers='on';");

    await mount(
      [
        "Math, code, and diagrams.",
        "",
        "$$",
        "\\int_0^1 x^2 dx = \\frac{1}{3}",
        "$$",
        "",
        "```python",
        "total = 1 + 2",
        "total += 3",
        "```",
        "",
        "```mermaid",
        "flowchart LR",
        "  A[Write] --> B[Render]",
        "```",
      ].join("\n"),
    );
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const ready = await execute(
        "return document.querySelector('.nota-diagram-preview svg')!==null" +
          " && document.querySelector('.nota-code-cm .cm-content')!==null;",
      );
      if (ready) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    await execute("window.__notaWebkitProbe.selectAll();");
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    const selection = await execute(`
      const selection=window.getSelection();
      const preview=document.querySelector('.nota-diagram-preview');
      const svg=preview?.querySelector('svg');
      const codePre=document.querySelector('.nota-code-wrap > pre');
      const codeLine=document.querySelector('.nota-code-cm .cm-line');
      const codeNumber=document.querySelector('.nota-code-cm .cm-gutterElement');
      const node=svg?.querySelector('.node');
      const nodeLabel=node?.querySelector('text');
      const mathRender=document.querySelector('.nota-math-render');
      const mathTarget=mathRender?.querySelector('mjx-container, .nota-math-result')||mathRender;
      const mathBlock=document.querySelector('.nota-math-block');
      const probe=document.createElement('span');
      probe.style.backgroundColor='var(--nota-selection-bg, var(--select-text-bg-color, Highlight))';
      probe.style.color='var(--nota-selection-ink, var(--select-text-font-color, highlighttext))';
      document.body.append(probe);
      const expectedBackground=getComputedStyle(probe).backgroundColor;
      const expectedInk=getComputedStyle(probe).color;
      probe.remove();
      const codeProbe=document.createElement('span');
      codeProbe.style.backgroundColor='color-mix(in srgb, var(--fg) 16%, transparent)';
      document.body.append(codeProbe);
      const expectedCodeBackground=getComputedStyle(codeProbe).backgroundColor;
      codeProbe.remove();
      const selectedStyle=(node,pseudo,property)=>node?getComputedStyle(node,pseudo)[property]:null;
      return {
        expectedBackground,
        expectedInk,
        expectedCodeBackground,
        codePre:selectedStyle(codePre,'::selection','backgroundColor'),
        codeLine:selectedStyle(codeLine,'::selection','backgroundColor'),
        codeNumber:selectedStyle(codeNumber,'::selection','backgroundColor'),
        nodeLabel:selectedStyle(nodeLabel,'::selection','backgroundColor'),
        nodeLabelInk:selectedStyle(nodeLabel,'::selection','color'),
        nodeWidth:node?.getBoundingClientRect().width??0,
        nodeLabelWidth:nodeLabel?.getBoundingClientRect().width??0,
        mathMarked:mathRender?.classList.contains('nota-in-text-selection')??false,
        mathWidth:mathTarget?.getBoundingClientRect().width??0,
        mathBlockWidth:mathBlock?.getBoundingClientRect().width??0,
        selectedText:selection?selection.toString().slice(0,200):null,
      };
    `);
    assert.equal(selection.codePre, "rgba(0, 0, 0, 0)", JSON.stringify(selection));
    assert.equal(selection.codeLine, selection.expectedCodeBackground, JSON.stringify(selection));
    assert.equal(
      selection.codeNumber,
      "rgba(0, 0, 0, 0)",
      JSON.stringify(selection),
    );
    assert.equal(selection.nodeLabel, selection.expectedBackground, JSON.stringify(selection));
    assert.equal(selection.nodeLabelInk, selection.expectedInk, JSON.stringify(selection));
    assert.ok(
      selection.nodeLabelWidth > 0 &&
        selection.nodeLabelWidth < selection.nodeWidth * 0.9,
      `Mermaid label is not shrink-wrapped: ${JSON.stringify(selection)}`,
    );
    assert.ok(selection.mathMarked, JSON.stringify(selection));
    assert.ok(
      selection.mathWidth > 0 &&
        selection.mathWidth < selection.mathBlockWidth * 0.8,
      `LaTeX selection covers the whole block: ${JSON.stringify(selection)}`,
    );
    assert.ok(
      selection.selectedText?.includes("total += 3") &&
        selection.selectedText.includes("Write") &&
        selection.selectedText.includes("Render"),
      `whole-document selection lost content: ${JSON.stringify(selection)}`,
    );

    await mount(
      [
        "Before the blocks.",
        "",
        "```python",
        "total = 1 + 2",
        "total += 3",
        "```",
        "",
        "After the blocks.",
      ].join("\n"),
    );
    for (let attempt = 0; attempt < 120; attempt += 1) {
      const ready = await execute(
        "return document.querySelector('.nota-code-cm .cm-content')!==null;",
      );
      if (ready) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    const dragCoordinates = await execute(`
      const paragraphs=[...document.querySelectorAll('.ProseMirror > p')];
      const before=paragraphs.find((node)=>node.textContent.includes('Before the blocks.'));
      const after=paragraphs.find((node)=>node.textContent.includes('After the blocks.'));
      const code=document.querySelector('.nota-code-cm .cm-content');
      const start=after.getBoundingClientRect();
      const end=before.getBoundingClientRect();
      return {
        codeEditable:code?.getAttribute('contenteditable'),
        startX:start.right-3,
        startY:start.top+start.height/2,
        endX:end.left+3,
        endY:end.top+end.height/2,
      };
    `);
    assert.equal(
      dragCoordinates.codeEditable,
      "false",
      "an unfocused embedded CodeMirror remained a nested editing host",
    );
    const dragActions = [
      {
        type: "pointerMove",
        duration: 0,
        x: dragCoordinates.startX,
        y: dragCoordinates.startY,
        origin: "viewport",
      },
      { type: "pointerDown", button: 0 },
      ...Array.from({ length: 12 }, (_, index) => {
        const progress = (index + 1) / 12;
        return {
          type: "pointerMove",
          duration: 20,
          x:
            dragCoordinates.startX +
            (dragCoordinates.endX - dragCoordinates.startX) * progress,
          y:
            dragCoordinates.startY +
            (dragCoordinates.endY - dragCoordinates.startY) * progress,
          origin: "viewport",
        };
      }),
      { type: "pointerUp", button: 0 },
    ];
    await post(`${sessionPath}/actions`, {
      actions: [
        {
          type: "pointer",
          id: "simple-mouse",
          parameters: { pointerType: "mouse" },
          actions: [
            {
              type: "pointerMove",
              duration: 0,
              x: dragCoordinates.startX,
              y: dragCoordinates.startY,
              origin: "viewport",
            },
            { type: "pointerDown", button: 0 },
            {
              type: "pointerMove",
              duration: 80,
              x: dragCoordinates.endX,
              y: dragCoordinates.startY,
              origin: "viewport",
            },
            { type: "pointerUp", button: 0 },
          ],
        },
      ],
    });
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    const simpleSelection = await execute(
      "return window.getSelection()?.toString() || '';",
    );
    assert.equal(
      simpleSelection.trim(),
      "After the blocks.",
      "WebDriver could not establish a baseline text selection",
    );
    await post(`${sessionPath}/actions`, {
      actions: [
        {
          type: "pointer",
          id: "mouse",
          parameters: { pointerType: "mouse" },
          actions: dragActions,
        },
      ],
    });
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
    const reverseSelection = await execute(
      "return window.getSelection()?.toString() || '';",
    );
    assert.ok(
      reverseSelection.includes("After the blocks.") &&
        reverseSelection.includes("total = 1 + 2") &&
        reverseSelection.includes("Before the blocks."),
      `WebKit reverse pointer selection stopped at the code block: ` +
        JSON.stringify({
          dragCoordinates,
          simpleSelection,
          reverseSelection,
        }),
    );
    const decoratedText = await execute(`
      const target=document.querySelector('.ProseMirror .nota-text-selection');
      const targetStyle=target?getComputedStyle(target):null;
      const block=target?.closest('p');
      return {
        spans:document.querySelectorAll('.ProseMirror .nota-text-selection').length,
        codeEditable:document.querySelector('.nota-code-cm .cm-content')?.getAttribute('contenteditable'),
        lineHeight:block?parseFloat(getComputedStyle(block).lineHeight):0,
        paddingTop:targetStyle?parseFloat(targetStyle.paddingTop):0,
        backgroundSize:targetStyle?targetStyle.backgroundSize:'',
      };
    `);
    assert.ok(
      decoratedText.spans > 0,
      `the custom text-selection decoration did not render: ${JSON.stringify(decoratedText)}`,
    );
    assert.ok(
      decoratedText.paddingTop === 0 &&
        decoratedText.backgroundSize.endsWith(`${decoratedText.lineHeight}px`),
      `the custom text selection band must match line height without vertical padding: ` +
        JSON.stringify(decoratedText),
    );
    assert.equal(
      decoratedText.codeEditable,
      "false",
      "crossing the code block incorrectly turned on its editing host",
    );
    const codeLine = await element(".nota-code-cm .cm-line");
    await post(`${sessionPath}/element/${codeLine}/click`, {});
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
    const codeFocus = await execute(`
      const content=document.querySelector('.nota-code-cm .cm-content');
      return {
        editable:content?.getAttribute('contenteditable'),
        focused:content===document.activeElement||content?.contains(document.activeElement)||false,
      };
    `);
    assert.equal(
      codeFocus.editable,
      "true",
      "clicking the code block did not restore its editable host",
    );
    assert.ok(
      codeFocus.focused,
      `clicking the code block did not focus CodeMirror: ${JSON.stringify(codeFocus)}`,
    );

    await execute(
      "window.__notaWebkitProbe.mountSource(" +
        JSON.stringify(`## ${"很长的一行源码".repeat(180)}`) +
        ");",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    let sourceState = await execute(
      "return window.__notaWebkitProbe.sourceState();",
    );
    assert.equal(sourceState.lineWrapping, true, JSON.stringify(sourceState));
    assert.ok(
      sourceState.lineBoxHeight > sourceState.lineHeight * 2,
      JSON.stringify(sourceState),
    );
    assert.ok(
      sourceState.scrollWidth <= sourceState.clientWidth + 1,
      JSON.stringify(sourceState),
    );
    assert.ok(
      sourceState.contentWidth > sourceState.clientWidth * 0.8,
      JSON.stringify(sourceState),
    );
    assert.ok(
      Math.abs(sourceState.lineTop - sourceState.lineNumberTop) <= 2,
      `line number is vertically misaligned with the first source line: ${JSON.stringify(sourceState)}`,
    );
    assert.ok(
      sourceState.lineNumberLeft > sourceState.scrollerLeft + 20,
      `line number stays at the window edge instead of the content margin: ${JSON.stringify(sourceState)}`,
    );
    assert.ok(
      sourceState.lineNumberRight <= sourceState.contentLeft + 1,
      `line number is not placed before the source text: ${JSON.stringify(sourceState)}`,
    );
    await execute(
      "window.__notaWebkitProbe.setSourceOverflow('horizontal');",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    sourceState = await execute(
      "return window.__notaWebkitProbe.sourceState();",
    );
    assert.equal(sourceState.lineWrapping, false, JSON.stringify(sourceState));
    assert.ok(
      sourceState.scrollWidth > sourceState.clientWidth + 1,
      JSON.stringify(sourceState),
    );

    await execute("window.__notaWebkitProbe.mountSource('abc');");
    await press([
      key.right,
      key.right,
      key.right,
      key.backspace,
      key.backspace,
      key.backspace,
    ]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 120));
    const emptySource = await execute(
      "return {markdown:window.__notaWebkitProbe.sourceMarkdown()," +
        "lines:document.querySelectorAll('.cm-line').length," +
        "numbers:[...document.querySelectorAll('.cm-lineNumbers .cm-gutterElement')]" +
        ".filter(e=>e.getBoundingClientRect().height>0)" +
        ".map(e=>e.textContent.trim()).filter(Boolean)};",
    );
    assert.equal(emptySource.markdown, "", JSON.stringify(emptySource));
    assert.equal(emptySource.lines, 1, JSON.stringify(emptySource));
    assert.deepEqual(emptySource.numbers, ["1"], JSON.stringify(emptySource));

    await execute("window.__notaWebkitProbe.mountSource('中文');");
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    assert.equal(
      await execute("return window.__notaWebkitProbe.sourceMarkdown();"),
      "a中文",
      "typing English at the start of a source line was swallowed",
    );
    await execute("window.__notaWebkitProbe.destroySource();");

    const markdownSource = [
      "* 行首星号优先列表，不是强调",
      "*foo*bar",
      "foo_bar_baz",
      "a_*b*_c",
      "***triple***",
      "**a *b* c**",
      "\\*not italic\\*",
    ].join("\n");
    const markdownHtml = `<meta charset="utf-8"><div>${markdownSource}</div>`;
    await mount("");
    const pastedMarkdown = await post(`${sessionPath}/execute/async`, {
      script:
        "const done=arguments[arguments.length-1];" +
        "window.__notaWebkitProbe.pasteClipboard(arguments[0],arguments[1])" +
        ".then(done,e=>done(String(e)));",
      args: [markdownSource, markdownHtml],
    });
    assert.ok(
      typeof pastedMarkdown === "string" &&
        pastedMarkdown.includes("\\*not italic\\*") &&
        pastedMarkdown.includes("a_*b*_c"),
      `WebKit lost pasted Markdown escapes or stars: ${JSON.stringify(pastedMarkdown)}`,
    );
    let pastedState = await state();
    assert.equal(
      (pastedState.html.match(/data-type="hardbreak"/g) ?? []).length,
      6,
      `WebKit lost pasted Markdown soft breaks: ${JSON.stringify(pastedState.html)}`,
    );
    assert.equal(
      /<em[^>]*>[^<]*not italic/.test(pastedState.html),
      false,
      `WebKit turned escaped stars into emphasis: ${JSON.stringify(pastedState.html)}`,
    );
    let webkitMarkdown = pastedMarkdown;
    for (let cycle = 0; cycle < 3; cycle += 1) {
      await execute(
        "window.__notaWebkitProbe.mountSource(" +
          JSON.stringify(webkitMarkdown) +
          ");",
      );
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
      const fromSource = await execute(
        "return window.__notaWebkitProbe.sourceMarkdown();",
      );
      await execute("window.__notaWebkitProbe.destroySource();");
      await mount(fromSource);
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
      pastedState = await state();
      assert.equal(
        /<em[^>]*>[^<]*not italic/.test(pastedState.html),
        false,
        `WebKit cycle ${cycle + 1} turned escaped stars into emphasis: ${JSON.stringify(pastedState)}`,
      );
      assert.equal(
        (pastedState.html.match(/data-type="hardbreak"/g) ?? []).length,
        6,
        `WebKit cycle ${cycle + 1} lost soft line breaks: ${JSON.stringify(pastedState)}`,
      );
      assert.equal(
        pastedState.md,
        webkitMarkdown,
        `WebKit cycle ${cycle + 1} changed Markdown source`,
      );
      webkitMarkdown = pastedState.md;
    }

    await mount("");
    const plainPaste = await post(`${sessionPath}/execute/async`, {
      script:
        "const done=arguments[arguments.length-1];" +
        "window.__notaWebkitProbe.pasteClipboard(arguments[0])" +
        ".then(done,e=>done(String(e)));",
      args: ["hello\nworld"],
    });
    assert.equal(
      plainPaste,
      "hello\nworld",
      `WebKit plain paste turned a soft newline into a hard break: ${JSON.stringify(plainPaste)}`,
    );
    assert.equal(
      await execute(
        "return document.querySelectorAll('.ProseMirror br[data-type=\"hardbreak\"]').length;",
      ),
      1,
      "WebKit plain paste did not render the soft line break",
    );

    for (const initial of ["before", ""]) {
      await mount(initial);
      await execute("window.__notaWebkitProbe.restoreSelection(1,1);");
      await post(`${sessionPath}/execute/async`, {
        script:
          "const done=arguments[arguments.length-1];" +
          "window.__notaWebkitProbe.pasteClipboard(arguments[0],arguments[1])" +
          ".then(done,e=>done(String(e)));",
        args: [markdownSource, markdownHtml],
      });
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
      const pastedForUndo = await state();
      assert.ok(
        pastedForUndo.md.includes("foo_bar_baz"),
        `WebKit undo fixture paste did not insert markdown: ${JSON.stringify(pastedForUndo.md)}`,
      );
      const undoPrevented = await execute(
        "return window.__notaWebkitProbe.undoShortcut();",
      );
      await new Promise((resolveWait) => setTimeout(resolveWait, 150));
      const undonePaste = await state();
      assert.equal(
        undonePaste.md,
        initial,
        `WebKit paste was not undoable in one step (prevented=${undoPrevented}): ${JSON.stringify(undonePaste.md)}`,
      );
    }

    const openInlineMath = async (source) => {
      const opened = await post(`${sessionPath}/execute/async`, {
        script:
          "const done=arguments[arguments.length-1];" +
          "window.__notaWebkitProbe.openInlineMathSource(arguments[0])" +
          ".then(done,e=>done(String(e)));",
        args: [source],
      });
      assert.equal(opened, true, `WebKit did not focus the inline math source: ${JSON.stringify(opened)}`);
    };
    for (const scenario of [
      { source: "above\n$\\LaTeX$\nbelow", upLine: 0, downLine: 2 },
      { source: "above\n\n$\\LaTeX$\n\nbelow", upLine: 0, downLine: 4 },
    ]) {
      for (const [moveKey, line] of [
        [key.up, scenario.upLine],
        [key.down, scenario.downLine],
      ]) {
        await openInlineMath(scenario.source);
        await press([moveKey]);
        await new Promise((resolveWait) => setTimeout(resolveWait, 120));
        const focus = await execute(
          "return {source:document.activeElement?.classList.contains('nota-math-source')||false," +
            "prose:document.activeElement===document.querySelector('.ProseMirror')," +
            "editing:document.querySelector('.nota-math-inline.nota-math-editing')!==null," +
            "selection:window.__notaWebkitProbe.selectionRange()};",
        );
        assert.equal(focus.source, false, `WebKit kept focus in the inline math source: ${JSON.stringify(focus)}`);
        assert.equal(focus.prose, true, `WebKit did not move focus to the document: ${JSON.stringify(focus)}`);
        assert.equal(focus.editing, false, `WebKit left the inline math editor open: ${JSON.stringify(focus)}`);
        assert.ok(
          focus.selection && Number.isInteger(focus.selection.anchor),
          `WebKit lost the destination selection: ${JSON.stringify(focus)}`,
        );
        await press(["z"]);
        await new Promise((resolveWait) => setTimeout(resolveWait, 100));
        const moved = await state();
        const lines = moved.md.split("\n");
        assert.ok(
          lines[line]?.includes("z"),
          `WebKit did not move to line ${line}: ${JSON.stringify({ focus, md: moved.md })}`,
        );
        assert.equal(
          moved.md.replace("z", ""),
          scenario.source,
          `WebKit changed the document while moving: ${JSON.stringify(moved.md)}`,
        );
      }
    }

    const asyncProbe = (method, args = []) =>
      post(`${sessionPath}/execute/async`, {
        script:
          "const done=arguments[arguments.length-1];" +
          "window.__notaWebkitProbe[arguments[0]]" +
          ".apply(null,Array.prototype.slice.call(arguments,1,arguments.length-1))" +
          ".then(done,e=>done(String(e)));",
        args: [method, ...args],
      });
    const openInline = await asyncProbe("openInlineMathSource", [
      "above\n$1$\nbelow",
      { autoPair: true, keyboardExperience: true },
    ]);
    assert.equal(openInline, true, `WebKit did not focus inline math: ${JSON.stringify(openInline)}`);
    const fSuggestions = await asyncProbe("setInlineMathSource", ["\\f", 2]);
    assert.equal(fSuggestions.hidden, false, `WebKit did not open \\f suggestions: ${JSON.stringify(fSuggestions)}`);
    assert.ok(fSuggestions.names.length >= 2, `WebKit showed too few \\f suggestions: ${JSON.stringify(fSuggestions)}`);
    const beforeSuggestionMove = fSuggestions.markdown;
    await press([key.down]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const selectedAfterDown = await execute(
      "const input=document.querySelector('.nota-math-inline .nota-math-source');" +
        "return {focus:document.activeElement===input," +
        "selected:document.querySelector('.nota-math-suggest-on .nota-math-suggest-name')?.textContent||''," +
        "activeId:input?.getAttribute('aria-activedescendant')||null," +
        "md:window.__notaWebkitProbe.markdown()};",
    );
    assert.equal(selectedAfterDown.focus, true, `WebKit moved focus out while selecting a suggestion: ${JSON.stringify(selectedAfterDown)}`);
    assert.notEqual(selectedAfterDown.selected, fSuggestions.selected, "WebKit ArrowDown did not select the next suggestion");
    assert.notEqual(selectedAfterDown.activeId, fSuggestions.activeId, "WebKit did not update aria-activedescendant");
    assert.equal(selectedAfterDown.md, beforeSuggestionMove, "WebKit suggestion navigation changed the document");
    const latexSuggestions = await asyncProbe("setInlineMathSource", ["\\LaTeX", 6]);
    assert.equal(latexSuggestions.hidden, false, `WebKit did not show the \\LaTeX suggestion: ${JSON.stringify(latexSuggestions)}`);
    assert.ok(latexSuggestions.names.includes("\\LaTeX"), `WebKit \\LaTeX suggestion is missing: ${JSON.stringify(latexSuggestions)}`);
    await press([key.down]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const afterLatexDown = await execute(
      "const input=document.querySelector('.nota-math-inline .nota-math-source');" +
        "return {focus:document.activeElement===input," +
        "md:window.__notaWebkitProbe.markdown()};",
    );
    assert.equal(afterLatexDown.focus, true, `WebKit ArrowDown left the input despite the \\LaTeX suggestion: ${JSON.stringify(afterLatexDown)}`);
    assert.equal(afterLatexDown.md, latexSuggestions.markdown, "WebKit changed the document while selecting \\LaTeX");
    const noSuggestions = await asyncProbe("setInlineMathSource", ["\\zzz", 4]);
    assert.equal(noSuggestions.hidden, true, `WebKit kept an unknown command popup open: ${JSON.stringify(noSuggestions)}`);
    await press([key.down]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    const afterUnknownDown = await execute(
      "return {source:document.activeElement?.classList.contains('nota-math-source')||false," +
        "prose:document.activeElement===document.querySelector('.ProseMirror')," +
        "editing:document.querySelector('.nota-math-inline.nota-math-editing')!==null};",
    );
    assert.equal(afterUnknownDown.source, false, `WebKit kept focus in input after unknown-command ArrowDown: ${JSON.stringify(afterUnknownDown)}`);
    assert.equal(afterUnknownDown.prose, true, `WebKit did not move to the document after unknown-command ArrowDown: ${JSON.stringify(afterUnknownDown)}`);
    assert.equal(afterUnknownDown.editing, false, `WebKit left math editing open after unknown-command ArrowDown: ${JSON.stringify(afterUnknownDown)}`);
    await press(["z"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const movedWithoutSuggestions = await state();
    assert.ok(
      movedWithoutSuggestions.md.split("\n")[2]?.includes("z"),
      `WebKit did not move to the next line without suggestions: ${JSON.stringify(movedWithoutSuggestions.md)}`,
    );

    await mount("before\n\n```js\nconst value = 42;\n```\n\nafter");
    await new Promise((resolveWait) => setTimeout(resolveWait, 200));
    const spacing = await execute(`
      const prose=document.querySelector('.ProseMirror');
      const paragraphs=[...prose.children].filter((element)=>element.tagName==='P');
      const pre=prose.querySelector('pre');
      const beforeParagraph=paragraphs.find((element)=>element.textContent==='before');
      const afterParagraph=paragraphs.find((element)=>element.textContent==='after');
      const before=beforeParagraph.getBoundingClientRect();
      const after=afterParagraph.getBoundingClientRect();
      const box=pre.getBoundingClientRect();
      const style=getComputedStyle(pre);
      return {marginTop:style.marginTop,marginBottom:style.marginBottom,
        topGap:box.top-before.bottom,bottomGap:after.top-box.bottom};
    `);
    assert.equal(spacing.marginTop, "30px", JSON.stringify(spacing));
    assert.equal(spacing.marginBottom, "30px", JSON.stringify(spacing));
    assert.ok(
      Math.abs(spacing.topGap - spacing.bottomGap) <= 1,
      `WebKit code block spacing differs: ${JSON.stringify(spacing)}`,
    );

    let editor = await mount("abcdefghijklmnopqrstuvwxyz");
    const previousSmoothCaret = await execute(
      "return document.documentElement.dataset.smoothCaret ?? null;",
    );
    await execute(
      "document.documentElement.dataset.smoothCaret='on';" +
        "window.__notaWebkitProbe.restoreSelection(2,2);",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    const smoothStart = await execute(
      "return document.querySelector('.nota-blink-caret').getBoundingClientRect().left;",
    );
    await execute("window.__notaWebkitProbe.restoreSelection(12,12);");
    await new Promise((resolveWait) => setTimeout(resolveWait, 60));
    const smoothMoving = await execute(
      "const caret=document.querySelector('.nota-blink-caret');" +
        "return {left:caret.getBoundingClientRect().left," +
        "jump:caret.classList.contains('nota-blink-caret-jump')," +
        "duration:getComputedStyle(caret).transitionDuration};",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    const smoothTarget = await execute(
      "return document.querySelector('.nota-blink-caret').getBoundingClientRect().left;",
    );
    assert.ok(smoothTarget > smoothStart + 20, JSON.stringify({ smoothStart, smoothTarget }));
    assert.ok(
      smoothMoving.left > smoothStart + 1 && smoothMoving.left < smoothTarget - 1,
      JSON.stringify({ smoothStart, smoothMoving, smoothTarget }),
    );
    assert.equal(smoothMoving.jump, false);
    assert.ok(smoothMoving.duration.includes("0.19s"), JSON.stringify(smoothMoving));
    await execute(
      previousSmoothCaret === null
        ? "delete document.documentElement.dataset.smoothCaret;"
        : `document.documentElement.dataset.smoothCaret=${JSON.stringify(previousSmoothCaret)};`,
    );

    let current;
    let inputState;
    editor = await mount("");
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    current = await state();
    assert.equal(
      current.md,
      "a",
      "typing English at the start of an empty paragraph was swallowed",
    );

    editor = await mount("");
    const bridgeMounted = await execute(
      "return window.__notaWebkitProbe.mountImeBridge();",
    );
    assert.equal(bridgeMounted, true, "the real IME cursor bridge did not mount");
    await press(["b"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(
      current.md,
      "b",
      "the IME cursor bridge swallowed the first English key on an empty line",
    );
    await execute("window.__notaWebkitProbe.destroyImeBridge();");

    editor = await mount("abc");
    await execute("window.__notaWebkitProbe.restoreSelection(4,4);");
    await press([key.enter]);
    await press(["x"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    current = await state();
    assert.equal(
      current.md,
      "abc\n\nx",
      "typing English at the start of a newly entered line was swallowed",
    );

    editor = await mount("中文", {
      autoPair: true,
      keyboardExperience: true,
    });
    await execute("window.__notaWebkitProbe.restoreSelection(1,1);");
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    current = await state();
    assert.equal(
      current.md,
      "a中文",
      "typing English at the start of an existing WYSIWYG line was swallowed",
    );

    editor = await mount("");
    await execute(`
      const prose=document.querySelector('.ProseMirror');
      prose.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));
      prose.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中'}));
      prose.dispatchEvent(new KeyboardEvent('keydown',{
        key:'a',code:'KeyA',keyCode:65,bubbles:true,cancelable:true,isComposing:true
      }));
    `);
    inputState = await execute(
      "return window.__notaWebkitProbe.inputState();",
    );
    assert.ok(
      inputState.compositionEndedAt < 0,
      `a stale IME English key did not clear ProseMirror's grace timestamp: ${JSON.stringify(inputState)}`,
    );
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    current = await state();
    assert.equal(
      current.md,
      "a",
      "the first English character after IME handoff was swallowed at line start",
    );

    editor = await mount("");
    await execute(`
      const prose=document.querySelector('.ProseMirror');
      prose.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));
      prose.dispatchEvent(new KeyboardEvent('keydown',{
        key:'Process',bubbles:true,cancelable:true,isComposing:false
      }));
    `);
    inputState = await execute(
      "return window.__notaWebkitProbe.inputState();",
    );
    assert.equal(
      inputState.composing,
      false,
      "a Process-labelled English key did not clear a stale composition flag",
    );
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    current = await state();
    assert.equal(
      current.md,
      "a",
      "a Process-labelled English key at line start was swallowed",
    );

    editor = await mount(
      "before\n\n```mermaid\ngraph TD; A-->B\n```",
    );
    await execute("window.__notaWebkitProbe.restoreSelection(7,7);");
    await press([key.down]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 180));
    const diagramEntry = await execute(`
      const diagram=document.querySelector('.nota-diagram');
      return {
        editing:diagram?.classList.contains('nota-diagram-editing')===true,
        focused:diagram?.contains(document.activeElement)===true
      };
    `);
    assert.equal(
      diagramEntry.editing && diagramEntry.focused,
      true,
      `ArrowDown did not enter the Mermaid source: ${JSON.stringify(diagramEntry)}`,
    );

    await execute(
      "document.documentElement.style.setProperty('--danger','#123456');",
    );
    editor = await mount(
      "```mermaid\nflowchart TD\n  A[Start --> B[End]\n```",
    );
    let diagramError = null;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      diagramError = await execute(
        "const preview=document.querySelector('.nota-diagram-preview');" +
          "if(!preview||preview.dataset.state!=='error')return null;" +
          "const icon=preview.querySelector('.error-icon');" +
          "const text=preview.querySelector('.error-text');" +
          "const detail=preview.querySelector('.nota-diagram-error-detail');" +
          "const probe=document.createElement('span');" +
          "probe.style.color='var(--danger)';preview.append(probe);" +
          "const result={hasIcon:!!icon,hasText:!!text,detailText:detail?.textContent||''," +
          "iconFill:icon?getComputedStyle(icon).fill:''," +
          "textFill:text?getComputedStyle(text).fill:''," +
          "detailColor:detail?getComputedStyle(detail).color:''," +
          "expected:getComputedStyle(probe).color,title:preview.title};" +
          "probe.remove();return result;",
      );
      if (diagramError) break;
      await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    }
    assert.ok(diagramError?.hasIcon, "Mermaid's native error bomb is missing");
    assert.ok(diagramError?.hasText, "Mermaid's error message is missing");
    assert.equal(
      diagramError?.detailText,
      `ERROR: ${diagramError?.title}`,
      "the visible Mermaid error detail does not match the parser message",
    );
    assert.equal(
      diagramError?.iconFill,
      diagramError?.expected,
      "the bomb icon did not use the document danger color",
    );
    assert.equal(
      diagramError?.textFill,
      diagramError?.expected,
      "the error message did not use the document danger color",
    );
    assert.equal(
      diagramError?.detailColor,
      diagramError?.expected,
      "the visible error detail did not use the document danger color",
    );
    assert.ok(diagramError?.title, "the diagram error tooltip is empty");
    current = await state();
    assert.ok(
      current.md.includes("A[Start --> B[End]"),
      `invalid Mermaid source was lost: ${current.md}`,
    );
    await execute(
      "document.documentElement.style.removeProperty('--danger');",
    );

    const previousCodeLineNumbers = await execute(
      "return document.documentElement.dataset.codeLineNumbers ?? null;",
    );
    await execute("document.documentElement.dataset.codeLineNumbers='on';");
    const typoraThemeCss = `
      :root {
        --bg-color: #ffffff;
        --surface-color: #ffffff;
        --text-color: #111111;
        --code-bg-color: #fbfaf7;
        --monospace: "DejaVu Sans Mono", monospace;
      }
      .cm-s-inner {
        background-color: #ffffff;
      }
      pre.md-fences {
        background-color: #fbfaf7;
        border: 1px solid #d0d0d0;
        padding: 1em 1.2em;
      }
      pre.md-fences.ty-contain-cm .md-fences-adv-panel .ty-cm-lang-input {
        background-color: #dbeafe;
        border: 1px solid #93c5fd;
      }
    `;
    await execute(
      `window.__notaWebkitProbe.applyTheme(${JSON.stringify(typoraThemeCss)});`,
    );
    try {
      editor = await mount(
        [
          "```python",
          "jlfds",
          "",
          "jhkj",
          "```",
          "",
          "$$",
          "\\LaTeX\\:support.",
          "$$",
        ].join("\n"),
      );
      let typoraTheme = null;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        typoraTheme = await execute(`
          const code=document.querySelector('.nota-code-wrap > pre.md-fences');
          const cm=document.querySelector('.nota-code-wrap .cm-editor');
          const wrap=document.querySelector('.nota-code-wrap .nota-code-lang-wrap');
          const input=document.querySelector('.nota-code-wrap .nota-code-lang-input');
          const math=document.querySelector('.nota-math-block mjx-container');
          const render=math?.closest('.nota-math-render');
          if(!code||!cm||!wrap||!input||!math)return null;
          return {
            cmBackground:getComputedStyle(cm).backgroundColor,
            codeBackground:getComputedStyle(code).backgroundColor,
            wrapBackground:getComputedStyle(wrap).backgroundColor,
            inputBackground:getComputedStyle(input).backgroundColor,
            mathJax:math.getAttribute('jax'),
            mathSvg:!!math.querySelector('svg'),
            mathFont:render?getComputedStyle(render).getPropertyValue('--font-math'):''
          };
        `);
        if (typoraTheme) break;
        await new Promise((resolveWait) => setTimeout(resolveWait, 50));
      }
      assert.ok(typoraTheme, "the Typora code and math surfaces did not render");
      assert.equal(
        typoraTheme.cmBackground,
        "rgba(0, 0, 0, 0)",
        "the Typora CodeMirror surface painted a second code background",
      );
      assert.equal(
        typoraTheme.codeBackground,
        "rgb(251, 250, 247)",
        "the Typora code-frame background was lost",
      );
      assert.equal(
        typoraTheme.wrapBackground,
        "rgba(0, 0, 0, 0)",
        "the Typora language input style was painted on its wrapper",
      );
      assert.equal(
        typoraTheme.inputBackground,
        "rgb(219, 234, 254)",
        "the Typora language input style did not reach the input",
      );
      assert.equal(typoraTheme.mathJax, "SVG", JSON.stringify(typoraTheme));
      assert.ok(typoraTheme.mathSvg, JSON.stringify(typoraTheme));
      assert.ok(
        !typoraTheme.mathFont.includes("DejaVu Sans Mono"),
        "the Typora monospace font leaked into the math font",
      );
      assert.equal(
        await execute("return window.__notaWebkitProbe.selectCodeBlockAll();"),
        true,
        "the embedded code editor could not select its source",
      );
      await new Promise((resolveWait) => setTimeout(resolveWait, 150));
      const codeSelection = await execute(`
        const cm=document.querySelector('.nota-code-wrap .cm-editor');
        const gutter=cm?.querySelector('.cm-gutters');
        const content=cm?.querySelector('.cm-content');
        const parts=[...(cm?.querySelectorAll('.cm-selectionLayer .cm-selectionBackground')||[])]
          .map((element)=>{
            const rect=element.getBoundingClientRect();
            return {
              left:rect.left,
              top:rect.top,
              width:rect.width,
              height:rect.height,
              background:getComputedStyle(element).backgroundColor
            };
          })
          .filter((part)=>part.width>0&&part.height>0)
          .sort((left,right)=>left.top-right.top);
        return {
          layer:!!cm?.querySelector('.cm-selectionLayer'),
          gutterRight:gutter?.getBoundingClientRect().right??0,
          contentWidth:content?.getBoundingClientRect().width??0,
          parts
        };
      `);
      assert.ok(
        codeSelection.layer && codeSelection.parts.length >= 3,
        `the code block lost CodeMirror's full-line selection rectangles: ${JSON.stringify(codeSelection)}`,
      );
      assert.ok(
        codeSelection.parts.every((part) => part.left >= codeSelection.gutterRight - 1),
        `the code-block selection painted over line numbers: ${JSON.stringify(codeSelection)}`,
      );
      const firstCodeSelection = codeSelection.parts[0];
      const lastCodeSelection = codeSelection.parts.at(-1);
      assert.ok(
        firstCodeSelection.width >= codeSelection.contentWidth * 0.75,
        `a selected line that continues past the newline did not fill the line: ${JSON.stringify(codeSelection)}`,
      );
      assert.ok(
        lastCodeSelection.width < firstCodeSelection.width * 0.5,
        `the final partial line was stretched across the code block: ${JSON.stringify(codeSelection)}`,
      );
      assert.ok(
        codeSelection.parts.every(
          (part) => part.background !== "rgba(0, 0, 0, 0)",
        ),
        `the code-block selection layer was transparent: ${JSON.stringify(codeSelection)}`,
      );
    } finally {
      await execute("window.__notaWebkitProbe.applyTheme(null);");
      await execute(
        previousCodeLineNumbers === null
          ? "delete document.documentElement.dataset.codeLineNumbers;"
          : `document.documentElement.dataset.codeLineNumbers=${JSON.stringify(previousCodeLineNumbers)};`,
      );
    }

    editor = await mount("hello");
    await execute(
      "document.querySelector('.ProseMirror').focus();" +
        "window.__notaWebkitProbe.restoreSelection(6,6);",
    );
    await execute(`
      document.querySelector('.ProseMirror').dispatchEvent(
        new KeyboardEvent('keydown',{
          key:'Enter',code:'Enter',shiftKey:true,bubbles:true,cancelable:true
        })
      );
    `);
    await press(["w", "o", "r", "l", "d"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    current = await state();
    const shiftEnterState = await execute(`
      const paragraphs=[...document.querySelectorAll('.ProseMirror > p')];
      const first=paragraphs[0];
      return {
        nonEmpty:paragraphs.filter((p)=>p.textContent.trim()!=='').length,
        breaks:first?.querySelectorAll('br[data-type="hardbreak"]').length||0,
        text:first?.textContent||''
      };
    `);
    assert.equal(
      shiftEnterState.nonEmpty,
      1,
      `Shift+Enter split the paragraph: ${JSON.stringify(shiftEnterState)}`,
    );
    assert.equal(
      shiftEnterState.breaks,
      1,
      `Shift+Enter did not insert one soft line break: ${JSON.stringify(shiftEnterState)}`,
    );
    assert.equal(
      shiftEnterState.text,
      "helloworld",
      `Shift+Enter changed the surrounding text: ${JSON.stringify(shiftEnterState)}`,
    );
    assert.equal(
      current.md,
      "hello\nworld",
      `Shift+Enter did not produce one plain newline: ${JSON.stringify(current.md)}`,
    );

    editor = await mount("");
    await execute(
      "document.querySelector('.ProseMirror')" +
        ".dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));",
    );
    inputState = await execute(
      "return window.__notaWebkitProbe.inputState();",
    );
    assert.equal(inputState?.composing, true, JSON.stringify(inputState));
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(
      current.md,
      "a",
      "ordinary English input was swallowed after a missed compositionend",
    );
    inputState = await execute(
      "return window.__notaWebkitProbe.inputState();",
    );
    assert.equal(
      inputState?.composing,
      false,
      "ordinary input did not clear ProseMirror's stale composition state",
    );
    assert.equal(
      await execute(
        "return document.querySelector('.ProseMirror')" +
          ".classList.contains('nota-ime-composing');",
      ),
      false,
      "the detached IME caret state survived an ordinary key",
    );

    editor = await mount("");
    await execute(
      "const p=document.querySelector('.ProseMirror');" +
        "p.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));" +
        "p.dispatchEvent(new FocusEvent('blur',{relatedTarget:null}));",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 80));
    inputState = await execute(
      "return window.__notaWebkitProbe.inputState();",
    );
    assert.equal(
      inputState?.composing,
      false,
      "blur left ProseMirror stuck in composition state",
    );
    await press(["b"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(current.md, "b", "typing after blur did not recover");

    editor = await mount("");
    await execute(
      "const p=document.querySelector('.ProseMirror');" +
        "p.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:''}));" +
        "document.execCommand('insertText',false,'中');" +
        "p.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'中'}));",
    );
    await press([key.enter]);
    await press(["a"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(
      current.md,
      "中\n\na",
      "the first ordinary English key on a new line after compositionend was swallowed",
    );

    editor = await mount("");

    await press(["#"]);
    current = await state();
    assert.equal(current.dom.focus, 1, JSON.stringify(current));
    await press([" "]);
    current = await state();
    assert.equal(current.dom.focus, 2, JSON.stringify(current));
    await press([" ", " "]);
    current = await state();
    assert.equal(current.md, "#   ");
    assert.equal(current.dom.focus, 4, JSON.stringify(current));

    await press([key.backspace]);
    current = await state();
    assert.equal(current.md, "#  ");

    editor = await mount("", {
      autoPair: true,
      keyboardExperience: true,
    });
    await press([
      "#",
      " ",
      "n",
      "o",
      "t",
      "a",
      key.backspace,
      key.backspace,
      key.backspace,
      key.backspace,
      "n",
      "o",
      "t",
      "a",
    ]);
    current = await state();
    assert.equal(current.md, "# nota");
    assert.ok(!current.html.includes("nota-syntax-marker"));

    await execute("window.__notaWebkitProbe.resetImagePreviewReads();");
    editor = await mount("![encoded](/tmp/nota%20preview.png)");
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    const escapedImage = await execute(
      "const image=document.querySelector('.nota-image img');" +
        "return {src:image?.getAttribute('src')||'',reads:window.__notaWebkitProbe.imagePreviewReads()," +
        "md:window.__notaWebkitProbe.markdown()};",
    );
    assert.match(escapedImage.src, /^data:image\/png;base64,/);
    assert.deepEqual(escapedImage.reads, [
      "/tmp/nota%20preview.png",
      "/tmp/nota preview.png",
    ]);
    assert.equal(escapedImage.md, "![encoded](/tmp/nota%20preview.png)");

    editor = await mount("", {
      autoPair: true,
      keyboardExperience: true,
      vim: true,
    });
    await press(["i"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    await press(["#", " "]);
    current = await state();
    assert.equal(current.md, "# ");
    assert.equal(current.sel.head, 3);
    assert.equal(current.dom.focus, 2);

    editor = await mount("$\\LaTeX$");
    await press([key.right]);
    let input = await element(".nota-math-source");
    await press([key.escape]);
    await press([key.backspace]);
    current = await state();
    assert.equal(current.md, "$\\LaTeX");

    editor = await mount("$\\LaTeX$");
    await press([key.right]);
    input = await element(".nota-math-source");
    await press([key.left]);
    await press([key.delete]);
    current = await state();
    assert.equal(current.md, "\\LaTeX$");

    editor = await mount("$\\LaTeX$");
    await press([key.right]);
    input = await element(".nota-math-source");
    await execute(
      "const input=document.querySelector('.nota-math-source');" +
        "input.focus();input.setSelectionRange(input.value.length,input.value.length);",
    );
    await press([key.delete]);
    current = await state();
    assert.equal(current.md, "$\\LaTeX");

    editor = await mount("$\\LaTeX$");
    await press([key.right]);
    input = await element(".nota-math-source");
    await execute(
      "const input=document.querySelector('.nota-math-source');" +
        "input.focus();input.setSelectionRange(0,0);",
    );
    await press([key.backspace]);
    current = await state();
    assert.equal(current.md, "\\LaTeX$");

    editor = await mount("");
    await press(["$", "\\", "L", "a", "T", "e", "X", "$"]);
    current = await state();
    assert.equal(current.md, "$\\LaTeX$");
    assert.equal(current.sel.head, 9);
    const activeMathSource = await execute(
      "return Boolean(document.activeElement?.closest?.('.nota-math-source'));",
    );
    assert.equal(activeMathSource, false);

    editor = await mount("| 1 | 2 |\n| --- | --- |\n|  |  |");
    const tableWidths = await execute(
      "const table=document.querySelector('.ProseMirror table');" +
        "const prose=document.querySelector('.ProseMirror');" +
        "return {table:table.getBoundingClientRect().width,editor:prose.getBoundingClientRect().width};",
    );
    assert.ok(tableWidths.table < tableWidths.editor - 160);

    editor = await mount("$x$");
    await execute(
      "const render=document.querySelector('.nota-math-render');" +
        "for(const type of ['mousedown','mouseup','click']){" +
        "render.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,button:0}));}",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const firstClickMathFocus = await execute(
      "return document.activeElement?.classList?.contains('nota-math-source')===true;",
    );
    assert.equal(firstClickMathFocus, true);

    editor = await mount("", {
      autoPair: true,
      keyboardExperience: true,
    });
    await press([
      "[", "G", "F", "M", "]", "(",
      "h", "t", "t", "p", "s", ":", "/", "/",
      "e", "x", "a", "m", "p", "l", "e", ".", "c", "o", "m", ")",
    ]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(current.md, "[GFM](https://example.com)");
    const renderedLink = await execute(
      "return document.querySelector('.ProseMirror a[href=\"https://example.com\"]')?.textContent || null;",
    );
    assert.equal(renderedLink, "GFM");
    await press(["a", "f", "t", "e", "r", " ", "n", "e", "x", "t", key.enter, "p", "a", "r", "a", "g", "r", "a", "p", "h"]);
    current = await state();
    assert.equal(current.md, "[GFM](https://example.com)after next\n\nparagraph");

    editor = await mount("", {
      autoLinks: false,
      autoPair: true,
      keyboardExperience: true,
    });
    await press(Array.from("[github](github.com"));
    await new Promise((resolveWait) => setTimeout(resolveWait, 500));
    current = await state();
    assert.equal(current.md, "[github](github.com)");

    editor = await mount("Before\n\n[github](https://github.com) after", {
      keyboardExperience: true,
    });
    const renderedGithubLink = await element(
      '.ProseMirror a[href="https://github.com"]',
    );
    await post(`${sessionPath}/element/${renderedGithubLink}/click`, {});
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const linkSource = await execute(
      "const source=document.querySelector('.nota-link-source');" +
        "return {text:source?.textContent??null," +
        "html:source?.outerHTML??null," +
        "label:Array.from(source?.querySelectorAll('.nota-link-source-label:not(.nota-link-source-syntax)')??[])" +
        ".map((part)=>part.textContent??'').join('')||null," +
        "href:Array.from(source?.querySelectorAll('.nota-link-source-href')??[])" +
        ".map((part)=>part.textContent??'').join('')||null," +
        "focused:document.activeElement?.closest?.('.ProseMirror')!==null};",
    );
    assert.equal(linkSource.text, "[github](https://github.com)");
    assert.equal(linkSource.label, "github");
    assert.equal(
      linkSource.href,
      "https://github.com",
      JSON.stringify(linkSource),
    );
    assert.equal(linkSource.focused, true);

    editor = await mount("$x$ price \\$5");
    await press([key.right]);
    const metrics = await execute(
      "const p=document.querySelector('.ProseMirror p');" +
        "const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);" +
        "let t=null,idx=-1;" +
        "for(let n=w.nextNode();n;n=w.nextNode()){" +
        "if(n.parentElement?.closest('.nota-math-inline'))continue;" +
        "idx=n.textContent.indexOf('$');if(idx>=0){t=n;break;}}" +
        "const r=document.createRange();r.setStart(t,idx);r.setEnd(t,idx+1);" +
        "const a=r.getBoundingClientRect();" +
        "const d=document.querySelector('.nota-math-inline.nota-math-editing .nota-math-delim');" +
        "const b=d.getBoundingClientRect();" +
        "return {literal:{top:a.top,bottom:a.bottom,height:a.height}," +
        "delimiter:{top:b.top,bottom:b.bottom,height:b.height}};",
    );
    assert.ok(Math.abs(metrics.literal.height - metrics.delimiter.height) <= 1);
    assert.ok(Math.abs(metrics.literal.top - metrics.delimiter.top) <= 1);
    assert.ok(Math.abs(metrics.literal.bottom - metrics.delimiter.bottom) <= 1);

    await post(`${sessionPath}/execute/async`, {
      script:
        "const done=arguments[arguments.length-1];" +
        "window.__notaWebkitProbe.mountFrontMatter(arguments[0]).then(done,e=>done(String(e)));",
      args: ["---\n\n---\n\nBody"],
    });
    const frontMatterContent = await element(".editor-frontmatter .cm-content");
    await post(`${sessionPath}/element/${frontMatterContent}/click`, {});
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    const frontMatterFocus = await execute(
      "return window.__notaWebkitProbe.frontMatterState();",
    );
    assert.equal(frontMatterFocus.focused, true, JSON.stringify(frontMatterFocus));
    assert.equal(frontMatterFocus.caret, true, JSON.stringify(frontMatterFocus));
    assert.equal(frontMatterFocus.visibility, "hidden", JSON.stringify(frontMatterFocus));
    assert.equal(frontMatterFocus.shared, true, JSON.stringify(frontMatterFocus));
    assert.ok(
      frontMatterFocus.sharedWidth > 0 && frontMatterFocus.sharedHeight > 0,
      JSON.stringify(frontMatterFocus),
    );
    await press(["和"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    const frontMatterEdit = await execute(
      "return window.__notaWebkitProbe.frontMatterState();",
    );
    assert.equal(frontMatterEdit.body, "和");
    assert.equal(
      await execute(
        "return Boolean(document.querySelector('.editor-frontmatter .cm-editor'));",
      ),
      true,
    );
    await execute("window.__notaWebkitProbe.destroyFrontMatter();");

    editor = await mount("", {
      autoLinks: true,
      autoPair: true,
      keyboardExperience: true,
    });
    await press(Array.from("[github]("));
    await execute(
      "const target=document.querySelector('.ProseMirror');" +
        "const data=new DataTransfer();data.setData('text/plain','https://github.com');" +
        "target.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(current.md, "[github](https://github.com)");
    assert.equal(
      await execute("return document.querySelectorAll('.ProseMirror a').length;"),
      0,
    );
    await execute(
      "document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));",
    );
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    assert.equal(
      await execute(
        "return document.querySelector('.ProseMirror a[href=\"https://github.com\"]')?.textContent || null;",
      ),
      "github",
    );

    editor = await mount("", {
      autoLinks: true,
      autoPair: true,
      keyboardExperience: true,
    });
    const longLink =
      "[github.com](https://wx.mail.qq.com/home/index?sid=zQc1Z4xBT3oucDBoAIhkagAA#/list/1)";
    await press(Array.from(longLink));
    current = await state();
    assert.equal(current.md, longLink);
    await press([key.enter]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    current = await state();
    assert.equal(
      current.md,
      "[github.com](https://wx.mail.qq.com/home/index?sid=zQc1Z4xBT3oucDBoAIhkagAA#/list/1)",
    );
    assert.equal(
      await execute(
        "return document.querySelector('.ProseMirror a[href=\"https://wx.mail.qq.com/home/index?sid=zQc1Z4xBT3oucDBoAIhkagAA#/list/1\"]')?.textContent || null;",
      ),
      "github.com",
    );
    assert.equal(
      await execute("return document.querySelector('.nota-link-source') === null;"),
      true,
    );
    await press(["p", "a", "r", "a", "g", "r", "a", "p", "h"]);
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    current = await state();
    assert.equal(
      current.md,
      "[github.com](https://wx.mail.qq.com/home/index?sid=zQc1Z4xBT3oucDBoAIhkagAA#/list/1)\n\nparagraph",
    );

    const kpSource = "\u7532\u4e59\u4e19\u4e01".repeat(60) + "\n\nsecond paragraph";
    await mount(kpSource);
    await new Promise((resolveWait) => setTimeout(resolveWait, 250));
    const kp = await execute("return window.__notaWebkitProbe.knuthPlassState();");
    assert.equal(kp.found, true, JSON.stringify(kp));
    assert.ok(kp.breaks > 0, JSON.stringify(kp));
    assert.equal(kp.whiteSpace, "pre", JSON.stringify(kp));
    assert.equal(kp.markdown, kpSource, JSON.stringify(kp));
    await mount(kpSource, { knuthPlass: false });
    await new Promise((resolveWait) => setTimeout(resolveWait, 150));
    const kpOff = await execute("return window.__notaWebkitProbe.knuthPlassState();");
    assert.equal(kpOff.found, false, JSON.stringify(kpOff));

    await mount("before");
    const previewActive = await execute(
      "return window.__notaWebkitProbe.showChangePreview('after');",
    );
    assert.equal(previewActive, true, "the change preview did not become active");
    const hostReplacement = await execute(
      "const applied=window.__notaWebkitProbe.replaceAllFromHost('after');" +
        "return {applied,md:window.__notaWebkitProbe.markdown()," +
        "review:document.querySelector('.nota-review')!==null};",
    );
    assert.equal(hostReplacement.applied, true, JSON.stringify(hostReplacement));
    assert.equal(hostReplacement.md, "after", JSON.stringify(hostReplacement));
    assert.equal(hostReplacement.review, false, JSON.stringify(hostReplacement));

    editor = await mount("abcdefghijklmnopqrstuvwxyz".repeat(20));
    const caretFrameRate = await post(`${sessionPath}/execute/async`, {
      script:
        "const done=arguments[arguments.length-1];" +
        "const text=arguments[0];" +
        "const frame=(count)=>new Promise(resolve=>{const step=()=>{count-=1;count<=0?resolve():requestAnimationFrame(step)};requestAnimationFrame(step)});" +
        "const measure=(enabled)=>new Promise(resolve=>{" +
        "document.documentElement.dataset.smoothCaret=enabled?'on':'off';" +
        "window.__notaWebkitProbe.restoreSelection(1,1);" +
        "setTimeout(()=>{const intervals=[],work=[];let last=performance.now(),index=0;" +
        "const caret=document.querySelector('.nota-blink-caret');" +
        "const tick=(now)=>{if(index>0)intervals.push(now-last);last=now;" +
        "const workStarted=performance.now();" +
        "const at=1+((index*3)%text.length);window.__notaWebkitProbe.restoreSelection(at,at);" +
        "void caret?.offsetLeft;work.push(performance.now()-workStarted);" +
        "index+=1;if(index>=121){" +
        "const sorted=[...intervals].sort((a,b)=>a-b);" +
        "const total=intervals.reduce((sum,value)=>sum+value,0);" +
        "const workSorted=[...work].sort((a,b)=>a-b);" +
        "const workAverage=work.reduce((sum,value)=>sum+value,0)/work.length;" +
        "const workP95=workSorted[Math.min(workSorted.length-1,Math.floor(workSorted.length*.95))]||0;" +
        "resolve({frames:intervals.length,fps:1000*intervals.length/total," +
        "p95:sorted[Math.min(sorted.length-1,Math.floor(sorted.length*.95))]||0," +
        "max:sorted[sorted.length-1]||0,over33ms:intervals.filter(value=>value>33.4).length," +
        "workAverage,workP95,theoreticalFpsAverage:1000/workAverage,theoreticalFpsP95:1000/workP95});" +
        "}else requestAnimationFrame(tick)};requestAnimationFrame(tick)},50)});" +
        "(async()=>{const immediate=await measure(false);const smooth=await measure(true);" +
        "done({immediate,smooth});})().catch(error=>done(String(error)));",
      args: ["abcdefghijklmnopqrstuvwxyz".repeat(20)],
    });
    console.log(
      `WebKit caret benchmark immediate=${JSON.stringify(caretFrameRate.immediate)} smooth=${JSON.stringify(caretFrameRate.smooth)}`,
    );
    assert.ok(caretFrameRate.smooth.fps >= 30);

    console.log("WebKit E2E: 31/31 passed");
  } finally {
    await request(sessionPath, { method: "DELETE" }).catch(() => undefined);
  }
}

await main();
