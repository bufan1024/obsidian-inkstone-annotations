'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class Element extends EventTarget {
  constructor(tagName, ownerDocument) {
    super();
    this.tagName = tagName;
    this.ownerDocument = ownerDocument;
    this.children = [];
    this.attributes = {};
    this.className = '';
    this.textContent = '';
    this.classList = {
      add: value => { this.className = `${this.className} ${value}`.trim(); },
      remove: value => { this.className = this.className.split(' ').filter(item => item !== value).join(' '); },
    };
  }
  append(...nodes) {
    for (const node of nodes) node.parentElement = this;
    this.children.push(...nodes);
  }
  replaceChildren(...nodes) {
    const active = this.ownerDocument.activeElement;
    if (this.children.some(child => child.contains(active))) this.ownerDocument.activeElement = null;
    for (const child of this.children) child.parentElement = null;
    this.children = [];
    this.append(...nodes);
  }
  contains(node) { return node === this || this.children.some(child => child.contains(node)); }
  focus() { this.ownerDocument.activeElement = this; }
  getBoundingClientRect() { return {left: 1, bottom: 2}; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
}

class Events {
  constructor() { this.handlers = new Set(); }
  on(name, callback) { const ref = { name, callback }; this.handlers.add(ref); return ref; }
  offref(ref) { this.handlers.delete(ref); }
  emit(name, ...args) { for (const ref of this.handlers) if (ref.name === name) ref.callback(...args); }
}

const record = (from, kind, color, text, note = '') => ({ from, to: from + 20, referenceTo: from + 20, contentFrom: from + 4, contentTo: from + 5, text, kind, color, noteId: null, note, raw: 'wrapper' });
const allNodes = element => [element, ...element.children.flatMap(allNodes)];
const text = element => allNodes(element).map(node => node.textContent).join(' ');
const button = (view, label) => allNodes(view.contentEl).find(node => node.tagName === 'button' && node.textContent === label);
const cards = view => allNodes(view.contentEl).filter(node => node.className === 'inkstone-annotation-card');

function setup() {
  const items = new Map();
  class Menu {
    constructor() { items.clear(); }
    addItem(build) {
      build({setTitle(title) { this.title = title; return this; }, setIcon() { return this; }, onClick(action) { items.set(this.title, action); }});
    }
    showAtPosition() {}
  }
  const workspace = new Events();
  const vault = new Events();
  const document = {
    activeElement: null,
    createdElements: 0,
    createElement: tagName => { document.createdElements++; return new Element(tagName, document); },
  };
  const app = { workspace, vault };
  class ItemView {
    constructor(leaf) { this.leaf = leaf; this.app = app; this.contentEl = document.createElement('div'); }
  }
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/views.cjs'), 'utf8'), {
    module,
    require: name => {
      assert.equal(name, 'obsidian');
      return { ItemView, Menu, Notice: class {} };
    },
  });
  let context = { view: {}, filePath: '阅读/笔记.md', snapshot: '旧正文', records: [record(10, 'highlight', 'yellow', '甲 <b>原文</b>', '记得复习'), record(70, 'underline', null, '乙')] };
  const calls = [];
  const plugin = {
    app,
    t: (key, params = {}) => key.replace(/\{(\w+)\}/g, (_, name) => params[name]),
    getAnnotationContext: () => context,
    revealAnnotation: (...args) => calls.push(['reveal', ...args]),
    showSidebarAnnotationMenu: (...args) => calls.push(['edit-menu', ...args]),
    removeAnnotation: (...args) => calls.push(['remove', ...args]),
    exportAnnotations: () => calls.push(['export']),
  };
  module.exports.registerExcerptActions(plugin);
  const Sidebar = module.exports.createSidebarClass(plugin);
  const view = new Sidebar({});
  return { view, plugin, workspace, vault, calls, items, messages: module.exports.messages, get context() { return context; }, setContext: value => { context = value; } };
}

const searchInput = view => allNodes(view.contentEl).find(node => node.tagName === 'input' && node.attributes['aria-label'] === '搜索摘录和想法');
const thoughtsInput = view => allNodes(view.contentEl).find(node => node.tagName === 'input' && node.type === 'checkbox');
function search(view, value) {
  const input = searchInput(view);
  assert.ok(input, 'the sidebar provides current-note search');
  input.value = value;
  input.dispatchEvent(new Event('input'));
}

