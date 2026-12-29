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
  '多选': 'Select',
  '退出多选': 'Done',
  '选择摘录：{quote}': 'Select excerpt: {quote}',
  '已选 {selected} / 匹配 {count}': '{selected} selected / {count} matches',
  '导出所选（{count}）': 'Export selected ({count})',
  '保存条件': 'Save filters',
  '仅保存专题名称、来源路径及筛选条件，打开时重新读取原文。': 'Only the name, source paths and filters are saved. Notes are read again when you open the review.',
  '专题名称': 'Collection name',
  '保存专题': 'Save collection',
  '请输入未使用的专题名称。': 'Enter a unique collection name.',
  '已保存专题。': 'Collection saved.',
  '无法保存专题设置。': 'Could not save collection settings.',
  '已保存的专题': 'Saved collections',
  '选择其他笔记或文件夹': 'Choose a different note or folder',
  '来源路径已变化，请重新选择。': 'A source has moved. Choose the notes or folders again.',
  '确认删除': 'Confirm deletion',
  '看上下文': 'Show context',
  '收起': 'Collapse',
  '此处无法预览上下文，请定位原文。': 'Context unavailable. Go to the source passage.',
  '导出专题（{count}）': 'Export collection ({count})',
  '墨读专题摘录': 'Inkstone collection',
  '选择的笔记中没有标注。': 'No annotations found in the selected notes.',
  '无法读取笔记 {path}。': 'Could not read {path}.',
  '关闭': 'Close',
};

