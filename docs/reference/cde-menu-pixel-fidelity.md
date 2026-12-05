# CDE Menu Pixel-Level Restoration: Source Comparison and Boundaries

Last synced: 2026-10-19

This article answers two questions:

1. Why can Nota's CDE menu achieve **measurable pixel-level restoration** instead of guessing from screenshots?
2. Which layers can achieve pixel-level fidelity, and which layers can only achieve visual equivalence?

The conclusion first: Nota does not replicate the X/Motif renderer, nor can it make WebView and X11
produce byte-identical frames at arbitrary DPI and arbitrary font fallback. What can be achieved is **consistent integer geometry
models for menu controls**: frame lines, inner and outer margins, row height, selected state, accelerator padding, submenu anchors, and font rasterization.
These precisely determine the main visual identity of the CDE menu, and all have source code or real-machine pixels as evidence.

Reference baselines:

- CDE 2.5.3：`programs/dtpad/dtpad.c`
- CDE system resources: `programs/dtsession/sys.resources.src`
- Motif 2.3.8：`lib/Xm/RowColumn.c`、`LabelG.c`、`CascadeBG.c`、`PushBG.c`、
  `Display.c`
- Real-machine screenshot: [`cde-expected.png`](cde-expected.png)
- Nota implementation: `Nota-themes/ui/cde/cde.css`, `src/ui/MenuBar.tsx`,
  `src/ui/MenuPopup.tsx`

## 1. Restore the control tree first, not paint the skin first

The menu of CDE `dtpad` is not a single block of "self-drawn HTML". It first builds the menu bar, then builds a
pulldown for each column, and then places cascade and push buttons inside:

```c
/* programs/dtpad/dtpad.c::CreateFileMenu */
file_pane = XmCreatePulldownMenu(pPad->menu_bar, "fileMenu", al, ac);
cascade = XmCreateCascadeButtonGadget(pPad->menu_bar, "File", al, ac);
WidgList[count++] = XmCreatePushButtonGadget(file_pane, "new", al, ac);
WidgList[count++] = XmCreatePushButtonGadget(file_pane, "open", al, ac);
```

Nota's DOM maintains the same three-layer relationship:

```tsx
// ui/MenuBar.tsx
<div className="menu-root">
  <button className="menu-title">File</button>
  {isOpen && <MenuPopup />}
</div>

// ui/MenuPopup.tsx
<div className="menu-popup" role="menu">
  <button className="menu-item" role="menuitem">New</button>
  <button className="menu-item" role="menuitem">Open…</button>
</div>
```

| Motif / CDE | Nota | Preserved semantics |
|---|---|---|
| `XmCreateMenuBar` | `.menubar` | Single-select top-level menu bar |
| `XmCreateCascadeButtonGadget` | `.menu-title` | Open a certain column |
| `XmCreatePulldownMenu` | `.menu-popup` | A column's own popup layer |
| `XmCreatePushButtonGadget` | `.menu-item` | An executable command |
| `XmCreateSeparatorGadget` | `.menu-sep` | Separator line |
| label + accelerator text | `.menu-label` + `.menu-accel` | Command on the left, accelerator on the right |

This layer of mapping is important: every subsequent pixel value has a clear landing point. If only a rectangle with text is drawn, it is impossible to independently
control Motif's frame, label margin, accelerator pad, and armed state.

## 2. The menu's outer frame is not a modern card

Motif's `XmRowColumn` adds 3px margin to ordinary containers, but pulldown and popup are exceptions:

```c
/* lib/Xm/RowColumn.c::Initialize */
if (IsPulldown(m) || IsPopup(m)) {
    RC_MarginW(m) = 0;
    RC_MarginH(m) = 0;
} else {
    RC_MarginW(m) = 3;
    RC_MarginH(m) = 3;
}
```

CDE also enables thin-line mode:

```text
! programs/dtsession/sys.resources.src
*enableThinThickness: True
*enableEtchedInMenu: True
```

Motif's interpreter directly gives `1px`:

```c
/* lib/Xm/Display.c::_XmSetThickness */
if (xmDisplay->display.enable_thin_thickness)
    thickness = 1;
else
    thickness = 2;
```

So the CDE popup layer is **0px container padding + 1px hard edge**, with no rounded corners, soft glow, or multi-layer outer shadow.
The corresponding override in Nota is:

```css
[data-ui-style="cde"] .menu-popup {
  padding: 0;
  border: 1px solid var(--bevel-dark);
  border-radius: 0;
  box-shadow: none;
}
```

Here it is not enough to just change the modern menu to square corners: modern menus usually also have `padding: 5px`, `min-width: 224px`
and floating-layer shadows. When all three exist together, even if the colors are correct, the outline will clearly reveal the characteristics of a "web card".

## 3. Row height is an integer constraint, not an aesthetic choice