test('current-note search finds excerpt or thought text regardless of case and ignores surrounding spaces', async () => {
  const fixture = setup();
  fixture.setContext({ ...fixture.context, records: [
    record(0, 'highlight', 'yellow', 'Reading Alpha'),
    record(30, 'highlight', 'blue', '另一段原文', 'Remember BETA tomorrow'),
    record(60, 'underline', null, '没有匹配词'),
  ] });
  await fixture.view.onOpen();
  search(fixture.view, '  aLPHA  ');
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(cards(fixture.view)[0]), /Reading Alpha/);
  search(fixture.view, 'beta');
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(cards(fixture.view)[0]), /Remember BETA tomorrow/);
  search(fixture.view, '   ');
  assert.equal(cards(fixture.view).length, 3);
  search(fixture.view, 'Alpha');
  search(fixture.view, '');
  assert.equal(cards(fixture.view).length, 3);
});

test('search, color and thoughts-only filters compose while export retains every current-note annotation', async () => {
  const fixture = setup();
  fixture.setContext({ ...fixture.context, records: [
    record(0, 'highlight', 'yellow', 'target without thought'),
    record(30, 'highlight', 'yellow', 'target with blank thought', '  \n '),
    record(60, 'highlight', 'yellow', 'target with thought', '复习'),
    record(90, 'highlight', 'blue', 'target blue', '复习'),
    record(120, 'underline', null, 'another excerpt', 'target thought'),
  ] });
  await fixture.view.onOpen();
  search(fixture.view, 'target');
  const thoughts = thoughtsInput(fixture.view);
  assert.ok(thoughts, 'the sidebar provides a thoughts-only filter');
  thoughts.checked = true;
  thoughts.dispatchEvent(new Event('change'));
  assert.equal(cards(fixture.view).length, 3);
  const filter = allNodes(fixture.view.contentEl).find(node => node.tagName === 'select');
  filter.value = 'yellow';
  filter.dispatchEvent(new Event('change'));
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(cards(fixture.view)[0]), /target with thought/);
  assert.match(text(fixture.view.contentEl), /1 \/ 5 条标注/);
  search(fixture.view, 'absent');
  assert.equal(cards(fixture.view).length, 0);
  assert.match(text(fixture.view.contentEl), /没有符合搜索或筛选条件的标注/);
  assert.match(text(fixture.view.contentEl), /0 \/ 5 条标注/);
  assert.equal(button(fixture.view, '导出全部'), undefined);
  assert.equal(button(fixture.view, '导出筛选结果（0）').disabled, true);
  assert.equal(fixture.view.controls.more.disabled, false);
  fixture.view.controls.more.dispatchEvent(new Event('click'));
  await fixture.items.get('导出全部（5）')();
  assert.deepEqual(fixture.calls, [['export']]);
});

test('missing thoughts includes native highlights and blank notes while preserving mutually exclusive filters', async () => {
  const f = setup();
  f.setContext({...f.context, records:[
    ...f.context.records, {...record(100, 'highlight', null, '丙'), native:true}, record(140, 'highlight', 'blue', '丁', '   '),
  ]});
  await f.view.onOpen();
  const {thoughts, missing, clear} = f.view.controls;
  missing.checked = true;
  missing.dispatchEvent(new Event('change'));
  assert.equal(f.view.matches.map(r=>r.text).join(''), '乙丙丁');
  thoughts.checked = true;
  thoughts.dispatchEvent(new Event('change'));
  assert.equal(missing.checked, false);
  assert.equal(f.view.matches.length, 1);
  missing.checked = true;
  missing.dispatchEvent(new Event('change'));
  assert.equal(thoughts.checked, false);
  clear.dispatchEvent(new Event('click'));
  assert.equal(missing.checked, false);
  assert.equal(f.view.matches.length, 4);
});

