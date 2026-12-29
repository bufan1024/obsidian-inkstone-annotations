'use strict';

const VIEW_TYPE = 'inkstone-annotations-list';
const FILTERS = [['all', '全部标注'], ['yellow', '黄色高亮'], ['green', '绿色高亮'], ['blue', '蓝色高亮'], ['rose', '粉色高亮'], ['underline', '下划线'], ['native', '原生高亮']];
const messages = {
  '复制 Markdown（{count}）': 'Copy Markdown ({count})',
  '复制纯文本（{count}）': 'Copy plain text ({count})',
  '复制原文链接': 'Copy source link',
  '已复制到剪贴板。': 'Copied to clipboard.',
  '原生高亮': 'Native highlights',
  '原生高亮（只读）': 'Native highlight (read-only)',
  '尚未写想法': 'Without thoughts',
  '导出筛选结果（{count}）': 'Export matches ({count})',
  '导出全部（{count}）': 'Export all ({count})',
  '复制摘录及更多操作': 'Copy excerpts and more',
  '第 {ordinal} 条标注的更多操作': 'More actions for annotation {ordinal}',
  '正文开头': 'Before the first heading',
  '已导出 {count} 条标注。': 'Exported {count} annotations.',
  '返回原笔记': 'Return to source note',
};

function filterRecords(records, filter, query, thoughtsOnly, path = '') {
  const search = query.trim().toLocaleLowerCase();
  const matchFile = !search || path.toLocaleLowerCase().includes(search);
  const filtered = [];
  for (const [index, record] of records.entries()) {
    if (filter !== 'all' && filter !== (record.native ? 'native' : record.kind === 'underline' ? 'underline' : record.color)) continue;
    // Keep the existing booleans for saved and restored filters.
    if (thoughtsOnly && Boolean(record.note?.trim()) !== (thoughtsOnly === true)) continue;
    if (!matchFile && ![record.text, record.note].some(value => value?.toLocaleLowerCase().includes(search))) continue;
    filtered.push({ record, ordinal: index + 1 });
  }
  return filtered;
}

// Both inputs follow source order. Keep duplicate headings separate by offset.
function groupByHeading(filtered, headings) {
  const groups = [];
  const ancestors = [];
  let next = 0;
  for (const item of filtered) {
    while (next < headings.length && headings[next].position.start.offset <= item.record.from) {
      const heading = headings[next++];
      while (ancestors.length && ancestors.at(-1).level >= heading.level) ancestors.pop();
      ancestors.push(heading);
    }
    if (groups.at(-1)?.index !== next) groups.push({ index: next, title: ancestors.map(h => h.heading).join(' › '), items: [] });
    groups.at(-1).items.push(item);
  }
  return groups;
}

