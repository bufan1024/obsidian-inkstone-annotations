'use strict';

const { FuzzySuggestModal, Notice } = require('obsidian');

const messages = {
  '墨读：章节与标注分布': 'Inkstone: Chapters and annotation counts',
  '搜索章节 · 数字为本节标注数': 'Search chapters · Counts are per section',
  '开头': 'Beginning',
  '当前': 'Current',
  '仅看有标注': 'Only sections with annotations',
  '{heading} · {count} 条': '{heading} · {count} marks',
  '笔记已变化，请重新打开章节列表。': 'The note changed. Reopen the chapter list.',
};

function chapterRows(headings, records, startLabel) {
  const parents = [], counts = new Map();
  for (const {heading} of headings) counts.set(heading, (counts.get(heading) || 0) + 1);
  const rows = headings.map(item => {
    while (parents.length && parents.at(-1).level >= item.level) parents.pop();
    parents.push(item);
    const title = counts.get(item.heading) > 1 ? parents.map(h => h.heading).join(' › ') : item.heading;
    return {title, depth: parents.length - 1, line: item.position.start.line, offset: item.position.start.offset, count: 0};
  });
  if (!rows.length || rows[0].offset > 0) rows.unshift({ title: startLabel, line: 0, offset: 0, count: 0 });
  let index = 0;
  for (const record of records) {
    while (index + 1 < rows.length && rows[index + 1].offset <= record.from) index++;
    rows[index].count++;
  }
  return rows;
}

function registerChapters(plugin) {
  const { workspace } = plugin.app;
  const t = (source, params) => plugin.t(source, params);
  const notice = source => new Notice(t(source));

  function chapters() {
    const context = plugin.getAnnotationContext();
    if (!context) return notice('请先打开一篇 Markdown 笔记。');
    const { view, records, snapshot } = context;
    if (workspace.activeLeaf !== view.leaf) workspace.setActiveLeaf(view.leaf, { focus: true });
    const headings = plugin.headingsFor(view.file, snapshot);
    const rows = chapterRows(headings, records, t('开头'));
    const line = plugin.reading.currentLine(view);
    const current = rows.findLast(row => row.line <= line);
    class Chapters extends FuzzySuggestModal {
      onOpen() {
        super.onOpen();
        if (!this.resultContainerEl || !rows.some(row => row.count) || rows.every(row => row.count)) return;
        const doc = this.inputEl.ownerDocument;
        const label = doc.createElement('label');
        label.className = 'inkstone-chapter-filter';
        const input = label.createEl('input', {type:'checkbox'});
        label.createSpan({text:t('仅看有标注')});
        this.resultContainerEl.before(label);
        input.addEventListener('change', event => {
          this.markedOnly = event.target.checked;
          this.inputEl.dispatchEvent(new doc.defaultView.Event('input', { bubbles:true }));
        });
      }
      getItems() { return this.markedOnly ? rows.filter(item => item.count) : rows; }
      getItemText(item) { return t('{heading} · {count} 条', { heading: item.title, count: item.count }); }
      renderSuggestion(match, el) {
        super.renderSuggestion(match, el);
        if (match.item.depth) el.prepend('\u2002'.repeat(match.item.depth));
        if (match.item === current) {
          el.setAttribute('aria-current', 'location');
          el.createEl('strong', {text: ' · ' + t('当前')});
        }
      }
      onChooseItem(item) {
        if (!plugin.active || workspace.activeLeaf !== view.leaf || view.file?.path !== context.filePath || plugin.getAnnotationContext()?.snapshot !== snapshot) {
          return notice('笔记已变化，请重新打开章节列表。');
        }
        try { plugin.reading.jumpToChapter(view, item.line, item.offset / Math.max(1, snapshot.length)); }
        catch (error) { notice(error.message); }
      }
      onClose() { plugin.modals.delete(this); super.onClose(); }
    }
    const modal = new Chapters(plugin.app);
    modal.setPlaceholder(t('搜索章节 · 数字为本节标注数'));
    plugin.modals.add(modal);
    modal.open();
  }

  plugin.showReadingChapters = chapters;
  plugin.addLocalizedCommand({ id: 'reading-chapters', name: '墨读：章节与标注分布', callback: chapters });
}

module.exports = { registerChapters, messages };