test('search and thought controls keep their identity and keyboard focus through filters and source edits', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  const input = searchInput(fixture.view);
  assert.ok(input, 'the sidebar provides current-note search');
  const thoughts = thoughtsInput(fixture.view);
  const filter = allNodes(fixture.view.contentEl).find(node => node.tagName === 'select');
  const exportAll = button(fixture.view, '导出全部');
  const clear = button(fixture.view, '清空筛选');
  assert.ok(clear, 'filters can be cleared explicitly');
  input.focus();
  search(fixture.view, '记得');
  assert.equal(searchInput(fixture.view), input);
  assert.equal(fixture.view.contentEl.ownerDocument.activeElement, input);
  fixture.setContext({ ...fixture.context, snapshot: '新正文', records: [record(0, 'highlight', 'yellow', '新摘录', '记得继续阅读')] });
  fixture.workspace.emit('editor-change');
  assert.equal(searchInput(fixture.view), input);
  assert.equal(fixture.view.contentEl.ownerDocument.activeElement, input);
  assert.match(text(cards(fixture.view)[0]), /记得继续阅读/);
  thoughts.focus();
  thoughts.checked = true;
  thoughts.dispatchEvent(new Event('change'));
  assert.equal(thoughtsInput(fixture.view), thoughts);
  assert.equal(fixture.view.contentEl.ownerDocument.activeElement, thoughts);
  filter.value = 'blue';
  filter.dispatchEvent(new Event('change'));
  clear.focus();
  clear.dispatchEvent(new Event('click'));
  assert.equal(button(fixture.view, '清空筛选'), clear);
  assert.equal(fixture.view.contentEl.ownerDocument.activeElement, clear);
  assert.equal(input.value, '');
  assert.equal(thoughts.checked, false);
  assert.equal(filter.value, 'all');
  assert.equal(cards(fixture.view).length, 1);
  assert.equal(button(fixture.view, '导出全部'), exportAll);
});

test('switching notes resets current-note filters and empty notes remain distinct from unmatched searches', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  search(fixture.view, '记得');
  const filter = allNodes(fixture.view.contentEl).find(node => node.tagName === 'select');
  filter.value = 'yellow';
  filter.dispatchEvent(new Event('change'));
  const thoughts = thoughtsInput(fixture.view);
  thoughts.checked = true;
  thoughts.dispatchEvent(new Event('change'));
  fixture.setContext({ ...fixture.context, filePath: '阅读/下一篇.md', snapshot: '下一篇', records: [record(0, 'underline', null, '下一篇原文')] });
  fixture.workspace.emit('active-leaf-change', { view: { getViewType: () => 'markdown' } });
  assert.equal(searchInput(fixture.view).value, '');
  assert.equal(thoughts.checked, false);
  assert.equal(filter.value, 'all');
  assert.equal(cards(fixture.view).length, 1);
  fixture.setContext({ ...fixture.context, snapshot: '无标注', records: [] });
  fixture.workspace.emit('editor-change');
  assert.match(text(fixture.view.contentEl), /当前笔记暂无标注/);
  assert.equal(button(fixture.view, '导出全部').disabled, true);
  fixture.workspace.emit('active-leaf-change', { view: { getViewType: () => 'empty' } });
  assert.match(text(fixture.view.contentEl), /暂无当前笔记/);
  assert.equal(searchInput(fixture.view).disabled, true);
  assert.equal(thoughts.disabled, true);
});

test('language and custom color labels refresh without changing persisted filter values', async () => {
  const fixture = setup();
  let customLabel = '需要复习';
  fixture.plugin.annotationLabel = record => record.color === 'yellow' ? customLabel : fixture.plugin.t(record.kind === 'underline' ? '下划线' : '高亮');
  await fixture.view.onOpen();
  const filter = allNodes(fixture.view.contentEl).find(node => node.tagName === 'select');
  const yellow = filter.children.find(option => option.value === 'yellow');
  assert.equal(yellow.textContent, '需要复习');
  filter.value = 'yellow';
  filter.dispatchEvent(new Event('change'));
  assert.match(text(cards(fixture.view)[0]), /需要复习/);
  customLabel = 'Review';
  const scope = {module: {exports: {}}, annotationViews: {messages: fixture.messages}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/i18n.cjs'), 'utf8'), scope);
  fixture.plugin.t = (key, params) => scope.module.exports.translate('en', key, params);
  fixture.view.render();
  assert.equal(filter.value, 'yellow');
  assert.equal(yellow.textContent, 'Review');
  assert.equal(fixture.view.getDisplayText(), 'Current note annotations');
  assert.equal(fixture.view.controls.title.textContent, 'Current note annotations');
  assert.equal(fixture.view.controls.search.placeholder, 'Search excerpts or thoughts');
  assert.equal(fixture.view.controls.missing.attributes['aria-label'], 'Without thoughts');
  assert.equal(fixture.view.controls.more.attributes['aria-label'], 'Copy excerpts and more');
  assert.equal(fixture.view.controls.source.attributes['aria-label'], 'Current note: 阅读/笔记.md');
  assert.ok(button(fixture.view, 'Export matches (1)'));
  assert.match(text(fixture.view.contentEl), /1 \/ 2 annotations/);
  assert.match(text(cards(fixture.view)[0]), /Review/);
  assert.ok(allNodes(fixture.view.contentEl).find(node => node.attributes['aria-label'] === 'Search excerpts and thoughts'));
});

test('sidebar lists current excerpts and notes as text and filters underline independently from colors', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  assert.equal(cards(fixture.view).length, 2);
  const source = allNodes(fixture.view.contentEl).find(node => node.className === 'inkstone-annotation-sidebar-source');
  assert.equal(source.attributes.title, '阅读/笔记.md');
  assert.equal(source.attributes['aria-label'], '当前笔记：阅读/笔记.md');
  assert.equal(source.children[0].textContent, '笔记');
  assert.equal(source.children[1].textContent, '阅读');
  assert.match(text(fixture.view.contentEl), /甲 <b>原文<\/b>/);
  assert.match(text(fixture.view.contentEl), /记得复习/);
  const filter = allNodes(fixture.view.contentEl).find(node => node.attributes['aria-label'] === '筛选标注颜色');
  filter.value = 'underline';
  filter.dispatchEvent(new Event('change'));
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(cards(fixture.view)[0]), /乙/);
  const nextFilter = allNodes(fixture.view.contentEl).find(node => node.attributes['aria-label'] === '筛选标注颜色');
  nextFilter.value = 'yellow';
  nextFilter.dispatchEvent(new Event('change'));
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(cards(fixture.view)[0]), /甲 <b>原文<\/b>/);
});