The default top and bottom margins of a Motif label are 2px each:

```c
/* lib/Xm/LabelG.c */
{ XmNmarginWidth,  ..., 2 },
{ XmNmarginHeight, ..., 2 },
```

When the thickness is 1px, the visible height of a menu item is approximately:

```text
max(label glyph height, accelerator glyph height)
+ 2 * label marginHeight
+ 2 * (shadow thickness + highlight thickness)
```

The 16px bitmap font, 1px shadow, and the scan results of the real-machine screenshot all land on the same 20px grid. Nota therefore fixes
the CDE menu item to:

```css
[data-ui-style="cde"] .menu-item {
  height: 20px;
  padding: 0 6px;
}
```

This is not casually changing 22px to 20px. 22px is the value of Nota's general menu, while CDE's 20px comes from
the combination of Motif margin and 1px thin-thickness, and is then checked pixel by pixel against the real-machine row boundaries.

## 4. The blank icon column is something Motif does not have

Nota's general menu has a fixed check column, whose advantage is that text does not shift before and after checking. CDE's
`XmPushButtonGadget` does not have the permanent icon slot of modern menus; ordinary commands start directly from the left margin.

So the CDE theme only hides the **empty** check column and arrow column:

```css
[data-ui-style="cde"] .menu-check:empty,
[data-ui-style="cde"] .menu-arrow:empty {
  display: none;
}
```

When there is a check mark or submenu, the corresponding marker is still retained. What is changed here is the theme CSS, not adding a Rust branch for CDE;
any theme can use the same selectors to complete its own menu specification.

## 5. Right-aligned accelerators come from `LABELG_ACC_PAD`

Motif does not place the accelerator tightly after the command text. `LabelG.c` ensures during measurement that the right side leaves
accelerator width plus `LABELG_ACC_PAD`; this constant is 15px in `LabelGP.h`:

```c
#define LABELG_ACC_PAD 15
```

Nota uses flex to push `.menu-label` to the left and `.menu-accel` to the right, and reproduces the 15px
minimum gap:

```css
[data-ui-style="cde"] .menu-accel {
  padding-left: 15px;
  font-size: 1em;
}
```

`font-size: 1em` is also required. The general menu shrinks the accelerator to `0.8rem` for a modern feel; on the real CDE machine
the accelerator and the menu body glyphs come from the same 16px bitmap, and shrinking them causes both smaller glyphs and misaligned baselines.

## 6. Popup layer width is determined by content

The width of a Motif pulldown comes from each label's text width, left and right margins, accelerator padding,
and 1px border, and does not force a modern menu's 224px minimum width.

```css
[data-ui-style="cde"] .menu-popup {
  min-width: 0;
  width: max-content;
}
```

Items within the same parent column are stretched to equal width by flex, so the longest label determines the width of the entire column. This preserves Motif's
"natural fixed width" while also preventing each item from having uneven lengths.

## 7. The selected/armed state is an inverted 3D effect, not a different rounded background color

CDE sets `enableEtchedInMenu: True`. When Motif arms an item in a menu, it uses etched-in
drawing and calls `XmSHADOW_IN`:

```c
/* lib/Xm/PushBG.c，语义摘要 */
XmeDrawShadows(..., etched_in ? XmSHADOW_IN : XmSHADOW_OUT);
```

Translated into CSS, this is:

```css
[data-ui-style="cde"] .menu-item:hover:not(:disabled),
[data-ui-style="cde"] .menu-item-open:not(:disabled) {
  background: var(--bg-active);
  box-shadow: var(--bevel-sunken);
}
```

`--bevel-sunken` has only two 1px edges: dark on the top left, bright on the bottom right. It forms the persistent depression characteristic of CDE,
not the soft gradient of modern buttons. The state disappears after the mouse leaves; checkboxes or buttons that remain on use their own
persistent markers, and "hover" and "already on" are not mixed into one state.

## 8. Why fonts can achieve a true bitmap feel

CDE's resources use pre-Xft bitmap font aliases:

```text
*labelFontList: -dt-interface system-medium-r-normal-m*-*-*-*-*-*-*-*-*
*buttonFontList: -dt-interface system-medium-r-normal-m*-*-*-*-*-*-*-*-*
```

Nota does not replicate the X Logical Font Description, but embeds the same kind of 16×16 glyphs into the TTF's
EBDT/EBLC bitmap tables. What the browser receives is a **1-bit bitmap strike**, not a font that "draws vector outlines and then applies a pixel
style"; together with `font-synthesis: none` and a uniform outer 400 weight, this avoids the browser synthesizing bold
and then smoothing the bitmap edges again.

The theme currently retains two containers at the same time:

- `.ttf`: editable source file, complete ASCII/CJK cmap and EBDT/EBLC;
- `.woff2`: lossless container conversion of the same font, about 653KB, loaded by CSS at runtime.

