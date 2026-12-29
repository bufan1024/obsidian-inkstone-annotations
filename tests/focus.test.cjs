'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture(panes = 1) {
  const api = { module: { exports: {} }, require(name) { assert.equal(name, 'obsidian'); return { Notice: class {} }; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/focus.cjs'), 'utf8'), api);
  const events = {}, keys = new Map(), state = { overlay: false };
  const doc = {
    addEventListener: (name, handler) => keys.set(name, handler),
    removeEventListener: name => keys.delete(name),
    querySelector: () => state.overlay,
  };
  const classes = () => {
    const set = new Set(['user-style']);
    return { add: name => set.add(name), remove: name => set.delete(name), all: () => Array.from(set) };
  };
  const root = { classList: classes(), querySelectorAll: () => Array.from({ length: panes }, () => ({ clientHeight: 500 })) };
  const pane = {
    ownerDocument: doc, isConnected: true, closest: () => root, classList: classes(),
    createEl(tag, options) {
      assert.equal(tag, 'button');
      assert.equal(options.text, '退出专注');
      state.button = { ownerDocument: doc, addEventListener: (name, fn) => { state.click = fn; }, remove: () => { state.button = null; } };
      return state.button;
    },
  };
  const view = { containerEl: pane, file: { path: 'story.md' }, leaf: {} };
  const workspace = { activeLeaf: view.leaf, on(name, callback) { events[name] = callback; } };
  api.module.exports.registerFocus({
    app: { workspace }, registerEvent() {}, register: fn => { state.stop = fn; },
    currentView: () => view, t: key => key, addCommand(command) { state.toggle = command.callback; },
  });
  const restored = () => {
    assert.deepEqual(pane.classList.all(), ['user-style']);
    assert.deepEqual(root.classList.all(), ['user-style']);
    assert.equal(state.button, null);
    assert.equal(keys.size, 0);
  };
  return { pane, view, root, workspace, state, keys, restored, events, doc };
}

test('temporary focus exits through button, command or Esc; dialogs have priority', () => {
  const { state, keys, restored, pane, root } = fixture();
  state.toggle();
  assert.ok(pane.classList.all().includes('inkstone-reading-focus'));
  assert.ok(root.classList.all().includes('inkstone-reading-workspace'));
  state.overlay = true;
  keys.get('keydown')({ key: 'Escape' });
  assert.ok(state.button);
  state.overlay = false;
  keys.get('keydown')({ key: 'Escape' });
  restored();
  state.toggle();
  state.toggle();
  restored();
  state.toggle();
  state.click();
  restored();
});

test('focus respects split panes, note changes, popout close and plugin unloading', () => {
  for (const event of ['active-leaf-change', 'file-open', 'layout-change', 'window-close', 'unload']) {
    const { state, events, view, workspace, restored, root, doc } = fixture(2);
    state.toggle();
    assert.deepEqual(root.classList.all(), ['user-style']);
    if (event === 'active-leaf-change') workspace.activeLeaf = {};
    if (event === 'file-open') view.file = { path: 'new.md' };
    if (event === 'layout-change') view.containerEl.isConnected = false;
    if (event === 'unload') state.stop();
    else events[event](null, { document: doc });
    restored();
  }
});

test('opening a split in focused mode restores the workspace even when the active leaf stays put', () => {
  const {state, events, root, restored} = fixture();
  state.toggle();
  root.querySelectorAll = () => [{clientHeight: 500}, {clientHeight: 500}];
  events['layout-change']();
  restored();
});
