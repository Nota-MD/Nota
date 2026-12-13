# Nota 2026-11-01 Manual Acceptance Checklist

21 items total, estimated 21–27 minutes; the first 9 items are the previous round's core regression, and the last 12 items correspond to this round's feedback and polish closure.
Create a new document for each item; after saving, closing, and reopening, verify the source code again.

Execution record: 2026-11-28. 19 of 21 items passed. Native printing and
GBK / GB2312 preservation remain unpassed.

## Linux / WebKitGTK

- [x] **1. Formula in bold**
1. Enter `**a$x$b**`.
2. Click the formula, place the cursor at the end of the source code, and press `Right` twice.
3. Enter `Z`.

Pass: after saving it is `**a$x$Zb**`, not `**a**$x$Zb`.

- [x] **2. Chinese input method**
1. Enter `**甲$x$乙**`.
2. Click the formula, and at the end of the source code press `Right` to exit.
3. Use fcitx5/Rime to input "中文" and confirm the candidate.

Pass: after saving it is `**甲$x$中文乙**`, and the Chinese text has not entered `$…$`.

- [x] **3. Formula in link**
1. Enter `[$x$](https://example.com)`.
2. Click the formula, at the end of the source code press `Right`, and enter `Z`.

Pass: after saving it is `[$x$Z](https://example.com)`, and `Z` is still in the link.

- [x] **4. Continuous keyboard navigation**
1. Enter `**$x$**`.
2. Click the formula, at the end of the source code press `Right`, then press `Home`.
3. Enter `Z`.

Pass: after saving it is `**Z$x$**`, the cursor has not jumped into the formula, and input can continue.

- [x] **5. Adjacent formulas and undo**
1. Enter `$a$\(b\)`.
2. Click the first formula, at the end of the source code press `Right`, and enter `Z`.
3. Press `Ctrl+Z` once.

Pass: after input it is `$a$Z\(b\)`; a single undo removes only `Z`, and both formulas remain intact.

## Windows / WebView2

- [x] **6. Repeat items 1–3 on Windows**

Use Microsoft Pinyin for the Chinese input method.

Pass: results are the same as on Linux; after saving and reopening, formulas, bold, and links are not lost.

## Linux and Windows

- [x] **7. Code and links in bold**
1. Open `**a \`code\` b**`.
2. Open `**a [链接](https://example.com) b**`.
3. Without changing the content, save and reopen.

Pass: both source files are unchanged word for word, and the code and link are still within the bold range.

- [ ] **8. Native printing**
1. Select a light document theme.
2. The document contains formulas, Chinese text, and a bold link.
3. Press `Ctrl+P`: Linux should enter GTK printing, and Windows should enter the WebView2 print preview.

Pass: formulas, Chinese text, and links are normal; dark themes are blocked first.

- [x] **9. Installer fonts**

Unpack this round's Linux package and Windows package, and check the resource directory and CSS.

Pass: there are no standalone `.ttf`, `.otf`, or `.woff`, and the formula and UI fonts are still normal.

## Additional items from this round's feedback

- [ ] **10. GBK / GB2312**

Save a Chinese `.md` using GBK, open it with Nota, change one character, and save.

Pass: Chinese displays normally; the saved file is still GBK; hovering over the status bar statistics shows `GBK`.

- [x] **11. Selection word count**

Select a sentence, then click back to an empty cursor.

Pass: when selected, the status bar shows "已选 N 词" and the character count; after clicking back to the cursor, it restores the full-text statistics.

- [x] **12. Image failure and deletion**

Open a local image that does not exist; then insert a normal image and click the × in the upper-right corner.

Pass: there is an error warning below the broken image; the normal image is deleted after clicking ×.

- [x] **13. Code block cursor and font**

Focus a normal code block, an HTML code block, and a `math` fence respectively.

Pass: the cursor is always visible; font, font size, and line height do not jump before and after focusing.

- [x] **14. Exiting lists and quotes**

Press Enter on an empty list item; press Backspace on an empty line in a quote.

Pass: the list item becomes a normal paragraph; the empty line leaves the quote, and the existing quote body is preserved.

- [x] **15. Lua extension auto-refresh**

Open developer mode, then enable "Lua extension auto-refresh"; modify a user plugin's `.lua` and save.

Pass: the panel/commands update within about 1 second. Intentionally write a syntax error and save again: the old plugin remains usable and an error notification appears. After turning off the switch, modifying the file again should not reload.

- [x] **16. Auto-linking**

Enter `https://example.com`, `www.example.com`, and `hi@example.com`, pressing Space and Enter respectively; then paste a URL, and try turning off "Auto-detect links".

Pass: when enabled, all three become links, and the email uses `mailto:`; the Chinese comma remains outside the link; when disabled, both input and paste remain plain text.

- [x] **17. Basic bracket pairing**

Enter `(`, `【`, `[`, and `"`, press Backspace inside empty brackets, press Tab/Shift+Tab inside the brackets, then select text and enter `(`; also enter `don't`.

Pass: closing symbols are auto-completed, smart quotes are paired, the English apostrophe is correct, native closing symbols are not mistakenly swallowed, an empty pair is deleted in one press, Tab only moves, and the selection is wrapped; after turning off "Complete brackets and quotes while typing", auto-completion no longer occurs.

- [x] **18. Input method bracket commit**

Use fcitx5/Rime to commit `（`, `你好`, and `）` in sequence, observing the candidate window throughout.

Pass: the body text does not jump during candidate selection; after `（` is committed, `）` is completed; when `）` is finally committed, it skips over the existing closing symbol, and the source code is only `（你好）`.

- [x] **19. Unnamed draft recovery**

Create a new unnamed document, enter `draft-probe`, and stop for 2 seconds; directly terminate the Nota process and reopen it, then go to "Settings → Files → Recover Drafts".

Pass: an unnamed draft appears; after recovery, the content is `draft-probe` and the tab is marked dirty; there is no new document on disk before saving.

- [x] **20. Original file byte stability**

Prepare a `.md` containing CRLF, a GitHub table, front matter, and trailing spaces, and record the hash; open it with Nota without editing, directly `Ctrl+S`, then compare the hash.

Pass: the hash is unchanged; saving should not normalize CRLF, table separator rows, or trailing spaces.

- [x] **21. Tab width**

Change "Settings → Editor → Default Indent" to 4, and press Tab in a normal paragraph.

Pass: 4 consecutive spaces appear in the source code; after changing back to 2, newly entered Tabs return to 2.

## On failure, only record

System, window backend (Wayland / X11 / WebView2), input method version, failed item number, and saved source code.