WOFF2 only affects transfer and parsing cost, not the glyphs. Measured cold start is therefore shortened, and the menu glyphs are still the same set of
16px bitmaps.

## 9. State and anchors are also part of the pixel model

The pixel positions of the menu are not only in static CSS:

- Top-level menu bar items fill the entire 30px bar;
- The pulldown starts from the bottom edge of the bar, with no additional 5px blank space of modern menus;
- Top-level switching must be done by clicking; moving the mouse across another column only moves the pointer and does not replace the currently open menu;
- `F10` enters the menu bar; in the menu bar, `←` / `→` switch columns, and `↓` / Enter / Space opens the current column;
- When the pointer leaves the popup layer and lands on a grayed item or separator line, armed is immediately released;
- In a submenu, `Esc` only closes the current level (Motif `popdownOne`), and pressing it again closes the parent menu;
- The submenu expands from the right edge of the parent item, retaining a one-pixel overlap to prevent the mouse from crossing a "no-man's-land" gap;
- The status bar menu still pops upward, and cannot apply the `top: 100%` of the menu bar popping downward.

Two of these interactions are also directly evidenced by Motif source code:

```c
/* lib/Xm/RowColumn.c::MenuBarInitialize，菜单栏默认 accelerator */
if (!(RC_MenuAccelerator(bar) = GetRealKey(bar, "osfMenuBar")))
    RC_MenuAccelerator(bar) = XtNewString("<KeyUp>F10");

/* lib/Xm/MenuUtil.c::_XmMenuEscape，Esc 只 popdown 一层 */
menu_shell_class.popdownOne(w, event, NULL, NULL);
```

So Nota's F10 is only responsible for sending focus into the menu bar; the arrow keys or Enter open the current column; for submenus,
Esc first closes the submenu and returns focus to the parent item, and the second Esc closes the parent menu.

These rules are all general menu/navigation behaviors, expressed by components and theme variables; in the Nota binary
there is no theme branch such as `if ui_style === "cde"`.

## 10. Reproducible evidence chain

Each adjustment is accepted in the same order:

1. **Source evidence**: first find Motif resource defaults or CDE resource overrides, and write out the geometric meaning;
2. **Real-machine pixels**: measure boundaries in a 1× screenshot, and record the outer frame, row height, selected row, and text starting point;
3. **DOM/CSS alignment**: land the values in `.menu-title`, `.menu-popup`, `.menu-item`
or `.menu-accel`, not in hardcoding in the program code;
4. **Windowed screenshot**: crop the current window to the same region, and compare side by side with ImageMagick;
5. **Interaction testing**: clicking, hovering across columns, submenus, keyboard, and status bar popping upward must all be re-run;
6. **Automated gates**: TypeScript, frontend test cases, Rust test cases, documentation sync, and production build all green.

This chain gives "pixel-level" a verifiable meaning: it is not saying it looks alike based on impression, but every pixel difference can be traced to a certain
Motif resource, a certain Web box model property, or a certain browser rasterization limitation.

## 11. Why startup can also be shortened together

Previously the startup chain had two hard waits:

1. `useBootReveal` waits for `document.fonts.ready`, and at worst waits another 2 seconds;
2. After the 2.1MB TTF is inlined as base64, WebView must parse larger CSS and fonts on every cold start.

Now:

- After the theme CSS is injected, it only waits for two `requestAnimationFrame` before revealing, and no longer puts the entire font parsing
into the mandatory chain for the window's first frame;
- Settings are applied as soon as they arrive, while the theme directory/workspace/command-line files continue in parallel;
- The font runtime container is changed from a 2.1MB TTF to about 653KB WOFF2.

Under the development conditions of Xvfb, CDE theme, and all four extensions loaded, the measured time from process to theme first frame dropped from about 3.6 seconds
to about 2.5 seconds; of which window creation itself is about 1.8 seconds. Release builds do not include the dev server and debug
symbols, and are usually faster.

## 12. What can be done, what cannot be claimed

Can be done:

- The menu's integer borders, row height, padding, accelerator padding, selected depression, and font rasterization are consistent;
- Under the same window scaling and the same font environment, the structural pixel relationships of the menu area are stable;
- Differences can be explained item by item using screenshots and source code.

Cannot claim:

- That arbitrary DPI, arbitrary font fallback, and arbitrary WebKit/WebView2 versions all produce bit-identical frames;
- That browser anti-aliasing, system subpixel positioning, and X11 scan conversion behave exactly the same;
- That the operating system's native title bar and window manager borders also belong to the theme pixel model.

Therefore "pixel-level restoration" here is an engineering criterion: **the geometry and state of controllable components are measurable, reproducible,
and explainable**; it is not "the entire desktop environment is byte-identical".
