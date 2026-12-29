'use strict';

const { Modal, MarkdownView, Notice } = require('obsidian');
const LIMIT = 60;
const messages = {
  '墨读：从上次位置续读': 'Inkstone: Resume this note',
  '墨读：最近阅读': 'Inkstone: Recent reading',
  '墨读：返回阅读位置': 'Inkstone: Return to previous position',
  '最近阅读': 'Recent reading',
  '续读 {percent}%': 'Resume at {percent}%',
  '继续阅读 · {title} · 本文 {percent}%': 'Continue · {title} · {percent}% of this note',
  '上一章 · {title}': 'Previous chapter · {title}',
  '下一章 · {title}': 'Next chapter · {title}',
  '返回目录': 'Back to index',
  '从最近阅读移除 {path}': 'Remove {path} from recent reading',
  '请在墨读设置中开启「记住阅读进度」。': 'Enable “Remember reading progress” in Inkstone settings.',
  '滚动阅读或翻页后，进度会保存在这里。': 'Your progress appears here after scrolling or paging.',
  '当前笔记还没有阅读进度。': 'No reading progress for this note yet.',
  '当前笔记没有可返回的位置。': 'No previous position in this note.',
  '未找到原笔记。': 'The original note could not be found.',
  '暂时无法恢复位置，请在笔记加载后重试。': 'Try again after the note has loaded.',
  '未能保存阅读进度。': 'Could not save reading progress.',
};

const clamp = value => Math.max(0, Math.min(1, value));
const scrollerFor = view => view.contentEl.querySelector(view.getMode() === 'preview' ? '.markdown-preview-view' : '.cm-scroller');
const sourceFor = view => view.getMode() === 'preview' ? view.getViewData() : view.editor.getValue();

// A short matching hint, not a copy of the paragraph, image URL or chapter name.
function hint(text) {
  let value = 5381;
  for (const char of text.trim().slice(0, 240)) value = (Math.imul(value, 33) ^ char.codePointAt(0)) >>> 0;
  return value;
}

function cleanHistory(history) {
  const result = [], seen = new Set();
  for (const entry of Array.isArray(history) ? history : []) {
    if (!entry || typeof entry.path !== 'string' || !/\.md$/i.test(entry.path) ||
        !Number.isFinite(entry.ratio) || seen.has(entry.path)) continue;
    const mark = { path: entry.path, ratio: clamp(entry.ratio) };
    for (const key of ['line', 'part', 'chapter', 'within']) {
      if (Number.isSafeInteger(entry[key]) && entry[key] >= 0) mark[key] = entry[key];
    }
    if (Number.isFinite(entry.fraction)) mark.fraction = clamp(entry.fraction);
    seen.add(mark.path);
    result.push(mark);
    if (result.length === LIMIT) break;
  }
  return result;
}

function anchor(mark, lines, headings, line, fraction) {
  if (!Number.isInteger(line) || line < 0 || line >= lines.length) return mark;
  mark.line = line;
  mark.fraction = clamp(fraction || 0);
  if (lines[line].trim()) mark.part = hint(lines[line]);
  for (const heading of headings) {
    if (heading.position.start.line > line) break;
    mark.chapter = hint(heading.heading);
    mark.within = line - heading.position.start.line;
  }
  return mark;
}

function resolveLine(mark, lines, headings) {
  if (!Number.isInteger(mark.line)) return null;
  const nearest = mark.line - (mark.within || 0);
  let chapter, end = lines.length;
  for (const [index, heading] of headings.entries()) {
    const line = heading.position.start.line;
    if (hint(heading.heading) === mark.chapter &&
        (chapter === undefined || Math.abs(line - nearest) < Math.abs(chapter - nearest))) {
      chapter = line;
      end = headings[index + 1]?.position.start.line ?? lines.length;
    }
  }
  const expected = chapter === undefined ? mark.line : chapter + (mark.within || 0);
  if (mark.part !== undefined) {
    // Prefer the closest occurrence when a paragraph or image is repeated.
    for (let d = 0; d <= 1500; d++) {
      for (const i of [expected - d, expected + d]) {
        if (i >= (chapter ?? 0) && i < end && lines[i] && hint(lines[i]) === mark.part) return i;
      }
      if (expected - d <= 0 && expected + d >= lines.length - 1) break;
    }
  }
  if (chapter !== undefined) return chapter;
  return mark.part === undefined && expected < lines.length ? expected : null;
}