function add(parent, tag, text, className) {
  const element = parent.ownerDocument.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function createSidebarClass(plugin) {
  const { ItemView, Notice } = require('obsidian');
  const t = (source, params = {}) => typeof plugin.t === 'function'
    ? plugin.t(source, params)
    : source.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(params, name) ? String(params[name]) : match);
  const annotationLabel = record => typeof plugin.annotationLabel === 'function' ? plugin.annotationLabel(record)
    : t(record.kind === 'underline' ? '下划线' : FILTERS.find(([value]) => value === record.color)?.[1] || '高亮');
  return class AnnotationSidebar extends ItemView {
    constructor(leaf) {
      super(leaf);
      this.filter = 'all';
      this.query = '';
      this.thoughtsOnly = false;
      this.events = [];
      this.opened = false;
      this.nonMarkdownActive = false;
      this.controls = null;
      this.listEl = null;
      this.renderedContext = null;
      this.renderedFilePath = null;
      this.renderedFilter = null;
      this.renderedLabels = null;
      this.collapsed = new Set();
      this.headings = null;
      this.matches = [];
    }

    getViewType() { return VIEW_TYPE; }
    getDisplayText() { return t('当前笔记标注'); }
    getIcon() { return 'highlighter'; }

    async onOpen() {
      this.detachEvents();
      this.opened = true;
      const activeType = this.app.workspace.activeLeaf?.view?.getViewType?.();
      this.nonMarkdownActive = Boolean(activeType && activeType !== 'markdown' && activeType !== VIEW_TYPE);
      this.contentEl.classList.add('inkstone-annotation-sidebar');
      this.listen(this.app.workspace, 'active-leaf-change', leaf => {
        const type = leaf?.view?.getViewType?.();
        if (type === VIEW_TYPE) return;
        if (type) this.nonMarkdownActive = type !== 'markdown';
        if (leaf === null) this.nonMarkdownActive = true;
        this.render();
      });
      this.listen(this.app.workspace, 'editor-change', () => this.render());
      this.listen(this.app.vault, 'modify', file => {
        if (plugin.getAnnotationContext()?.filePath === file.path) this.render();
      });
      if (this.app.metadataCache?.on) this.listen(this.app.metadataCache, 'changed', file => {
        if (file.path === this.renderedFilePath && this.headings) {
          const headings = plugin.headingsFor(file, this.renderedContext.snapshot);
          if (headings.length === this.headings.length && headings.every((heading, index) => {
            const old = this.headings[index];
            return old.heading === heading.heading && old.level === heading.level && old.position.start.offset === heading.position.start.offset;
          })) return;
          this.headings = headings;
          this.renderedLabels = null;
          this.render();
        }
      });
      this.render();
    }

    listen(emitter, event, callback) {
      this.events.push({ emitter, ref: emitter.on(event, callback) });
    }

    detachEvents() {
      for (const { emitter, ref } of this.events) emitter.offref(ref);
      this.events = [];
    }

    async onClose() {
      this.opened = false;
      this.detachEvents();
      this.contentEl.replaceChildren();
      this.contentEl.classList.remove('inkstone-annotation-sidebar');
      this.controls = null;
      this.listEl = null;
      this.renderedContext = null;
      this.renderedFilePath = null;
      this.renderedFilter = null;
      this.renderedLabels = null;
      this.headings = null;
      this.matches = [];
      this.collapsed.clear();
      this.resetFilters();
    }

    async perform(action) {
      try { await action(); }
      catch (error) { new Notice(t(error.message || '未能操作标注，请重新打开当前笔记。')); }
    }

    resetFilters() {
      this.filter = 'all';
      this.query = '';
      this.thoughtsOnly = false;
    }

    labels() {
      return {
        title: t('当前笔记标注'),
        search: t('搜索摘录和想法'),
        searchPlaceholder: t('搜索摘录或想法'),
        color: t('筛选标注颜色'),
        thoughts: t('仅有想法'),
        missing: t('尚未写想法'),
        clear: t('清空筛选'),
        exportAll: t('导出全部'),
        thought: t('想法'),
        actions: ['定位原文', '编辑'].map(title => t(title)),
        styles: FILTERS.map(([value, label]) => value === 'all' || value === 'native' ? t(label) : annotationLabel({ kind: value === 'underline' ? 'underline' : 'highlight', color: value === 'underline' ? null : value })),
      };
    }

    createLayout() {
      const content = this.contentEl;
      content.replaceChildren();
      const header = add(content, 'header', undefined, 'inkstone-annotation-sidebar-header');
      const heading = add(header, 'div', undefined, 'inkstone-annotation-sidebar-heading');
      const title = add(heading, 'h2');
      const status = add(heading, 'p', undefined, 'inkstone-annotation-sidebar-count');
      status.setAttribute('aria-live', 'polite');
      const source = add(header, 'div', undefined, 'inkstone-annotation-sidebar-source');
      const sourceName = add(source, 'p', undefined, 'inkstone-annotation-sidebar-source-name');
      const sourceFolder = add(source, 'p', undefined, 'inkstone-annotation-sidebar-source-folder');
      const toolbar = add(header, 'div', undefined, 'inkstone-annotation-sidebar-toolbar');
      const search = add(toolbar, 'input', undefined, 'inkstone-annotation-sidebar-search');
      search.type = 'search';
      search.addEventListener('input', () => { this.query = search.value; this.render(); });
      const filter = add(toolbar, 'select');
      for (const [value] of FILTERS) {
        const option = add(filter, 'option');
        option.value = value;
      }
      filter.addEventListener('change', () => { this.filter = filter.value; this.render(); });
      const exports = add(toolbar, 'div', undefined, 'inkstone-sidebar-export');
      const exportButton = add(exports, 'button');
      exportButton.setAttribute('type', 'button');
      exportButton.addEventListener('click', () => this.perform(() => plugin.exportAnnotations(this.renderedContext, this.matches)));
      const more = add(exports, 'button', '⋯', 'inkstone-excerpt-actions');
      more.setAttribute('type', 'button');
      more.setAttribute('aria-haspopup', 'menu');
      more.addEventListener('click', () => this.perform(() => plugin.showExcerptActions(more, this.renderedContext, this.matches)));
      const filters = add(toolbar, 'div', undefined, 'inkstone-annotation-sidebar-filters');
      const thoughtToggle = add(filters, 'label', undefined, 'inkstone-annotation-sidebar-thoughts');
      const thoughts = add(thoughtToggle, 'input');
      thoughts.type = 'checkbox';
      const thoughtsLabel = add(thoughtToggle, 'span');
      thoughts.addEventListener('change', () => { this.thoughtsOnly = thoughts.checked; this.render(); });
      const missingToggle = add(filters, 'label', undefined, 'inkstone-annotation-sidebar-thoughts');
      const missing = add(missingToggle, 'input');
      missing.type = 'checkbox';
      const missingLabel = add(missingToggle, 'span');
      missing.addEventListener('change', () => { this.thoughtsOnly = missing.checked ? 'missing' : false; this.render(); });
      const clear = add(filters, 'button');
      clear.setAttribute('type', 'button');
      clear.addEventListener('click', () => { this.resetFilters(); this.render(); });
      this.controls = { title, status, source, sourceName, sourceFolder, search, filter, thoughts, thoughtsLabel, missing, missingLabel, clear, exportButton, more };
      this.listEl = add(content, 'div', undefined, 'inkstone-annotation-sidebar-list');
    }

    render() {
      if (!this.opened) return;
      const context = this.nonMarkdownActive ? null : plugin.getAnnotationContext();
      const previous = this.renderedContext;
      const filePath = context?.filePath || null;
      // Search and filters describe only the current note; a new note starts unfiltered.
      if (filePath !== this.renderedFilePath) this.resetFilters();
      if (filePath !== this.renderedFilePath || previous?.snapshot !== context?.snapshot) {
        this.headings = null;
        this.collapsed.clear();
      }
      const records = context?.records || [];
      if (this.filter === 'native' && !records.some(record => record.native)) this.filter = 'all';
      const filterState = JSON.stringify([this.filter, this.query, this.thoughtsOnly]);
      const labels = this.labels();
      const exported = filePath && filePath === plugin.lastExport?.path ? plugin.lastExport : null;
      const labelState = JSON.stringify([labels, exported?.count, exported?.sourcePath]);
      // Another Markdown pane can show identical text but needs its own action captures.
      if (this.listEl && previous?.view === context?.view && previous?.filePath === context?.filePath &&
        previous?.snapshot === context?.snapshot && previous?.records === context?.records && this.renderedFilter === filterState && this.renderedLabels === labelState) return;
      const scrollTop = this.renderedFilePath === filePath && this.renderedFilter === filterState ? this.listEl?.scrollTop || 0 : 0;
      if (!this.listEl) this.createLayout();
      const hasNative = records.some(record => record.native);
      const filtering = Boolean(this.query.trim() || this.filter !== 'all' || this.thoughtsOnly);
      const filtered = filterRecords(records, this.filter, this.query, this.thoughtsOnly);
      // A filtered selection remains distinct from the full list even when every record matches.
      this.matches = filtering ? filtered.map(item => item.record) : records;
      const { title, status, source, sourceName, sourceFolder, search, filter, thoughts, thoughtsLabel, clear, exportButton, more } = this.controls;
      title.textContent = labels.title;
      status.textContent = t('{shown} / {total} 条标注', { shown: filtered.length, total: records.length });
      source.setAttribute('title', filePath || '');
      source.setAttribute('aria-label', context ? t('当前笔记：{filePath}', { filePath }) : t('尚未选择当前笔记'));
      if (context) {
        const parts = filePath.split('/');
        const file = parts.pop();
        sourceName.textContent = file.replace(/\.md$/i, '') || file;
        sourceFolder.textContent = parts.join(' / ') || t('笔记库根目录');
      } else {
        sourceName.textContent = t('选择一篇笔记');
        sourceFolder.textContent = t('打开一篇 Markdown 笔记后查看标注。');
      }
      search.setAttribute('aria-label', labels.search);
      search.placeholder = labels.searchPlaceholder;
      search.value = this.query;
      search.disabled = !context;
      filter.setAttribute('aria-label', labels.color);
      for (const [index, option] of Array.from(filter.children).entries()) {
        option.textContent = labels.styles[index];
        if (option.value === 'native') option.hidden = !hasNative;
      }
      filter.value = this.filter;
      filter.disabled = !context;
      thoughts.setAttribute('aria-label', labels.thoughts);
      thoughts.checked = this.thoughtsOnly === true;
      thoughts.disabled = !context;
      thoughtsLabel.textContent = labels.thoughts;
      this.controls.missing.setAttribute('aria-label', labels.missing);
      this.controls.missing.checked = this.thoughtsOnly === 'missing';
      this.controls.missing.disabled = !context;
      this.controls.missingLabel.textContent = labels.missing;
      clear.textContent = labels.clear;
      clear.disabled = !context;
      exportButton.textContent = filtering ? t('导出筛选结果（{count}）', { count: filtered.length }) : labels.exportAll;
      exportButton.disabled = !filtered.length;
      more.setAttribute('aria-label', t('复制摘录及更多操作'));
      more.setAttribute('title', t('复制摘录及更多操作'));
      more.disabled = !records.length && !plugin.reviewAnnotations;
      this.renderedContext = context;
      this.renderedFilePath = filePath;
      this.renderedFilter = filterState;
      this.renderedLabels = labelState;
      const list = this.listEl;
      list.replaceChildren();
      if (exported && !records.length) {
        add(list, 'p', t('已导出 {count} 条标注。', { count: exported.count }), 'inkstone-annotation-sidebar-empty');
        if (exported.sourcePath) {
          const back = add(list, 'button', t('返回原笔记'), 'inkstone-back-to-source');
          back.setAttribute('type', 'button');
          back.addEventListener('click', () => this.perform(() => plugin.returnToSource()));
        }
      } else if (!context || filtered.length === 0) {
        add(list, 'p', !context ? t('暂无当前笔记。') : records.length ? t('没有符合搜索或筛选条件的标注。') : t('当前笔记暂无标注。'), 'inkstone-annotation-sidebar-empty');
      } else {
        if (records.length >= 12 && !this.headings && plugin.headingsFor) this.headings = plugin.headingsFor(context.view.file, context.snapshot);
        const groups = records.length >= 12 && this.headings?.length ? groupByHeading(filtered, this.headings) : [{items: filtered}];
        for (const group of groups) {
          let parent = list;
          if (groups.length > 1) {
            parent = add(list, 'details', undefined, 'inkstone-annotation-section');
            const summary = add(parent, 'summary', group.title || t('正文开头'));
            add(summary, 'span', String(group.items.length));
            parent.open = filtering || !this.collapsed.has(group.index);
            parent.addEventListener('toggle', () => {
              if (!filtering && list.contains(parent)) {
                if (parent.open) this.collapsed.delete(group.index);
                else this.collapsed.add(group.index);
              }
            });
          }
          this.renderCards(parent, group.items, context, labels);
        }
      }
      list.scrollTop = scrollTop;
    }

    renderCards(list, filtered, context, labels) {
      for (const { record, ordinal } of filtered) {
        const card = add(list, 'article', undefined, 'inkstone-annotation-card');
        card.setAttribute('data-kind', record.kind);
        card.setAttribute('data-color', record.color || '');
        const meta = add(card, 'div', undefined, 'inkstone-annotation-card-meta');
        const label = record.native ? t('原生高亮（只读）') : annotationLabel(record);
        const badge = add(meta, 'span', undefined, `inkstone-annotation-card-kind inkstone-annotation-kind-${record.kind === 'underline' ? 'underline' : record.color || 'default'}`);
        badge.setAttribute('aria-label', t('标注样式：{label}', { label }));
        const swatch = add(badge, 'span', undefined, `inkstone-annotation-card-swatch inkstone-swatch-${record.kind === 'underline' ? 'underline' : record.color || 'default'}`);
        swatch.setAttribute('aria-hidden', 'true');
        add(badge, 'span', label);
        const index = add(meta, 'span', String(ordinal).padStart(2, '0'), 'inkstone-annotation-card-index');
        index.setAttribute('aria-label', t('第 {ordinal} 条标注', { ordinal }));
        const more = add(meta, 'button', '⋯', 'inkstone-excerpt-actions');
        more.setAttribute('type', 'button');
        more.setAttribute('title', t('第 {ordinal} 条标注的更多操作', { ordinal }));
        more.setAttribute('aria-label', t('第 {ordinal} 条标注的更多操作', { ordinal }));
        more.setAttribute('aria-haspopup', 'menu');
        more.addEventListener('click', () => this.perform(() => plugin.showExcerptActions(more, context, [record], true)));
        add(card, 'blockquote', record.text, 'inkstone-annotation-card-text');
        if (record.note) {
          const thought = add(card, 'div', undefined, 'inkstone-annotation-card-thought');
          add(thought, 'span', labels.thought, 'inkstone-annotation-card-note-label');
          add(thought, 'p', record.note, 'inkstone-annotation-card-note');
        }
        const actions = add(card, 'div', undefined, 'inkstone-annotation-card-actions');
        for (const [index, method] of ['revealAnnotation', 'showSidebarAnnotationMenu'].entries()) {
          if (record.native && index > 0) continue;
          const action = add(actions, 'button', labels.actions[index]);
          action.setAttribute('type', 'button');
          if (method === 'showSidebarAnnotationMenu') action.setAttribute('aria-haspopup', 'dialog');
          const run = () => method === 'showSidebarAnnotationMenu'
            ? plugin.showSidebarAnnotationMenu(record.from, context, action)
            : plugin[method](record.from, context);
          action.addEventListener('click', () => this.perform(run));
        }
      }
    }
  };
}

