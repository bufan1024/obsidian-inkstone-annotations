'use strict';

const messages = {
  '墨读：跨笔记回顾': 'Inkstone: Review across notes',
  '回顾墨读标注': 'Review Inkstone annotations',
  '跨笔记回顾': 'Review across notes',
  '选择要回顾的笔记或文件夹': 'Choose a note or folder to review',
  '搜索笔记路径、摘录或想法': 'Search note paths, excerpts or thoughts',
  '正在读取 {done} / {total} 篇笔记': 'Reading {done} of {total} notes',
  '{files} 篇笔记 · {count} 条标注': '{files} notes · {count} annotations',
  '加载更多': 'Load more',
  '导出专题（{count}）': 'Export collection ({count})',
  '墨读专题摘录': 'Inkstone collection',
  '选择的笔记中没有标注。': 'No annotations found in the selected notes.',
  '无法读取笔记 {path}。': 'Could not read {path}.',
  '关闭': 'Close',
};

// Keep only matching notes for the lifetime of this modal. Yield even when all
// reads are cache hits so Escape and the cancel button can interrupt a scan.
async function scanNotes(plugin, selected, isOpen, progress) {
  const { snapshotFor, checkFile } = annotationLinked;
  const files = plugin.selectedMarkdownFiles(selected);
  const sources = [];
  let start = Date.now();
  progress(0, files.length);
  for (const [index, file] of files.entries()) {
    if (!isOpen()) return [];
    const filePath = file.path;
    let snapshot;
    try { snapshot = await snapshotFor(plugin, file); }
    catch { throw new Error(plugin.t('无法读取笔记 {path}。', {path: filePath})); }
    if (!isOpen()) return [];
    checkFile(plugin, file, filePath, '来源笔记已变化，请重新回顾。');
    const records = plugin.recordsFor(snapshot, filePath);
    if (records.length) sources.push({file, filePath, snapshot, records});
    if (Date.now() - start >= 32) {
      progress(index + 1, files.length);
      await new Promise(resolve => setTimeout(resolve, 0));
      start = Date.now();
    }
  }
  return sources;
}