test('card actions keep their rendered context instead of attaching old offsets to a new document', async () => {
  const fixture = setup();
  const renderedContext = fixture.context;
  await fixture.view.onOpen();
  fixture.setContext({ ...renderedContext, snapshot: '已被修改的正文', records: [] });
  button(fixture.view, '定位原文').dispatchEvent(new Event('click'));
  const edit = button(fixture.view, '编辑');
  edit.dispatchEvent(new Event('click'));
  assert.equal(button(fixture.view, '删除'), undefined);
  allNodes(cards(fixture.view)[0]).find(el => el.textContent === '⋯').dispatchEvent(new Event('click'));
  await fixture.items.get('删除标注')();
  button(fixture.view, '导出全部').dispatchEvent(new Event('click'));
  assert.equal(fixture.calls.length, 4);
  for (const [index, action] of ['reveal', 'edit-menu', 'remove'].entries()) {
    assert.equal(fixture.calls[index][0], action);
    assert.equal(fixture.calls[index][1], 10);
    assert.equal(fixture.calls[index][2], renderedContext);
  }
  assert.equal(fixture.calls[1][3], edit);
  assert.equal(edit.attributes['aria-haspopup'], 'dialog');
  assert.equal(fixture.calls[3][0], 'export');
});

test('typing refreshes annotations and switching to a non-Markdown leaf clears the current note', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  fixture.setContext({ ...fixture.context, snapshot: '新正文', records: [record(0, 'highlight', 'blue', '新摘录')] });
  fixture.workspace.emit('editor-change');
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(fixture.view.contentEl), /新摘录/);
  fixture.workspace.emit('active-leaf-change', { view: { getViewType: () => 'empty' } });
  assert.equal(cards(fixture.view).length, 0);
  assert.match(text(fixture.view.contentEl), /打开一篇 Markdown 笔记/);
  assert.equal(button(fixture.view, '导出全部').disabled, true);
});

test('vault changes refresh notes and closing detaches all event subscriptions', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  fixture.setContext({ ...fixture.context, snapshot: '外部更新的正文', records: [record(10, 'underline', null, '仍是原文', '外部改过的备注')] });
  fixture.vault.emit('modify', { path: '阅读/笔记.md' });
  assert.match(text(fixture.view.contentEl), /外部改过的备注/);
  await fixture.view.onClose();
  assert.equal(fixture.workspace.handlers.size + fixture.vault.handlers.size, 0);
  assert.equal(fixture.view.contentEl.children.length, 0);
  await fixture.view.onOpen();
  assert.equal(cards(fixture.view).length, 1);
});