function registerExcerptActions(plugin) {
  const { Menu, Notice } = require('obsidian');
  const t = (source, params) => plugin.t(source, params);
  const notice = error => new Notice(t(error.message || '未能操作标注，请重新打开当前笔记。'));
  plugin.showExcerptActions = (anchor, context, records, single = false) => {
    const menu = new Menu();
    const add = (label, icon, action) => menu.addItem(item => item.setTitle(label).setIcon(icon).onClick(async () => {
      try { await action(); } catch (error) { notice(error); }
    }));
    const write = async text => {
      await anchor.ownerDocument.defaultView.navigator.clipboard.writeText(text);
      new Notice(t('已复制到剪贴板。'));
    };
    if (context && records.length) {
      const count = records.length;
      const copy = plain => context.review
        ? context.review.copy(anchor, context, records, plain)
        : plugin.copyExcerpts(context, records, plain);
      add(t('复制 Markdown（{count}）', {count}), 'copy', () => copy(false));
      add(t('复制纯文本（{count}）', {count}), 'text', () => copy(true));
      if (single) {
        add(t('复制原文链接'), 'link', async () => {
          if (context.review) await context.review.checkSource(context);
          else plugin.assertCurrent(context);
          await write(plugin.sourceLinkFor(context.view?.file || context.file, context.snapshot, '', records[0]));
        });
      }
      plugin.addLinkedActions?.(add, context, records, single);
      if (single && !context.review && !records[0].native) {
        add(t('删除标注'), 'trash-2', () => plugin.removeAnnotation(records[0].from, context));
      }
    }
    if (!single && context?.records.length && records !== context.records) {
      add(t('导出全部（{count}）', {count: context.records.length}), 'file-output', () => plugin.exportAnnotations(context));
    }
    if (!single && plugin.reviewAnnotations) add(t('跨笔记回顾'), 'library', () => plugin.reviewAnnotations());
    const rect = anchor.getBoundingClientRect();
    menu.showAtPosition({x: rect.left, y: rect.bottom + 4}, anchor.ownerDocument);
  };
}

module.exports = { VIEW_TYPE, createSidebarClass, registerExcerptActions, FILTERS, filterRecords, groupByHeading, messages };