function registerReview(plugin) {
  const { button, checkSource } = annotationLinked;
  const { Modal, Notice } = require('obsidian');
  const { app } = plugin;
  const t = (source, params) => plugin.t(source, params);
  const notice = error => new Notice(t(error.message || '未能操作标注，请重新打开当前笔记。'));
  const opened = modal => plugin.active && plugin.modals.has(modal);
  const excerpt = (context, records, path, at = new Date().toISOString()) =>
    plugin.excerptLines(context.file, context.snapshot, path, at, records).join('\n');

  class Review extends Modal {
    constructor(selected) { super(app); this.selected = selected; }
    onClose() { plugin.modals.delete(this); this.contentEl.empty(); }
    async onOpen() {
      plugin.modals.add(this);
      this.modalEl.addClass('inkstone-review');
      this.contentEl.createEl('h2', {text: t('跨笔记回顾')});
      const body = this.contentEl.createDiv();
      const status = body.createEl('p', {attr: {'role': 'status'}});
      button(body, t('取消'), () => this.close());
      try {
        const sources = await scanNotes(plugin, this.selected, () => opened(this), (done, total) => {
          status.textContent = t('正在读取 {done} / {total} 篇笔记', {done, total});
        });
        if (!opened(this)) return;
        body.empty();
        if (sources.length) this.showResults(body, sources);
        else {
          body.createEl('p', {text: t('选择的笔记中没有标注。')});
          button(body, t('关闭'), () => this.close());
        }
      } catch (error) { if (opened(this)) { this.close(); notice(error); } }
    }

    async checkSource(context) {
      await checkSource(plugin, context);
      if (!opened(this)) throw new Error('来源笔记已变化，请重新回顾。');
    }

    async copy(anchor, context, records, plain) {
      await this.checkSource(context);
      const text = plain ? records.map(r => [r.text, r.note].filter(Boolean).join('\n')).join('\n\n') : excerpt(context, records, '');
      await anchor.ownerDocument.defaultView.navigator.clipboard.writeText(text);
      new Notice(t('已复制到剪贴板。'));
    }

    async locate(context, record) {
      try {
        await this.checkSource(context);
        this.close();
        const leaves = app.workspace.getLeavesOfType('markdown').filter(item =>
          item.view.file === context.file && typeof item.view.getMode === 'function');
        const leaf = leaves.find(item => item.view.getMode() !== 'preview') || leaves[0] || app.workspace.getLeaf('tab');
        const before = app.workspace.activeLeaf;
        if (leaf.view.file !== context.file) await leaf.openFile(context.file);
        else if (app.workspace.revealLeaf) await app.workspace.revealLeaf(leaf);
        if (!plugin.active || leaf.view.file !== context.file ||
            (app.workspace.activeLeaf !== before && app.workspace.activeLeaf !== leaf)) return;
        app.workspace.setActiveLeaf(leaf, {focus: true});
        const current = plugin.getAnnotationContext();
        if (current?.filePath !== context.filePath || current.snapshot !== context.snapshot) throw new Error('来源笔记已变化，请重新回顾。');
        await plugin.revealAnnotation(record.from, current);
      } catch (error) { notice(error); }
    }

    async exportTopic(matches) {
      const path = plugin.uniqueExcerptPath(t('墨读专题摘录'));
      const at = new Date().toISOString();
      const sections = [];
      let count = 0;
      for (const {source, records} of matches) {
        await checkSource(plugin, source);
        if (!opened(this)) return;
        sections.push(excerpt(source, records, path, at));
        count += records.length;
      }
      if (!count) return;
      const file = await app.vault.create(path, sections.join('\n---\n\n'));
      if (!opened(this)) return;
      plugin.lastExport = { path, sourcePath: matches.length === 1 ? matches[0].source.filePath : null, count };
      this.close();
      await app.workspace.getLeaf('tab').openFile(file);
    }

    showResults(body, sources) {
      const filters = body.createDiv({cls: 'inkstone-review-filters'});
      const placeholder = t('搜索笔记路径、摘录或想法');
      const search = filters.createEl('input', {attr: {type: 'search', placeholder, 'aria-label': placeholder}});
      const style = filters.createEl('select', {attr: {'aria-label': t('筛选标注颜色')}});
      for (const [value, label] of annotationViews.FILTERS) {
        if (value === 'native' && !sources.some(s => s.records.some(record => record.native))) continue;
        const text = ['all', 'native', 'underline'].includes(value) ? t(label) : plugin.annotationLabel({kind: 'highlight', color: value});
        style.createEl('option', {text, attr: {value}});
      }
      const label = filters.createEl('label');
      const thoughts = label.createEl('input', {attr: {type: 'checkbox'}});
      label.createEl('span', {text: t('仅有想法')});
      const summary = body.createDiv({cls: 'inkstone-review-summary'});
      const status = summary.createEl('span', {attr: {role: 'status'}});
      let matches = [];
      const save = button(summary, '', async () => {
        if (save.disabled) return;
        save.disabled = search.disabled = style.disabled = thoughts.disabled = true;
        try { await this.exportTopic(matches); }
        catch (error) { notice(error); }
        finally { save.disabled = search.disabled = style.disabled = thoughts.disabled = false; }
      });
      const list = body.createDiv({cls: 'inkstone-review-list'});
      const show = () => {
        matches = [];
        let count = 0;
        for (const source of sources) {
          const records = annotationViews.filterRecords(source.records, style.value, search.value, thoughts.checked, source.filePath).map(item => item.record);
          if (records.length) { matches.push({source, records}); count += records.length; }
        }
        status.textContent = t('{files} 篇笔记 · {count} 条标注', {files: matches.length, count});
        save.textContent = t('导出专题（{count}）', {count});
        save.disabled = !count;
        list.empty();
        list.scrollTop = 0;
        if (!count) list.createEl('p', {text: t('没有符合搜索或筛选条件的标注。')});
        let group = 0, index = 0;
        const more = () => {
          let left = 50;
          while (group < matches.length && left-- > 0) {
            const {source, records} = matches[group];
            if (index === 0) list.createEl('h3', {text: source.filePath, cls: 'inkstone-review-path'});
            const record = records[index++];
            const item = list.createEl('article');
            const row = item.createDiv({cls: 'inkstone-review-summary'});
            row.createEl('span', {text: record.native ? t('原生高亮（只读）') : plugin.annotationLabel(record)});
            button(row, t('定位原文'), () => this.locate(source, record));
            const extra = button(row, '⋯', () => plugin.showExcerptActions(extra, {...source, review: this}, [record], true));
            extra.setAttribute('aria-label', t('复制摘录及更多操作'));
            extra.setAttribute('aria-haspopup', 'menu');
            item.createEl('blockquote', {text: record.text});
            if (record.note) item.createEl('p', {text: record.note});
            if (index === records.length) { group++; index = 0; }
          }
          if (group < matches.length) {
            const next = button(list, t('加载更多'), () => { next.remove(); more(); });
          }
        };
        more();
      };
      search.addEventListener('input', show);
      style.addEventListener('change', show);
      thoughts.addEventListener('change', show);
      show();
      search.focus();
    }
  }

  plugin.reviewAnnotations = selected => {
    if (selected) new Review(selected).open();
    else plugin.pickReviewSource(file => plugin.reviewAnnotations([file]));
  };
  plugin.addCommand({id: 'review-annotations', name: t('墨读：跨笔记回顾'), callback: () => plugin.reviewAnnotations()});
  for (const event of ['file-menu', 'files-menu']) plugin.registerEvent(app.workspace.on(event, (menu, selected) => {
    const files = Array.isArray(selected) ? selected : [selected];
    if (files.some(file => file?.extension === 'md' || Array.isArray(file?.children))) {
      menu.addItem(item => item.setTitle(t('回顾墨读标注')).setIcon('library').onClick(() => plugin.reviewAnnotations(files)));
    }
  }));
}

module.exports = { registerReview, messages, scanNotes };