test('refreshing the same note keeps list position while filtering and changing notes start at the top', async () => {
  const fixture = setup();
  const list = () => allNodes(fixture.view.contentEl).find(node => node.className === 'inkstone-annotation-sidebar-list');
  await fixture.view.onOpen();
  list().scrollTop = 144;
  fixture.setContext({ ...fixture.context, snapshot: '更新正文' });
  fixture.workspace.emit('editor-change');
  assert.equal(list().scrollTop, 144);
  const filter = allNodes(fixture.view.contentEl).find(node => node.attributes['aria-label'] === '筛选标注颜色');
  filter.value = 'underline';
  filter.dispatchEvent(new Event('change'));
  assert.equal(list().scrollTop, 0);
  list().scrollTop = 70;
  fixture.setContext({ ...fixture.context, filePath: '阅读/另一篇.md' });
  fixture.workspace.emit('active-leaf-change', { view: { getViewType: () => 'markdown' } });
  assert.equal(list().scrollTop, 0);
  await fixture.view.onClose();
  await fixture.view.onOpen();
  assert.equal(list().scrollTop, 0);
});

test('activating the sidebar preserves its buttons while source edits still refresh them', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  const edit = button(fixture.view, '编辑');
  fixture.workspace.emit('active-leaf-change', {view: fixture.view});
  assert.equal(button(fixture.view, '编辑'), edit);
  fixture.setContext({...fixture.context, snapshot: '更新正文'});
  fixture.workspace.emit('editor-change');
  assert.notEqual(button(fixture.view, '编辑'), edit);
});

test('same-note edits preserve focused filter and export controls while updating the cards and count', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  const header = fixture.view.contentEl.children[0];
  const filter = allNodes(header).find(node => node.tagName === 'select');
  const exportAll = allNodes(header).find(node => node.tagName === 'button');
  filter.focus();
  fixture.setContext({ ...fixture.context, snapshot: '首次更新', records: [record(0, 'highlight', 'blue', '新原文')] });
  fixture.workspace.emit('editor-change');
  assert.ok(fixture.view.contentEl.children[0] === header, 'same-note edits retain the header');
  assert.ok(fixture.view.contentEl.ownerDocument.activeElement === filter, 'the filter keeps keyboard focus');
  assert.equal(button(fixture.view, '导出全部'), exportAll);
  assert.match(text(header), /1 \/ 1 条标注/);
  assert.match(text(cards(fixture.view)[0]), /新原文/);
  exportAll.focus();
  fixture.setContext({ ...fixture.context, snapshot: '再次更新', records: [record(0, 'highlight', 'blue', '新原文'), record(30, 'underline', null, '又一条')] });
  fixture.workspace.emit('editor-change');
  assert.ok(fixture.view.contentEl.ownerDocument.activeElement === exportAll, 'the export button keeps keyboard focus');
  assert.match(text(header), /2 \/ 2 条标注/);
  fixture.setContext({ ...fixture.context, snapshot: '清空标注', records: [] });
  fixture.workspace.emit('editor-change');
  assert.equal(button(fixture.view, '导出全部').disabled, true);
  assert.match(text(header), /0 \/ 0 条标注/);
});

test('unchanged file, source view, snapshot and filter retain cards without creating DOM nodes', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  const firstCard = cards(fixture.view)[0];
  const document = fixture.view.contentEl.ownerDocument;
  const count = document.createdElements;
  fixture.setContext({ ...fixture.context });
  fixture.workspace.emit('editor-change');
  fixture.vault.emit('modify', { path: fixture.context.filePath });
  assert.ok(cards(fixture.view)[0] === firstCard, 'unchanged snapshots retain existing cards');
  assert.equal(document.createdElements, count);
});

test('switching source views for the same file and snapshot refreshes action captures', async () => {
  const fixture = setup();
  await fixture.view.onOpen();
  const oldAction = button(fixture.view, '定位原文');
  const nextContext = { ...fixture.context, view: {} };
  fixture.setContext(nextContext);
  fixture.workspace.emit('active-leaf-change', { view: { getViewType: () => 'markdown' } });
  const nextAction = button(fixture.view, '定位原文');
  assert.notEqual(nextAction, oldAction);
  nextAction.dispatchEvent(new Event('click'));
  assert.equal(fixture.calls[0][2], nextContext);
  oldAction.dispatchEvent(new Event('click'));
  assert.notEqual(fixture.calls[1][2], nextContext);
});

