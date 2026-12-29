# Inkstone Annotations · 墨读标注

[简体中文](README.zh-CN.md) · English

Highlight a passage in Obsidian, add a thought beside it, then turn your annotations into a Markdown note. When a topic comes up in several books, search the notes together and export just the passages you want.

**[Install the plugin](https://community.obsidian.md/plugins/inkstone-annotations)** · **[Install and update](#install-and-update)** · **[Mobile previews](#mobile-previews)** · **[All 25 commands](#commands-and-undo)** · **[☆ Star Inkstone on GitHub](https://github.com/bufan1024/obsidian-inkstone)**

This guide covers **Inkstone Annotations 1.4.0** for Obsidian **1.10.6 or later**. Annotations and thoughts live in the original Markdown note. Reading, search and export work locally without an account. The optional [Inkstone 1.7.0 light theme](https://community.obsidian.md/themes/inkstone) adds layouts for long-form reading and comics.

**To use English**, open **Settings → Inkstone Annotations → 界面语言 / Interface language**. Choose **English**, then disable and re-enable the plugin to refresh command names. The default is Simplified Chinese.

**New in 1.4.0** · [Mark across paragraphs](#mark-across-paragraphs) · [Review and select excerpts](#review-and-reuse-excerpts) · [Navigate chapters](#reading-and-chapters) · [Preview layouts](#toolbar-reading-settings-and-paging)

## Try it on one note

### Select text and write a thought

Select a sentence and choose **Thought** (写想法) on the toolbar. Pick a style, type your thought and select **Save thought** (保存想法). Click the footnote number in the passage to read your thought again.

![Select a passage, write a thought, choose a style and save](assets/annotate.gif)

### Export just the passages you need

Choose **More → Open annotation sidebar**. The demo switches from **Without thoughts** to **With thoughts only**, then searches for 桨声 (the sound of oars). Check the count on **Export matches**. For every mark in the note, open **⋯** at the top of the sidebar and choose **Export all**.

![Filter the sidebar and export matching excerpts to Markdown](assets/review-export.gif)

To try this in the [example note](examples/划线与备注示例.md), search for **具体例子** (concrete example). The phrase 桨声 is from the travel journal in the demo.

## Mobile previews

These simulated phone views show the default Chinese interface with sample notes. Tap an image to enlarge it.

| Mark | Style | Filter | Review |
| :---: | :---: | :---: | :---: |
| [![Colored highlights, underlines and footnote numbers in a passage](assets/mobile-highlights.png)](assets/mobile-highlights.png) | [![A text selection with the highlight colors and underline option visible](assets/mobile-toolbar.png)](assets/mobile-toolbar.png) | [![Two annotations in the sidebar filtered to show only those with thoughts](assets/mobile-sidebar.png)](assets/mobile-sidebar.png) | [![Two excerpts selected across travel journals for copying or export](assets/mobile-review.png)](assets/mobile-review.png) |

## Install and update

### Recommended: install from Obsidian's community directory

1. Open the target vault. Go to **Settings → Community plugins** and turn off Restricted mode if needed.
2. Choose **Browse**, search for **Inkstone Annotations**, then choose **Install → Enable**. You can also start from **Add to Obsidian** on the [plugin listing](https://community.obsidian.md/plugins/inkstone-annotations).
3. The first time you manually enable the plugin in a vault without saved plugin settings, choose **Start reading** or close the welcome message. **☆ Support Inkstone** opens the project on GitHub, where you can give it a star if you like. The plugin settings also have a GitHub link.
4. Select a few words in a Markdown note. Look for **Mark** (划线) and **Thought** (写想法), or search for **墨读** in the command palette.

To add the companion theme, open **Settings → Appearance → Themes → Manage**, find **Inkstone**, choose **Install and use**, and set the color scheme to **Light**. Install and enable the plugin separately. You can keep another theme if you prefer.

### Update one component at a time

- In **Settings → Community plugins**, check for updates and choose **Update** beside **Inkstone Annotations**. Make sure the plugin stays enabled.
- In **Settings → Appearance → Themes → Manage**, find **Inkstone**, check for updates and update the theme separately.

Check each community listing for the version currently available. If you installed manually with the original folders and plugin ID, you can check for updates without uninstalling first. Keep your settings and annotations. See Obsidian’s [community plugin](https://obsidian.md/help/community-plugins) and [theme](https://obsidian.md/help/themes) guides.

### Alternative: GitHub Release or install script

[Latest release](https://github.com/bufan1024/obsidian-inkstone-annotations/releases/latest) · [main.js](https://github.com/bufan1024/obsidian-inkstone-annotations/releases/latest/download/main.js) · [manifest.json](https://github.com/bufan1024/obsidian-inkstone-annotations/releases/latest/download/manifest.json) · [styles.css](https://github.com/bufan1024/obsidian-inkstone-annotations/releases/latest/download/styles.css)

Quit Obsidian and put `main.js`, `styles.css` and `manifest.json` from the same release in `.obsidian/plugins/inkstone-annotations/` inside your vault. Substitute your configuration folder if it differs from `.obsidian`. For updates, back up the old files, replace just those three files and keep `data.json`. Reopen Obsidian and enable the plugin. If it doesn’t appear, check for an extra nested folder.

[Inkstone-Reading-Kit-1.7.0.zip](https://github.com/bufan1024/obsidian-inkstone/releases/download/1.7.0/Inkstone-Reading-Kit-1.7.0.zip) includes theme **1.7.0** and plugin **1.4.0**.

The optional installer belongs to the [upstream theme repository](https://github.com/bufan1024/obsidian-inkstone) or its reading kit, and is not included here. Run the following only from the upstream checkout or extracted kit:

```sh
python3 scripts/install.py --vault "/absolute/path/to/your/vault" --update --plugin-only --dry-run
python3 scripts/install.py --vault "/absolute/path/to/your/vault" --update --plugin-only
```

The first command previews the changes. For a first installation, omit `--update`. On Windows, use `py -3` in place of `python3`. Add `--config-dir "folder-name"` to both commands for a custom configuration folder. A plugin-only install preserves your theme, color scheme, readable line length and plugin data. Enable the plugin manually afterward. See the [full installation guide](https://github.com/bufan1024/obsidian-inkstone/blob/main/README.en.md#install-or-update).

## Add a highlight or thought

- **Mark** reuses the latest style. The arrow next to it opens **Mark style**. Choosing an underline or a yellow, green, blue or pink highlight saves it immediately.
- **Thought** on the selection toolbar opens a small editor beside the passage. A new selection starts with an underline. An existing mark keeps its style. Enter one or more lines and change styles as you like. **Save thought** or `Cmd+Enter` / `Ctrl+Enter` saves the mark and footnote together. Canceling a new thought leaves the note unchanged.
- **Inkstone: Annotations and thoughts**, its context-menu item and the highlighter icon on the ribbon open the full panel. Choose **Save annotation** or use the same keyboard shortcut. **Inkstone: Write a thought** opens the small editor directly.

A thought is a native footnote at the end of the note. Use the footnote’s return link to jump back to the passage. Close any unfinished code or math block at the end of the file before saving a new footnote.

### Mark across paragraphs

Select from the middle of one paragraph into the next and choose **Mark**. Each paragraph gets a separate mark. You can change their colors independently or undo the whole operation in one step.

![One selection leaves two yellow highlights on either side of a paragraph break](preview-paragraphs.png)

- Use consecutive plain paragraphs separated by blank lines. Each paragraph must occupy a single line in the source. Text can wrap freely on screen.
- Select one paragraph to write a thought. If the selection crosses a heading, link or existing mark, Inkstone leaves the entire passage untouched. In reading view, choose **Copy quote with source** to keep a linked quotation.
- Within a single paragraph, you can select plain text next to simple bold, italic or linked text, annotations and footnotes. See [selection limits](#saved-format-and-selection-limits).

## Edit or remove an existing annotation

Click an Inkstone mark in reading view or Live Preview, press `Enter` or Space while the mark has focus, or choose **Edit** in the sidebar.

- Choose a color or underline from the first menu to change the entire mark immediately. In the editor, running an annotation command with the cursor inside the marked text or with part of it selected also updates the whole mark.
- Choose **Write a thought** or **Edit thought** to edit text and style together. Changes stay in the draft until you save. **Cancel** on an existing mark takes you back one level. Reopen the editor to continue the draft.
- **Delete annotation** keeps the passage. Inkstone removes only its own unreferenced footnote definitions. Editing one of several marks that share a thought creates a separate footnote for that mark.

### Recover a thought draft from this session

Click outside or scroll to dismiss an unchanged menu. Once you edit the thought or its style, those actions keep the draft open. If switching notes or changing the source closes it, run **Inkstone: Recover session thought drafts**. Find the file and quote, then choose **Copy draft**. Return to the note, **reselect the current passage**, open **Write a thought**, paste and save.

Drafts stay in memory for this session, with the latest draft for each of up to 10 files. Closing the whole menu, pressing `Esc`, canceling a new thought or choosing **Discard draft** discards the corresponding draft. Disabling or restarting the plugin or quitting Obsidian clears session drafts.

## Live Preview and source mode

In Live Preview, move the cursor or selection inside a mark to see its HTML. Move outside to see the formatted text again. Source mode always shows the saved markup. Switching views leaves existing notes intact.

## Sidebar and excerpt export

Run **Inkstone: Open annotation sidebar** or use **More → Open annotation sidebar** on the selection toolbar. The header shows the note, folder and number of matches out of the total. Notes with at least 12 marks across multiple recognized sections have collapsible heading groups. Searching expands matching sections.

Search looks through quotations and thoughts, ignoring case and surrounding spaces. Combine it with the style filter and **With thoughts only** to require all selected conditions. Select **Without thoughts** to revisit marks without a comment, in this note or across notes. This clears **With thoughts only**. **Clear filters** resets the list. Switching notes also clears these filters. Use **Go to source** to revisit a passage and **Edit** to change a mark. To delete it, open **⋯** on that entry.

Turn on **Show native highlights** to include simple single-line `==highlights==`. You can locate, search, copy and export them. Edit their markup in source mode.

| What you want | Where to find it |
| --- | --- |
| Only the current matches | Choose **Export matches** and check the count on the button. |
| Every annotation in this note | Choose **Export all** (in the top **⋯** menu when filtered), **More → Export current note excerpts** or the corresponding command. |
| Markdown or plain text on the clipboard | Use **⋯** at the top for all matches, or **⋯** on one entry for that passage. |

Exports create `Note name-墨读摘录.md` in the source folder and add a suffix such as `-2` for duplicate names. Each snapshot includes its source, generation time, excerpts, thoughts and recognized heading paths. When headings repeat, Inkstone tries a parent heading path and falls back to the note if the destination is still ambiguous. It leaves block IDs alone.

If the newly exported note has no annotations, the sidebar shows the exported count. Choose **Return to source note** to restore your filters.

### Collect excerpts from notes or folders

Run **Inkstone: Collect note or folder excerpts** and pick one note or folder. You can also select several notes and folders in the file explorer, right-click and choose **Collect Inkstone excerpts**. Subfolders are included. Duplicate files count once and notes without annotations are skipped. The result is a new `墨读摘录汇总.md` file in the vault root. Later source edits leave existing snapshots unchanged.

## Review and reuse excerpts

Run **Inkstone: Review across notes** and choose a note or folder. You can also select several items in the file explorer and choose **Review Inkstone annotations**. To compare descriptions of bridges in several travel journals, search for **桥** (bridge) and check **With thoughts only**.

![Three journals match the search for bridges. The first result shows its surrounding text.](preview-review.png)

| Goal | How to do it |
| --- | --- |
| Check the wording | Choose **Show context** to see nearby text on the same source line. **Collapse** hides it, and **Go to source** closes the review and opens the note. Extra context stays out of exports. |
| Keep just a few passages | Choose **Select**, tick the excerpts, then copy as Markdown or plain text, or choose **Export selected**. Loading more keeps your choices. Changing filters or choosing **Done** clears them. |
| Export all matches | Leave selection mode and choose **Export collection**. The new note in your vault root includes all matches, even those beyond **Load more**. |
| Repeat the search later | Outside selection mode, choose **Save filters**, enter a name and choose **Save collection**. Reopen it from **Review across notes** to read the latest text. |

A saved collection stores only its name, source paths and filters in plugin settings. It does not store individual selections. If a source moves, select it again. Deleting a collection leaves your notes and earlier Markdown exports intact. Each export is a snapshot.

**Reuse a passage.** Open **⋯** on an entry to **Copy source link** or **Create linked note**. Preview the quotation, thought and source link before creating it. To add one excerpt or all sidebar matches to an existing note, choose **Append to existing note**. Select the destination, check the path and preview, then choose **Confirm append**. Inkstone adds the text at the end. If either note changes, select it again.

**Customize the layout.** Paste the example below into **Excerpt template**. Keep `{location}`, `{quote}` and `{thought}` for the source, quotation and thought. The number `{index}` and style name `{label}` are optional. An empty or incomplete template uses the default layout. Templates apply to Markdown copies, exports, linked notes and appended excerpts.

```markdown
### {index} · {label}

{location}

{quote}

{thought}
```

## Reading and chapters

![Focused reading with the paging controls and chapter picker button visible](preview-reading-focus.png)

- **Navigate chapters** after following an ordered index link in reading view. The note menu or **More** in focused reading lets you move to adjacent chapters or go back to the index, even without progress tracking.
- **Continue reading from an index** when progress tracking is on. The shortcut above an ordered book or comic chapter list shows the most recently read chapter and the percentage within that note.
- **Toggle focused reading** temporarily hides navigation. You can also enter focus from the current note’s **⋯** menu. Tap the reading control to show or hide paging and chapter controls. Other split panes remain available. Choose **Exit focus**, press `Esc` or repeat the command to return.
- **Chapters and annotation counts** lets you search headings and jump to a section. The list identifies your current section when possible, distinguishes duplicate headings by their parents, and lets you filter out empty sections. Subsections have their own counts. After jumping to a heading or mark or resuming a note, **Return to previous position** returns once to the most recent starting point in that pane.
- **Remember reading progress** is off by default. Turn it on, scroll or page through a note and pause briefly. Next time, use **Recent reading** or **Resume this note**. Repeated passages, major edits or images still loading can affect positioning.
- **Create a comic chapter from images** reads local images directly in the chosen folder in natural filename order. Choose continuous pages, a seamless strip or two-page spreads starting on the left or right. **Create a reading index from a folder** links chapter notes and can include subfolders. Check the preview before creating the new Markdown file. Original files stay intact. Comic layouts use the Inkstone light theme.

The plugin stores up to 60 reading positions in the vault’s plugin `data.json`. It saves paths, line numbers, scroll ratios and numeric hints for matching content without copying the note text. Syncing plugin settings may also sync this history. Turning the feature off pauses recording. Remove individual entries under **Recent reading** or clear history in settings.

## Toolbar, reading settings, and paging

With the Inkstone light theme active, choose **Reading → More** in focused reading to try a preset. Adjust line width and height in the current pane. **Apply to vault** saves the changes. **Cancel** or `Esc` discards the preview. Scrolling during a preview leaves saved progress untouched. E-ink turns on grayscale only when you apply it.

![Previewing Long-form reading at 36em with 1.9 line height before applying it to the vault](preview-layout.png)

The toolbar offers **Copy**, **Mark**, **Thought** and **More**. The mark icon previews the color or grayscale line style. For complex selections in reading view, **Copy quote with source** copies the text with a link to the note. Scroll or press `Esc` to dismiss the toolbar. If you turn off **Quick annotation toolbar**, the context menu and command palette remain available.

Choose Simplified Chinese or English in plugin settings. The language is independent of Obsidian’s language. Re-enable the plugin after changing it to refresh command names. Existing hotkeys stay assigned. Use **Color meanings** for labels such as “Key idea” or “Check later.” These labels appear in menus, the sidebar and exports. The stored markup and colors stay unchanged. Clear a label to restore the default.

In plugin settings, **Apply a reading preset** immediately applies a standard, long-form, compact or e-ink layout. The e-ink preset enables grayscale. The others preserve the current display mode. You can adjust any preset afterward.

| Reading setting | Choices |
| --- | --- |
| Line height | Follow theme / CSS, 1.5, 1.6, 1.75, 1.85, 1.9 or 2.0 |
| Line width | Follow theme / CSS, 32em, 36em, 40em or 48em. Enable **Settings → Editor → Readable line length**. |
| Reset reading presets | Restore theme or CSS line height and width while keeping your font settings. |
| Font and size | Use **Settings → Appearance**. Remove any `--inkstone-font-size` override to restore native sizing. |

The presets are designed for the Inkstone theme. In reading or editing view, use **Previous screen** or **Next screen** or the desktop status-bar arrows ↑ / ↓ to scroll one screen with a small overlap. **Previous annotation** and **Next annotation** stop at the first and last marks.

## Commands and undo

Open the command palette with `Cmd+P` / `Ctrl+P`. Search for **墨读** in the default Chinese interface or **Inkstone** in English. The 25 commands have no dedicated default hotkeys. Assign them under **Settings → Hotkeys**.

| English command | Chinese command | Command ID |
| --- | --- | --- |
| Inkstone: Annotations and thoughts | 墨读：标注与想法 | `annotate` |
| Inkstone: Add underline | 墨读：添加下划线 | `underline` |
| Inkstone: Yellow highlight | 墨读：黄色高亮 | `highlight-yellow` |
| Inkstone: Green highlight | 墨读：绿色高亮 | `highlight-green` |
| Inkstone: Blue highlight | 墨读：蓝色高亮 | `highlight-blue` |
| Inkstone: Pink highlight | 墨读：粉色高亮 | `highlight-rose` |
| Inkstone: Write a thought | 墨读：写想法 | `add-note` |
| Inkstone: Toggle color / grayscale annotations | 墨读：切换彩色／灰阶标注 | `toggle-monochrome` |
| Inkstone: Undo last annotation | 墨读：撤销上次标注 | `undo-annotation` |
| Inkstone: Open annotation sidebar | 墨读：打开标注侧栏 | `show-annotations` |
| Inkstone: Export current note excerpts | 墨读：导出当前笔记摘录 | `export-annotations` |
| Inkstone: Previous annotation | 墨读：上一条标注 | `previous-annotation` |
| Inkstone: Next annotation | 墨读：下一条标注 | `next-annotation` |
| Inkstone: Recover session thought drafts | 墨读：恢复会话想法草稿 | `restore-thought-draft` |
| Inkstone: Collect note or folder excerpts | 墨读：汇总笔记或文件夹摘录 | `collect-excerpts` |
| Inkstone: Previous screen | 墨读：上一屏 | `previous-page` |
| Inkstone: Next screen | 墨读：下一屏 | `next-page` |
| Inkstone: Toggle focused reading | 墨读：切换专注阅读 | `toggle-reading-focus` |
| Inkstone: Resume this note | 墨读：从上次位置续读 | `resume-reading` |
| Inkstone: Recent reading | 墨读：最近阅读 | `recent-reading` |
| Inkstone: Return to previous position | 墨读：返回阅读位置 | `return-to-reading` |
| Inkstone: Chapters and annotation counts | 墨读：章节与标注分布 | `reading-chapters` |
| Inkstone: Review across notes | 墨读：跨笔记回顾 | `review-annotations` |
| Inkstone: Create a comic chapter from images | 墨读：从图片文件夹生成漫画章节 | `create-comic-chapter` |
| Inkstone: Create a reading index from a folder | 墨读：从文件夹生成阅读目录 | `create-book-index` |

Use `Cmd+Z` / `Ctrl+Z` and the usual redo shortcut in the editor. Each annotation groups the passage and footnote changes into one operation. In reading view, **Undo last annotation** remembers only the latest addition, edit or removal in this session. It works in the same note before any further edits. Exported files remain in place.

## Color and e-ink display

Highlights normally use pale backgrounds and dark text. Enable **E-ink display** in the full panel or settings to use a light gray background with distinct line patterns. You can return to color anytime. The stored markup stays the same.

| Saved color | Grayscale line |
| --- | --- |
| Yellow | Solid |
| Green | Double |
| Blue | Dotted |
| Pink | Dashed |

## Saved format and selection limits

Inkstone uses HTML for marks and native Obsidian footnotes for thoughts. You can edit them in source mode. Older Inkstone markup is supported.

```markdown
<u class="inkstone-underline">A sentence to revisit</u>[^inkstone-demo-1]

<mark class="inkstone-highlight inkstone-yellow">A useful idea</mark>

[^inkstone-demo-1]: My thought about this sentence.
```

The color classes are `inkstone-yellow`, `inkstone-green`, `inkstone-blue` and `inkstone-rose`. With the plugin disabled, the Inkstone theme still displays saved marks and native footnotes.

Leave heading, list and quote prefixes outside your selection. Inkstone protects properties, code, math, HTML tags and attributes, comments, unsupported HTML content, link targets and reference identifiers. A selection crossing headings, links, lists, existing marks or other complex structures is rejected in full. Use **Copy quote with source** to keep the passage. After switching notes, disabling the plugin or editing the source, reselect the passage before saving.

The demos and screenshots use sample notes and a simulated Obsidian interface in an offline browser. See the [validation record](https://github.com/bufan1024/obsidian-inkstone/blob/main/VALIDATION.md) for coverage by version. Native mobile apps and physical e-ink devices still need testing.

## Development and license

Use Node.js 22 or later. No package installation or third-party build dependencies are required:

```sh
node build.mjs
node --test tests/*.test.cjs
```

`npm run build` and `npm test` run the same commands. The build reads only this repository's `src/` and `manifest.json`, and generates `main.js` and `styles.css`.

Plugin source is maintained once, in the [upstream annotations directory](https://github.com/bufan1024/obsidian-inkstone/tree/main/annotations). Submit source changes there, then regenerate this distribution with the upstream `scripts/export_plugin.py`; do not maintain a divergent copy here. The local example is an exported copy of the upstream example.

[MIT License](LICENSE). For bug reports, include your Obsidian version, operating system, view mode, a minimal note, and relevant CSS snippets.
