'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture() {
  const notices = [], jumps = [];
  let modal, command;
  class FuzzySuggestModal {
    setPlaceholder(text) { this.placeholder = text; }
    open() { modal = this; }
    onClose() {}
  }
  const api = { module: { exports: {} }, require(name) {
    assert.equal(name, 'obsidian');
    return { FuzzySuggestModal, Notice: class { constructor(text) { notices.push(text); } } };
  } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/chapters.cjs'), 'utf8'), api);
  const view = { file: { path: 'book.md' }, leaf: {} };
  const context = { view, snapshot: '序\n# 甲\n正文\n## 乙\n末尾', filePath: view.file.path, records: [0, 2, 6, 14].map(from => ({ from })) };
  const workspace = { activeLeaf: view.leaf };
  const plugin = {
    app: { workspace }, active: true, modals: new Set(), t: source => source,
    headingsFor: () => [{ heading: '甲', position: { start: { line: 1, offset: 2 } } }, { heading: '乙', position: { start: { line: 3, offset: 9 } } }],
    getAnnotationContext: () => context, reading: { jumpToChapter: (...params) => jumps.push(params) },
    addCommand: value => { command = value; },
  };
  api.module.exports.registerChapters(plugin);
  command.callback();
  return { plugin, view, context, workspace, modal, notices, jumps };
}

test('each annotation counts once, including the preface and nested headings', () => {
  const { plugin, view, context, modal, jumps } = fixture();
  const items = modal.getItems();
  assert.deepEqual(Array.from(items, item => [item.title, item.count]), [['开头', 1], ['甲', 2], ['乙', 1]]);
  modal.onChooseItem(items[2]);
  assert.deepEqual(jumps, [[view, 3, 9 / context.snapshot.length]]);
  modal.onClose();
  assert.equal(plugin.modals.size, 0);
});

test('a stale picker never scrolls a changed file or a different pane', () => {
  for (const change of ['file', 'snapshot', 'pane', 'unload']) {
    const { plugin, view, context, workspace, modal, notices, jumps } = fixture();
    if (change === 'file') view.file = { path: 'different.md' };
    if (change === 'snapshot') context.snapshot = 'edited';
    if (change === 'pane') workspace.activeLeaf = {};
    if (change === 'unload') plugin.active = false;
    modal.onChooseItem(modal.getItems()[1]);
    assert.equal(jumps.length, 0);
    assert.equal(notices.length, 1);
  }
});