// Obsidian renders only a window of the document. Use the host's section map
// for visible paragraphs and images; ignore embedded notes and detached nodes.
function visibleBlock(plugin, view, scroller, line) {
  if (view.getMode() !== 'preview') return null;
  const top = scroller.getBoundingClientRect().top;
  for (const el of scroller.querySelectorAll(':scope > .markdown-preview-sizer > div')) {
    const box = el.getBoundingClientRect();
    if (!box.height || (line === undefined && (box.bottom <= top || box.top > top + scroller.clientHeight))) continue;
    const mapped = plugin.sections.get(el);
    if (mapped?.context.sourcePath !== view.file.path) continue;
    let info;
    try { info = mapped.context.getSectionInfo(el); } catch { continue; }
    if (!info) continue;
    // A spread is a single rendered callout. Keep the visible page, including
    // on a narrow screen where the two images are stacked vertically.
    if (info.lineEnd > info.lineStart && (line === undefined || (line >= info.lineStart && line <= info.lineEnd))) {
      const images = el.querySelectorAll('.callout[data-callout="comic-spread"] img');
      if (images.length) {
        const lines = info.text.split('\n');
        let page = 0;
        for (let i = info.lineStart; i <= info.lineEnd && page < images.length; i++) {
          if (!/^\s*>\s*!\[/.test(lines[i])) continue;
          const image = images[page++].getBoundingClientRect();
          if (image.height && (line === undefined ? image.bottom > top : line === i)) {
            return { line: i, top: image.top - top, height: image.height };
          }
        }
      }
    }
    if (line === undefined || info.lineStart === line) {
      return { line: info.lineStart, top: box.top - top, height: box.height };
    }
  }
  return null;
}

function capture(plugin, view, scroller) {
  const max = scroller.scrollHeight - scroller.clientHeight;
  const mark = { path: view.file.path, ratio: max > 0 ? clamp(scroller.scrollTop / max) : 0 };
  const block = visibleBlock(plugin, view, scroller);
  const scroll = block ? null : view.getEphemeralState?.()?.scroll;
  if (!block && !Number.isFinite(scroll)) return mark;
  const line = block ? block.line : Math.floor(scroll);
  const fraction = block ? -block.top / block.height : scroll - line;
  const headings = plugin.app.metadataCache.getFileCache(view.file)?.headings || [];
  return anchor(mark, sourceFor(view).split(/\r?\n/), headings, line, fraction);
}

function jump(plugin, view, line, fraction, ratio) {
  const scroller = scrollerFor(view);
  if (!scroller || !scroller.clientHeight) throw new Error('暂时无法恢复位置，请在笔记加载后重试。');
  // A note at 100% can grow new chapters. Prefer its original last page.
  if (line !== null && ratio !== 0) {
    const block = visibleBlock(plugin, view, scroller, line);
    if (block) {
      scroller.scrollTop += block.top + block.height * fraction;
      return;
    }
    if (Number.isFinite(view.getEphemeralState?.()?.scroll) && view.setEphemeralState) {
      view.setEphemeralState({ scroll: line + fraction });
      return;
    }
    if (view.getMode() !== 'preview') {
      const pos = { line, ch: 0 };
      view.editor.scrollIntoView({ from: pos, to: pos }, true);
      return;
    }
  }
  scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * ratio;
}

function registerReading(plugin) {
  const { workspace, vault, metadataCache } = plugin.app;
  const settings = plugin.settings;
  const t = (key, params) => plugin.t(key, params);
  const notice = key => new Notice(t(key));
  const returns = new WeakMap();
  const books = new WeakMap();
  const documents = new Set();
  let intent = null, pending = null, timer = null, previewing = null;
  settings.readingHistory = cleanHistory(settings.readingHistory);
  const find = path => settings.readingHistory.find(item => item.path === path);
  const label = entry => t('续读 {percent}%', { percent: Math.round(entry.ratio * 100) });
  const save = async () => {
    try { await plugin.saveData(settings); }
    catch { notice('未能保存阅读进度。'); }
  };

  function rememberReturn(view) {
    intent = null;
    if (pending) flush();
    const scroller = scrollerFor(view);
    if (view.file && scroller?.clientHeight) returns.set(view, capture(plugin, view, scroller));
  }

  function move(view, mark) {
    if (!plugin.active || view.file?.path !== mark.path || workspace.activeLeaf !== view.leaf) return;
    const lines = sourceFor(view).split(/\r?\n/);
    const headings = metadataCache.getFileCache(view.file)?.headings || [];
    const line = resolveLine(mark, lines, headings);
    const sameBlock = line !== null && mark.part !== undefined && hint(lines[line] || '') === mark.part;
    jump(plugin, view, line, sameBlock ? mark.fraction || 0 : 0, mark.ratio);
    if (mark.chapter !== undefined) syncBookChapter(view, line, mark.chapter);
  }

  async function resume(mark, book) {
    if (!settings.rememberProgress) return notice('请在墨读设置中开启「记住阅读进度」。');
    if (!mark) return notice('当前笔记还没有阅读进度。');
    const file = vault.getAbstractFileByPath(mark.path);
    if (!file || file.extension !== 'md') return notice('未找到原笔记。');
    const before = workspace.activeLeaf;
    let leaf = before?.view.file === file && before.view instanceof MarkdownView ? before
      : workspace.getLeavesOfType('markdown').find(item => item.view.file === file);
    if (!leaf) {
      leaf = workspace.getLeaf('tab');
      await leaf.openFile(file);
    } else if (leaf !== workspace.activeLeaf) {
      await workspace.revealLeaf(leaf);
      if (plugin.active && workspace.activeLeaf === before && leaf.view.file === file) workspace.setActiveLeaf(leaf, { focus: true });
    }
    if (!plugin.active || !settings.rememberProgress || workspace.activeLeaf !== leaf || leaf.view.file !== file) return;
    rememberReturn(leaf.view);
    move(leaf.view, mark);
    if (book) books.set(leaf, book);
  }

  function run(action) {
    return Promise.resolve().then(action).catch(error => notice(error.message || '暂时无法恢复位置，请在笔记加载后重试。'));
  }

  function matchesSection(file, mark, sections) {
    if (!sections.length) return true;
    if (sections.some(part => !part) || mark.chapter !== hint(sections.at(-1))) return false;
    if (sections.length === 1) return true;
    // Only match a nested link if its unique heading trail still ends at the
    // recorded heading. No extra heading text is stored in reading history.
    const line = mark.line - mark.within;
    if (!Number.isInteger(line)) return false;
    const trail = [];
    let found;
    for (const heading of metadataCache.getFileCache(file)?.headings || []) {
      if (!Number.isInteger(heading.level)) return false;
      while (trail.length && trail.at(-1).level >= heading.level) trail.pop();
      trail.push(heading);
      if (!sections.every((part, i) => trail[trail.length - sections.length + i]?.heading === part)) continue;
      if (found !== undefined) return false;
      found = heading.position.start.line;
    }
    return found === line;
  }

  function isBookIndex(sourcePath) {
    const classes = metadataCache.getCache?.(sourcePath)?.frontmatter?.cssclasses;
    return [].concat(classes || []).includes('inkstone-book-index');
  }

  // Only the explicit list the reader entered determines order. Never infer it from filenames.
  function bookAt(link, source) {
    const list = link.closest('ol');
    if (!list || !source || list.closest('.markdown-embed') ||
        !(isBookIndex(source.path) || list.closest('.callout[data-callout="comic-chapters"]'))) return;
    const chapters = [], seen = new Set();
    let at = -1;
    for (const row of list.children) {
      const links = row.querySelectorAll('a.internal-link');
      if (links.length !== 1) return;
      const anchor = links[0];
      const href = anchor.getAttribute('data-href') || '';
      const [target, ...sections] = href.split('#');
      const file = target && metadataCache.getFirstLinkpathDest(target, source.path);
      if (file?.extension !== 'md' || file === source) return;
      const key = JSON.stringify([file.path, ...sections]);
      if (seen.has(key)) return;
      seen.add(key);
      if (anchor === link) at = chapters.length;
      chapters.push({ href, file, title: anchor.textContent.trim() || href });
    }
    if (at >= 0 && chapters.length > 1) return { source, path: source.path, mtime: source.stat.mtime, chapters, at };
  }

  // Use explicit destinations, not scroll offsets from a still-loading chapter.
  function syncBookChapter(view, line, savedHeading) {
    const book = books.get(view.leaf);
    if (!book || !Number.isInteger(line) || book.chapters[book.at].file !== view.file) return;
    const candidates = book.chapters.filter(chapter => chapter.file === view.file);
    if (candidates.length < 2) return;
    const headings = metadataCache.getFileCache(view.file)?.headings || [];
    const heading = headings.findLast(h => h.position.start.line <= line);
    if (!heading) return;
    if (savedHeading === undefined ? heading.position.start.line !== line : hint(heading.heading) !== savedHeading) return;
    const matches = candidates.filter(({href}) => {
      const sections = href.split('#').slice(1);
      if (sections.at(-1) !== heading.heading) return false;
      if (sections.length === 1) return headings.filter(h => h.heading === heading.heading).length === 1;
      return matchesSection(view.file, { chapter: hint(heading.heading), line: heading.position.start.line, within: 0 }, sections);
    });
    if (matches.length === 1) books.set(view.leaf, { ...book, at: book.chapters.indexOf(matches[0]) });
  }

  function addChapterLinks(menu, view) {
    const { leaf } = view;
    const book = books.get(leaf);
    if (!book) return;
    const { source, path, mtime, chapters, at } = book;
    const current = () => plugin.active && books.get(leaf) === book && workspace.activeLeaf === leaf &&
      leaf.view.file === chapters[at].file && vault.getAbstractFileByPath(path) === source && source.stat.mtime === mtime;
    if (!current()) return;
    const add = (label, action) => menu.addItem(item => item.setTitle(label).onClick(() => run(() => {
      if (current()) return action();
    })));
    function chapter(label, index) {
      const next = chapters[index];
      if (!next) return;
      add(t(label, { title: next.title }), async () => {
        if (metadataCache.getFirstLinkpathDest(next.href.split('#')[0], path) !== next.file) return;
        await workspace.openLinkText(next.href, path, false);
        if (plugin.active && leaf.view.file === next.file) books.set(leaf, { ...book, at: index });
      });
    }
    chapter('上一章 · {title}', at - 1);
    add(t('返回目录'), () => leaf.openFile(source));
    chapter('下一章 · {title}', at + 1);
  }

  function resumeButton(link, entry, sourcePath, title) {
    const button = link.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'inkstone-reading-resume';
    button.textContent = title ? t('继续阅读 · {title} · 本文 {percent}%', { title, percent: Math.round(entry.ratio * 100) }) : label(entry);
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (find(entry.path) === entry) return run(() => resume(entry, bookAt(link, vault.getAbstractFileByPath(sourcePath))));
    });
    return button;
  }

  function drawLinks(element, sourcePath) {
    if (!settings.rememberProgress || !settings.readingHistory.length) return;
    const index = isBookIndex(sourcePath);
    const latest = new Map();
    const selector = '.callout[data-callout="comic"] a.internal-link, .callout[data-callout="comic-chapters"] a.internal-link';
    for (const link of element.querySelectorAll(selector + (index ? ', li a.internal-link' : ''))) {
      const [target, ...sections] = (link.getAttribute('data-href') || '').split('#');
      if (!target || link.closest('.markdown-embed') || link.nextElementSibling?.classList.contains('inkstone-reading-resume')) continue;
      const file = metadataCache.getFirstLinkpathDest(target, sourcePath);
      const entry = find(file?.path);
      if (!entry || !matchesSection(file, entry, sections)) continue;
      link.after(resumeButton(link, entry, sourcePath));
      const list = link.closest('ol');
      if (!list || !(index || list.closest('.callout[data-callout="comic-chapters"]'))) continue;
      if (sections.length === 1 && metadataCache.getFileCache(file)?.headings?.filter(h => h.heading === sections[0]).length !== 1) continue;
      const rank = settings.readingHistory.indexOf(entry);
      if (!latest.has(list) || rank < latest.get(list).rank) latest.set(list, { link, entry, rank });
    }
    for (const [list, { link, entry }] of latest) {
      if (!list.previousElementSibling?.classList.contains('inkstone-reading-resume')) {
        list.before(resumeButton(link, entry, sourcePath, link.textContent.trim() || entry.path));
      }
    }
  }

  function refreshLinks() {
    for (const doc of documents) {
      for (const button of doc.querySelectorAll('.inkstone-reading-resume')) button.remove();
    }
    if (!settings.rememberProgress || !settings.readingHistory.length) return;
    for (const { view } of workspace.getLeavesOfType('markdown')) {
      if (view.file && view.getMode?.() === 'preview') drawLinks(view.contentEl, view.file.path);
    }
  }

  function cancelPending() {
    clearTimeout(timer);
    pending = null;
    intent = null;
  }

  function flush() {
    clearTimeout(timer);
    if (!pending || !settings.rememberProgress || !plugin.active) return;
    const { view, path, scroller, ratio, top } = pending;
    pending = null;
    const mark = view.file?.path === path && scroller.clientHeight && scroller.scrollTop === top && scroller === scrollerFor(view)
      ? capture(plugin, view, scroller) : { path, ratio };
    settings.readingHistory = [mark, ...settings.readingHistory.filter(row => row.path !== path)].slice(0, LIMIT);
    refreshLinks();
    void save();
  }

  function recordPage(view) {
    if (!settings.rememberProgress || !view?.file || view === previewing) return;
    const scroller = scrollerFor(view);
    if (!scroller?.clientHeight || scroller.scrollHeight <= scroller.clientHeight) return;
    if (pending && pending.path !== view.file.path) flush();
    const ratio = clamp(scroller.scrollTop / (scroller.scrollHeight - scroller.clientHeight));
    pending = { view, path: view.file.path, scroller, ratio, top: scroller.scrollTop };
    clearTimeout(timer);
    timer = setTimeout(flush, 600);
  }

  function bind(doc) {
    if (documents.has(doc)) return;
    documents.add(doc);
    plugin.registerDomEvent(doc, 'click', event => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented) return;
      const link = event.target.closest?.('li a.internal-link');
      const view = workspace.activeLeaf?.view;
      if (!link || view?.getMode?.() !== 'preview' || !view.contentEl.contains(link)) return;
      const book = bookAt(link, view.file);
      if (book) books.set(view.leaf, book);
    }, true);
    // Native link jumps and automatic layout scrolls never start a recording.
    const arm = event => {
      if (!settings.rememberProgress) return;
      if (event.type === 'pointerdown') intent = null;
      const view = workspace.getActiveViewOfType(MarkdownView);
      if (!view?.file || view === previewing || view.containerEl.ownerDocument !== doc) return;
      const scroller = scrollerFor(view);
      if (!scroller || (event.type === 'pointerdown' && event.target !== scroller)) return;
      if (event.type !== 'keydown' && !scroller.contains(event.target)) return;
      intent = { view, path: view.file.path, scroller, until: Date.now() + 1200 };
    };
    for (const name of ['wheel', 'touchmove', 'pointerdown']) {
      plugin.registerDomEvent(doc, name, arm, { capture: true, passive: true });
    }
    plugin.registerDomEvent(doc, 'keydown', event => {
      if (!settings.rememberProgress) return;
      if (event.key === 'Enter') intent = null;
      if (event.defaultPrevented || event.isComposing || doc.querySelector('.modal-container, .menu, .inkstone-selection-toolbar')) return;
      if ([' ', 'PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) arm(event);
    });
    plugin.registerDomEvent(doc, 'scroll', event => {
      if (intent && intent.scroller === event.target && intent.path === intent.view.file?.path &&
          intent.until >= Date.now() && workspace.activeLeaf === intent.view.leaf) recordPage(intent.view);
    }, { capture: true, passive: true });
  }

  class RecentModal extends Modal {
    onOpen() {
      plugin.modals.add(this);
      this.titleEl.setText(t('最近阅读'));
      this.contentEl.classList.add('inkstone-recent-reading');
      if (!settings.readingHistory.length) this.contentEl.createEl('p', { text: t('滚动阅读或翻页后，进度会保存在这里。') });
      for (const item of settings.readingHistory) {
        const row = this.contentEl.createDiv({ cls: 'inkstone-recent-entry' });
        const open = row.createEl('button', { text: item.path.replace(/\.md$/i, '') + ' · ' + label(item), attr: { type: 'button' } });
        open.addEventListener('click', () => { this.close(); void run(() => resume(find(item.path))); });
        const remove = row.createEl('button', { text: '×', attr: { type: 'button', 'aria-label': t('从最近阅读移除 {path}', { path: item.path }) } });
        remove.addEventListener('click', () => {
          removePath(item.path);
          const next = row.nextElementSibling || row.previousElementSibling;
          row.remove();
          if (next) next.querySelector('button').focus(); else this.close();
        });
      }
    }
    onClose() { plugin.modals.delete(this); }
  }

  function removePath(path) {
    if (pending?.path === path || pending?.path.startsWith(path + '/')) cancelPending();
    const items = settings.readingHistory;
    settings.readingHistory = items.filter(item => item.path !== path && !item.path.startsWith(path + '/'));
    if (settings.readingHistory.length !== items.length) { refreshLinks(); void save(); }
  }

  const resumeCurrent = () => run(() => resume(find(plugin.currentView().file.path)));
  const returnToReading = () => run(() => {
    const view = plugin.currentView();
    const mark = returns.get(view);
    if (mark?.path !== view.file.path) return notice('当前笔记没有可返回的位置。');
    if (workspace.activeLeaf !== view.leaf) workspace.setActiveLeaf(view.leaf, { focus: true });
    intent = null;
    if (pending) flush();
    move(view, mark);
    returns.delete(view);
  });
  for (const [id, name, action] of [
    ['resume-reading', '墨读：从上次位置续读', resumeCurrent],
    ['recent-reading', '墨读：最近阅读', () => run(() => {
      if (!settings.rememberProgress) return notice('请在墨读设置中开启「记住阅读进度」。');
      flush();
      new RecentModal(plugin.app).open();
    })],
    ['return-to-reading', '墨读：返回阅读位置', returnToReading],
  ]) plugin.addLocalizedCommand({ id, name, callback: action });

  bind(document);
  plugin.registerEvent(workspace.on('window-open', (_window, win) => bind(win.document)));
  plugin.registerEvent(workspace.on('window-close', (_window, win) => {
    documents.delete(win.document);
  }));
  for (const name of ['active-leaf-change', 'file-open']) plugin.registerEvent(workspace.on(name, () => {
    intent = null;
    const leaf = workspace.activeLeaf, book = books.get(leaf);
    if (book && leaf.view.file !== book.chapters[book.at].file) books.delete(leaf);
    if (pending && (pending.view.leaf !== workspace.activeLeaf || pending.path !== pending.view.file?.path)) flush();
  }));
  plugin.registerEvent(vault.on('delete', file => removePath(file.path)));
  plugin.registerEvent(vault.on('rename', (file, old) => {
    if (pending) flush();
    let changed = false;
    for (const item of settings.readingHistory) {
      if (item.path !== old && !item.path.startsWith(old + '/')) continue;
      item.path = file.path + item.path.slice(old.length);
      changed = true;
    }
    if (changed) { settings.readingHistory = cleanHistory(settings.readingHistory); refreshLinks(); void save(); }
  }));
  plugin.registerMarkdownPostProcessor((el, ctx) => drawLinks(el, ctx.sourcePath));
  workspace.onLayoutReady(() => { if (plugin.active) refreshLinks(); });
  plugin.register(() => {
    cancelPending();
    for (const doc of documents) for (const button of doc.querySelectorAll('.inkstone-reading-resume')) button.remove();
    documents.clear();
  });

  return {
    rememberReturn, recordPage, resumeCurrent, returnToReading, addChapterLinks, refreshLinks,
    canReturn: view => returns.get(view)?.path === view.file.path,
    canResume: view => settings.rememberProgress && !!find(view.file.path),
    jumpToChapter(view, line, ratio) {
      rememberReturn(view);
      jump(plugin, view, line, 0, ratio);
      syncBookChapter(view, line);
    },
    currentLine(view) {
      const scroller = scrollerFor(view);
      return scroller?.clientHeight ? capture(plugin, view, scroller).line : undefined;
    },
    beginLayoutPreview(view) {
      if (pending?.view === view) flush();
      intent = null;
      previewing = view;
      const { file } = view;
      const scroller = scrollerFor(view);
      const top = scroller?.scrollTop;
      return () => {
        previewing = null;
        if (view.file === file && scroller?.isConnected) scroller.scrollTop = top;
      };
    },
    async setEnabled(enabled) {
      cancelPending();
      settings.rememberProgress = Boolean(enabled);
      refreshLinks();
      await save();
    },
    async clearHistory() {
      cancelPending();
      settings.readingHistory = [];
      refreshLinks();
      await save();
    },
  };
}

module.exports = { registerReading, messages };