test('filtering keeps source ordinals and the primary export follows the current matches', async () => {
  const fixture = setup();
  fixture.setContext({ ...fixture.context, records: [
    record(0, 'highlight', 'yellow', '甲'),
    record(30, 'underline', null, '乙'),
    record(60, 'highlight', 'yellow', '丙'),
    record(90, 'highlight', 'blue', '丁'),
    record(120, 'underline', null, '戊'),
  ] });
  await fixture.view.onOpen();
  const filter = allNodes(fixture.view.contentEl).find(node => node.tagName === 'select');
  filter.value = 'underline';
  filter.dispatchEvent(new Event('change'));
  assert.deepEqual(cards(fixture.view).map(card => allNodes(card).find(node => node.className === 'inkstone-annotation-card-index').textContent), ['02', '05']);
  assert.match(text(fixture.view.contentEl), /2 \/ 5 条标注/);
  const exportMatches = button(fixture.view, '导出筛选结果（2）');
  assert.ok(exportMatches);
  assert.equal(exportMatches, fixture.view.controls.exportButton);
  exportMatches.dispatchEvent(new Event('click'));
  assert.deepEqual(fixture.calls, [['export']]);
});

test('rendering dense notes reads annotation positions in linear work', async () => {
  const fixture = setup();
  const records = Array.from({ length: 128 }, (_, index) => record(index * 30, 'highlight', 'yellow', `摘录 ${index + 1}`));
  let positionReads = 0;
  const trackedRecords = new Proxy(records, {
    get(target, property, receiver) {
      if (typeof property === 'string' && /^\d+$/.test(property)) positionReads++;
      return Reflect.get(target, property, receiver);
    },
  });
  fixture.setContext({ ...fixture.context, records: trackedRecords });
  await fixture.view.onOpen();
  assert.equal(cards(fixture.view).length, 128);
  const lastOrdinal = allNodes(cards(fixture.view)[127]).find(node => node.className === 'inkstone-annotation-card-index');
  assert.equal(lastOrdinal.textContent, '128');
  assert.ok(positionReads <= 1024, `128 annotations required ${positionReads} array position reads`);
});

test('filtered export and both copy menus retain source records while the full export remains available', async () => {
  const fixture = setup();
  const exports = [], menus = [];
  fixture.plugin.exportAnnotations = (...args) => exports.push(args);
  const show = fixture.plugin.showExcerptActions;
  fixture.plugin.showExcerptActions = (...args) => { menus.push(args); show(...args); };
  await fixture.view.onOpen();
  assert.equal(button(fixture.view, '导出筛选结果（2）'), undefined);
  search(fixture.view, '乙');
  button(fixture.view, '导出筛选结果（1）').dispatchEvent(new Event('click'));
  assert.equal(button(fixture.view, '导出全部'), undefined);
  const actions = allNodes(fixture.view.contentEl).filter(el => el.className === 'inkstone-excerpt-actions');
  actions[0].dispatchEvent(new Event('click'));
  await fixture.items.get('导出全部（2）')();
  actions[1].dispatchEvent(new Event('click'));
  assert.equal(fixture.items.has('导出全部（2）'), false);
  assert.equal(exports[0][0], fixture.context);
  assert.deepEqual(Array.from(exports[0][1]), [fixture.context.records[1]]);
  assert.equal(exports[1][0], fixture.context);
  assert.equal(exports[1][1], undefined);
  assert.equal(menus.length, 2);
  for (const [,context,records] of menus) {
    assert.equal(context, fixture.context);
    assert.deepEqual(Array.from(records), [fixture.context.records[1]]);
  }
  assert.equal(menus[1][3], true);
  search(fixture.view, 'missing');
  assert.equal(button(fixture.view, '导出筛选结果（0）').disabled, true);
  assert.equal(fixture.view.controls.more.disabled, false);
});