// Only project a bounded stretch of the same line, using the original offsets
// even when the highlighted text occurs more than once.
function contextSide(raw, before) {
  const line = raw.split(/[\r\n]/).at(before ? -1 : 0);
  const text = annotationCore.projectReadingParagraph(line)?.text;
  if (!text?.trim() || /%%|==|-->|[\[\]|`$]/.test(text)) return '';
  const sentences = Array.from(new Intl.Segmenter(undefined, {granularity: 'sentence'}).segment(text));
  const nearest = (before ? sentences.reverse() : sentences).find(part => /[\p{L}\p{N}]/u.test(part.segment));
  const fragment = !nearest ? text : before ? text.slice(nearest.index) : text.slice(0, nearest.index + nearest.segment.length);
  const chars = Array.from(fragment);
  if (chars.length <= 80) return fragment;
  return before ? '…' + chars.slice(-80).join('') : chars.slice(0, 80).join('') + '…';
}

function chapterFor(source, record, plugin) {
  if (!source.chapters) {
    const headings = plugin.headingsFor(source.file, source.snapshot);
    source.chapters = new Map();
    const sections = annotationViews.groupByHeading(source.records.map(record => ({record})), headings);
    for (const section of sections) {
      for (const item of section.items) source.chapters.set(item.record, section.title);
    }
  }
  return source.chapters.get(record);
}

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
  const { Menu, Modal, Notice } = require('obsidian');
  const { app, settings } = plugin;
  const t = (source, params) => plugin.t(source, params);
  const notice = error => new Notice(t(error.message || '未能操作标注，请重新打开当前笔记。'));
  const opened = modal => plugin.active && plugin.modals.has(modal);
  const excerpt = (context, records, path, at = new Date().toISOString()) =>
    plugin.excerptLines(context.file, context.snapshot, path, at, records).join('\n');

  settings.reviewTopics = (settings.reviewTopics || []).filter(topic =>
    typeof topic?.name === 'string' && topic.name.trim() && typeof topic.query === 'string' &&
    Array.isArray(topic.paths) && topic.paths.length && topic.paths.every(path => typeof path === 'string' && path) &&
    annotationViews.FILTERS.some(([value]) => value === topic.style))
    .map(({name, paths, query, style, thoughtsOnly}) => ({name, paths, query, style, thoughtsOnly:thoughtsOnly === 'missing' ? 'missing' : thoughtsOnly === true}));

  async function saveTopics(topics) {
    const previous = settings.reviewTopics;
    settings.reviewTopics = topics;
    try { await plugin.saveData(settings); return true; }
    catch {
      settings.reviewTopics = previous;
      new Notice(t('无法保存专题设置。'));
      return false;
    }
  }

  class Review extends Modal {
    constructor(selected, topic) { super(app); this.selected = selected; this.topic = topic; }
    onClose() { plugin.modals.delete(this); this.contentEl.empty(); }
    async onOpen() {
      plugin.modals.add(this);
      this.modalEl.addClass('inkstone-review');
      this.contentEl.createEl('h2', {text: this.topic?.name || t('跨笔记回顾')});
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

    async collection(matches, path, plain = false) {
      const sections = [], at = new Date().toISOString();
      for (const {source, records} of matches) {
        await this.checkSource(source);
        sections.push(plain ? records.map(r => [r.text, r.note].filter(Boolean).join('\n')).join('\n\n') : excerpt(source, records, path, at));
      }
      return sections.join(plain ? '\n\n' : '\n---\n\n');
    }

    copy(anchor, source, records, plain) {
      return this.copyCollection(anchor, [{source, records}], plain);
    }

    async copyCollection(anchor, matches, plain) {
      const text = await this.collection(matches, '', plain);
      if (!opened(this)) return;
      await anchor.ownerDocument.defaultView.navigator.clipboard.writeText(text);
      new Notice(t('已复制到剪贴板。'));
    }

    addContextToggle(actions, quote, source, record) {
      const { snapshot } = source;
      const { from, referenceTo, text } = record;
      if (!/[^\r\n]/.test((snapshot[from - 1] || '') + (snapshot[referenceTo] || ''))) return;
      let expanded = false;
      const toggle = button(actions, t('看上下文'), async () => {
        if (expanded) {
          quote.textContent = text;
        } else {
          try { await this.checkSource(source); }
          catch (error) { return notice(error); }
          if (expanded) return;
          const before = contextSide(snapshot.slice(Math.max(0, from - 512), from), true);
          const after = contextSide(snapshot.slice(referenceTo, referenceTo + 512), false);
          if (!before && !after) return new Notice(t('此处无法预览上下文，请定位原文。'));
          quote.empty();
          if (before) quote.createEl('span', {text: before});
          quote.createEl('strong', {text});
          if (after) quote.createEl('span', {text: after});
        }
        expanded = !expanded;
        toggle.setAttribute('aria-expanded', String(expanded));
        toggle.textContent = expanded ? t('收起') : t('看上下文');
      });
      toggle.setAttribute('aria-expanded', 'false');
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
      const count = matches.reduce((sum, match) => sum + match.records.length, 0);
      const text = await this.collection(matches, path);
      if (!count || !opened(this)) return;
      const file = await app.vault.create(path, text);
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
        if (value === 'native' && this.topic?.style !== value && !sources.some(s => s.records.some(record => record.native))) continue;
        const text = ['all', 'native', 'underline'].includes(value) ? t(label) : plugin.annotationLabel({kind: 'highlight', color: value});
        style.createEl('option', {text, attr: {value}});
      }
      const label = filters.createEl('label');
      const thoughts = label.createEl('input', {attr: {type: 'checkbox'}});
      label.createEl('span', {text: t('仅有想法')});
      const missingLabel = filters.createEl('label');
      const missing = missingLabel.createEl('input', {attr:{type:'checkbox'}});
      missingLabel.createEl('span', {text:t('尚未写想法')});
      missing.checked = this.topic?.thoughtsOnly === 'missing';
      const thoughtFilter = () => missing.checked ? 'missing' : thoughts.checked;
      search.value = this.topic?.query || '';
      style.value = this.topic?.style || 'all';
      thoughts.checked = this.topic?.thoughtsOnly === true;
      const summary = body.createDiv({cls: 'inkstone-review-summary'});
      const status = summary.createEl('span', {attr: {role: 'status'}});
      const editor = body.createDiv({cls:'inkstone-review-filters'});
      editor.hidden = true;
      const saveFilters = button(summary, t('保存条件'), () => {
        editor.hidden = !editor.hidden;
        if (!editor.hidden) name.focus();
      });
      editor.createEl('span', {text:t('仅保存专题名称、来源路径及筛选条件，打开时重新读取原文。')});
      const name = editor.createEl('input', {attr:{type:'text', maxlength:'80', placeholder:t('专题名称'), 'aria-label':t('专题名称')}});
      const submit = button(editor, t('保存专题'), async () => {
        const title = name.value.trim();
        if (!title || settings.reviewTopics.some(topic => topic.name === title)) return new Notice(t('请输入未使用的专题名称。'));
        const paths = [...new Set(this.selected.filter(f => f.extension === 'md' || Array.isArray(f.children)).map(f => f.path))];
        const topic = {name:title, paths, query:search.value, style:style.value, thoughtsOnly:thoughtFilter()};
        submit.disabled = true;
        if (await saveTopics([...settings.reviewTopics, topic])) {
          name.value = '';
          editor.hidden = true;
          new Notice(t('已保存专题。'));
        }
        submit.disabled = false;
      });
      let matches = [], count = 0, selecting = false;
      const picked = new Map();
      const select = button(summary, '', () => {
        selecting = !selecting;
        editor.hidden = true;
        saveFilters.hidden = selecting;
        for (const box of picked.values()) box.checked = false;
        picked.clear();
        update();
      });
      const copy = button(summary, t('复制'), () => {
        const menu = new Menu();
        const count = picked.size;
        menu.addItem(item => item.setTitle(t('复制 Markdown（{count}）', {count})).onClick(() => run(false)));
        menu.addItem(item => item.setTitle(t('复制纯文本（{count}）', {count})).onClick(() => run(true)));
        const {left, bottom} = copy.getBoundingClientRect();
        menu.showAtPosition({x:left, y:bottom}, copy.ownerDocument);
      });
      copy.setAttribute('aria-haspopup', 'menu');
      const save = button(summary, '', () => run());
      const list = body.createDiv({cls: 'inkstone-review-list'});
      const update = () => {
        list.setAttribute('data-selecting', String(selecting));
        select.textContent = t(selecting ? '退出多选' : '多选');
        status.textContent = selecting ? t('已选 {selected} / 匹配 {count}', {selected: picked.size, count})
          : t('{files} 篇笔记 · {count} 条标注', {files: matches.length, count});
        copy.hidden = !selecting;
        save.textContent = selecting ? t('导出所选（{count}）', {count: picked.size}) : t('导出专题（{count}）', {count});
        save.disabled = copy.disabled = selecting ? !picked.size : !count;
      };
      const run = async plain => {
        if (save.disabled || !opened(this) || (plain !== undefined && !selecting)) return;
        const selected = selecting ? matches.map(({source, records}) => ({source, records:records.filter(r => picked.has(r))}))
          .filter(item => item.records.length) : matches;
        save.disabled = copy.disabled = true;
        select.disabled = search.disabled = style.disabled = thoughts.disabled = missing.disabled = true;
        list.inert = true;
        try {
          if (plain === undefined) await this.exportTopic(selected);
          else await this.copyCollection(summary, selected, plain);
        } catch (error) { if (opened(this)) notice(error); }
        finally {
          list.inert = select.disabled = search.disabled = style.disabled = thoughts.disabled = missing.disabled = false;
          update();
        }
      };
      const show = () => {
        matches = [];
        count = 0;
        picked.clear();
        for (const source of sources) {
          const records = annotationViews.filterRecords(source.records, style.value, search.value, thoughtFilter(), source.filePath).map(item => item.record);
          if (records.length) { matches.push({source, records}); count += records.length; }
        }
        update();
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
            const pick = row.createEl('label', {cls:'inkstone-review-pick'});
            const box = pick.createEl('input', {attr:{type:'checkbox', 'aria-label':t('选择摘录：{quote}', {quote:record.text.slice(0, 60)})}});
            box.addEventListener('change', () => {
              if (box.checked) picked.set(record, box); else picked.delete(record);
              update();
            });
            const style = record.native ? t('原生高亮（只读）') : plugin.annotationLabel(record);
            row.createEl('span', {text: [chapterFor(source, record, plugin), style].filter(Boolean).join(' · ')});
            const actions = row.createDiv({cls: 'inkstone-review-actions'});
            const quote = item.createEl('blockquote', {text: record.text});
            this.addContextToggle(actions, quote, source, record);
            button(actions, t('定位原文'), () => this.locate(source, record));
            const extra = button(actions, '⋯', () => plugin.showExcerptActions(extra, {...source, review: this}, [record], true));
            extra.setAttribute('aria-label', t('复制摘录及更多操作'));
            extra.setAttribute('aria-haspopup', 'menu');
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
      thoughts.addEventListener('change', () => { missing.checked = false; show(); });
      missing.addEventListener('change', () => { thoughts.checked = false; show(); });
      show();
      search.focus();
    }
  }

  const choose = () => plugin.pickReviewSource(file => plugin.reviewAnnotations([file]));
  plugin.reviewAnnotations = selected => {
    if (selected) return new Review(selected).open();
    if (!settings.reviewTopics.length) return choose();
    const modal = new Modal(app);
    modal.onClose = () => { plugin.modals.delete(modal); modal.contentEl.empty(); };
    modal.onOpen = () => {
      plugin.modals.add(modal);
      modal.contentEl.createEl('h2', {text:t('已保存的专题')});
      button(modal.contentEl, t('选择其他笔记或文件夹'), () => { modal.close(); choose(); });
      for (const topic of settings.reviewTopics) {
        const row = modal.contentEl.createDiv({cls:'inkstone-review-summary'});
        const open = button(row, topic.name, () => {
          const files = topic.paths.map(path => path === '/' ? app.vault.getRoot() : app.vault.getAbstractFileByPath(path));
          if (files.some(file => !file || (file.extension !== 'md' && !Array.isArray(file.children)))) {
            return new Notice(t('来源路径已变化，请重新选择。'));
          }
          modal.close();
          new Review(files, topic).open();
        }, 'inkstone-review-topic');
        open.setAttribute('title', topic.paths.join('\n'));
        let confirm = false;
        const remove = button(row, t('删除'), async () => {
          if (!confirm) { confirm = true; remove.textContent = t('确认删除'); return; }
          remove.disabled = true;
          if (await saveTopics(settings.reviewTopics.filter(item => item !== topic))) row.remove();
          remove.disabled = false;
        });
      }
    };
    modal.open();
  };
  plugin.addLocalizedCommand({id: 'review-annotations', name: '墨读：跨笔记回顾', callback: () => plugin.reviewAnnotations()});
  for (const event of ['file-menu', 'files-menu']) plugin.registerEvent(app.workspace.on(event, (menu, selected) => {
    const files = Array.isArray(selected) ? selected : [selected];
    if (files.some(file => file?.extension === 'md' || Array.isArray(file?.children))) {
      menu.addItem(item => item.setTitle(t('回顾墨读标注')).setIcon('library').onClick(() => plugin.reviewAnnotations(files)));
    }
  }));
}

module.exports = { registerReview, messages, scanNotes };