test('long notes group by nested headings, retain duplicate sections and reopen matches during search', async () => {
  const fixture = setup();
  const metadata = fixture.plugin.app.metadataCache = new Events();
  let reads = 0;
  fixture.plugin.headingsFor = () => {
    reads++;
    return [['第一章',1,15], ['结论',2,35], ['结论',2,75]].map(([heading,level,offset]) => ({heading,level,position:{start:{offset}}}));
  };
  const records = Array.from({length:12}, (_,i) => record(i*10,'underline',null,'摘录' + i));
  await fixture.view.onOpen();
  assert.equal(reads, 0);
  fixture.setContext({...fixture.context, records, snapshot:'long'});
  fixture.view.render();
  const groups = () => allNodes(fixture.view.contentEl).filter(node => node.tagName === 'details');
  assert.deepEqual(groups().map(node => node.children[0].textContent), ['正文开头','第一章','第一章 › 结论','第一章 › 结论']);
  assert.deepEqual(groups().map(node => node.children[0].children[0].textContent), ['2','2','4','4']);
  const first = groups()[0];
  first.open = false;
  first.dispatchEvent(new Event('toggle'));
  search(fixture.view,'摘录');
  assert.ok(groups().every(group => group.open));
  search(fixture.view,'');
  assert.equal(groups()[0].open, false);
  assert.equal(reads, 1);
  metadata.emit('changed',{path:fixture.context.filePath});
  assert.equal(reads, 2);
  await fixture.view.onClose();
  assert.equal(metadata.handlers.size, 0);
});

test('native highlights have their own filter, source and copy actions but no mutation controls', async () => {
  const fixture = setup();
  const native = {...record(90,'highlight','yellow','原生内容'), native:true};
  fixture.setContext({...fixture.context, records:[...fixture.context.records, native]});
  await fixture.view.onOpen();
  const filter = fixture.view.controls.filter;
  filter.value = 'native';
  filter.dispatchEvent(new Event('change'));
  assert.equal(cards(fixture.view).length, 1);
  assert.match(text(cards(fixture.view)[0]), /原生高亮（只读）/);
  assert.ok(button(fixture.view,'定位原文'));
  assert.equal(button(fixture.view,'编辑'), undefined);
  assert.equal(button(fixture.view,'删除'), undefined);
  allNodes(cards(fixture.view)[0]).find(el => el.textContent === '⋯').dispatchEvent(new Event('click'));
  assert.equal(fixture.items.has('删除标注'), false);
  assert.ok(fixture.items.has('复制原文链接'));
  filter.value = 'yellow';
  filter.dispatchEvent(new Event('change'));
  assert.equal(cards(fixture.view).length, 1);
  assert.doesNotMatch(text(cards(fixture.view)[0]), /原生内容/);
});

test('the latest exported note offers its source only on the correct empty note', async () => {
  const fixture = setup();
  fixture.plugin.lastExport = {path:'摘录.md',sourcePath:fixture.context.filePath,count:9};
  let returned = 0;
  fixture.plugin.returnToSource = () => returned++;
  fixture.setContext({...fixture.context,filePath:'摘录.md',records:[]});
  await fixture.view.onOpen();
  assert.match(text(fixture.view.contentEl), /已导出 9 条标注/);
  button(fixture.view,'返回原笔记').dispatchEvent(new Event('click'));
  assert.equal(returned, 1);
  fixture.setContext({...fixture.context,filePath:'其他.md'});
  fixture.view.render();
  assert.equal(button(fixture.view,'返回原笔记'),undefined);
});

test('copy actions distinguish plain text, Markdown and the checked source link', async () => {
  const items = new Map(), copied = [], notices = [];
  class Menu {
    addItem(setup) {
      const item = {setTitle(title) { this.title = title; return this; }, setIcon() { return this; }, onClick(action) { items.set(this.title, action); }};
      setup(item);
    }
    showAtPosition() {}
  }
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/views.cjs'),'utf8'), {
    module,require:()=>({ Menu, Notice:class {constructor(value) {notices.push(value);}} }),
  });
  const {plugin,context} = setup();
  plugin.t = (key, params) => key.replace('{count}',params?.count);
  plugin.copyExcerpts = (source,records,plain) => copied.push([source,records,plain]);
  plugin.assertCurrent = source => assert.equal(source,context);
  plugin.sourceLinkFor = () => '[[阅读/笔记#章节]]';
  module.exports.registerExcerptActions(plugin);
  const anchor = {ownerDocument:{defaultView:{navigator:{clipboard:{writeText:value=>copied.push(value)}}}},getBoundingClientRect:()=>({left:1,bottom:2})};
  const records = context.records.slice(0,1);
  plugin.showExcerptActions(anchor,context,records,true);
  await items.get('复制 Markdown（1）')();
  await items.get('复制纯文本（1）')();
  await items.get('复制原文链接')();
  assert.deepEqual(copied,[[context,records,false],[context,records,true],'[[阅读/笔记#章节]]']);
  plugin.assertCurrent = () => {throw new Error('stale');};
  await items.get('复制原文链接')();
  assert.equal(copied.length,3);
  assert.equal(notices.at(-1),'stale');
});
