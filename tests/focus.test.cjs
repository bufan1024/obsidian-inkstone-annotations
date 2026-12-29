'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function fixture(panes = 1) {
  class Menu {
    constructor() { this.items = {}; }
    addItem(build) {
      const items = this.items;
      build({
        setTitle(label) { this.label = label; return this; },
        setIcon() { return this; }, setIsLabel() { return this; },
        onClick(callback) { items[this.label] = callback; },
      });
    }
    addSeparator() {}
    showAtPosition() { state.menu = this.items; }
  }
  const api = { module: { exports: {} }, require(name) { assert.equal(name, 'obsidian'); return { Notice: class {}, Menu }; } };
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
  const controls = {}, calls = [];
  const element = () => ({
    ownerDocument: doc, attr: {},
    createDiv({ cls } = {}) { return cls ? controls[cls] = element() : element(); },
    createEl(tag, { text, attr }) {
      assert.equal(tag, 'button');
      const button = { ...element(), attr,
        set textContent(value) { delete controls[this.label]; this.label = value; controls[value] = this; },
      };
      if (text) button.textContent = text;
      return button;
    },
    addEventListener(name, fn) { this[name] = fn; },
    setAttribute(key, value) { this.attr[key] = value; },
    getBoundingClientRect() { return {left: 10, bottom: 20}; },
    remove() { for (const key of Object.keys(controls)) delete controls[key]; },
  });
  const pane = { ...element(), isConnected: true, closest: () => root, classList: classes() };
  const view = { containerEl: pane, file: { path: 'story.md' }, leaf: {}, getViewType: () => 'markdown' };
  view.leaf.view = view;
  const workspace = { activeLeaf: view.leaf, on(name, callback) { events[name] = callback; } };
  const plugin = {
    active: true, app: { workspace }, registerEvent() {}, register: fn => { state.stop = fn; },
    currentView: () => view, t: key => key, addLocalizedCommand(command) { state.toggle = command.callback; },
    turnPage: direction => calls.push(direction), showReadingChapters: () => calls.push('chapters'),
    reading: { addChapterLinks() {}, canResume: () => state.history, canReturn: () => state.history,
      resumeCurrent: () => calls.push('resume'), returnToReading: () => calls.push('return') },
    previewReadingLayout: (view, panel, id, close) => {
      calls.push(id);
      const cancel = () => { close(); return true; };
      cancel.refreshLanguage = () => { state.previewLanguage = plugin.settings.language; };
      return cancel;
    },
  };
  const refreshLanguage = api.module.exports.registerFocus(plugin, { prose: ['舒适长文', '36em', '1.9'] });
  const restored = () => {
    assert.deepEqual(pane.classList.all(), ['user-style']);
    assert.deepEqual(root.classList.all(), ['user-style']);
    assert.deepEqual(controls, {});
    assert.equal(keys.size, 0);
  };
  return { pane, view, root, workspace, state, keys, restored, events, doc, controls, calls, Menu, plugin, refreshLanguage, messages: api.module.exports.messages };
}

test('changing language relabels open focus controls and preserves the current layout preview', () => {
  const { state, controls, plugin, refreshLanguage, messages, keys } = fixture();
  const {translate} = require('../src/i18n.cjs');
  plugin.settings = {language: 'zh'};
  plugin.t = key => plugin.settings.language === 'en' ? messages[key] || translate('en', key) : key;
  state.toggle();
  controls['阅读'].click();
  controls['更多'].click();
  state.menu['舒适长文']();
  const next = controls['下一屏'];
  plugin.settings.language = 'en';
  refreshLanguage();
  assert.equal(controls.Next, next);
  assert.equal(next.attr['aria-label'], 'Next screen');
  assert.equal(controls.Prev.attr['aria-label'], 'Previous screen');
  assert.equal(controls.Reading.attr['aria-expanded'], 'true');
  assert.equal(state.previewLanguage, 'en');
  assert.equal(controls['inkstone-reading-actions'].hidden, true);
  keys.get('keydown')({key:'Escape'});
  assert.equal(controls['inkstone-reading-actions'].hidden, false);
  controls.More.click();
  assert.deepEqual(Object.keys(state.menu), ['Long-form reading']);
  plugin.settings.language = 'zh';
  refreshLanguage();
  assert.equal(controls['下一屏'], next);
  assert.equal(next.attr['aria-label'], '下一屏');
  controls['退出专注'].click();
  refreshLanguage();
  assert.deepEqual(controls, {});
});

test('temporary focus exits through button, command or Esc; dialogs have priority', () => {
  const { state, keys, restored, pane, root, controls } = fixture();
  state.toggle();
  assert.ok(pane.classList.all().includes('inkstone-reading-focus'));
  assert.ok(root.classList.all().includes('inkstone-reading-workspace'));
  state.overlay = true;
  keys.get('keydown')({ key: 'Escape' });
  assert.ok(controls['退出专注']);
  state.overlay = false;
  keys.get('keydown')({ key: 'Escape' });
  restored();
  state.toggle();
  state.toggle();
  restored();
  state.toggle();
  controls['退出专注'].click();
  restored();
});

test('only the active note menu offers focus and its controls allow consecutive page turns', () => {
  const { Menu, view, events, controls, calls, state, keys, restored } = fixture();
  const menu = new Menu();
  events['file-menu'](menu, view.file, 'file-explorer');
  events['file-menu'](menu, view.file, 'more-options', {});
  events['file-menu'](menu, {}, 'more-options', view.leaf);
  assert.deepEqual(menu.items, {});
  events['file-menu'](menu, view.file, 'more-options', view.leaf);
  menu.items['墨读：专注阅读']();
  const actions = controls['inkstone-reading-actions'];
  assert.equal(actions.hidden, true);
  controls['阅读'].click();
  assert.equal(actions.hidden, false);
  assert.equal(controls['阅读'].attr['aria-expanded'], 'true');
  controls['下一屏'].click();
  controls['下一屏'].click();
  controls['上一屏'].click();
  controls['章节'].click();
  assert.deepEqual(calls, [1, 1, -1, 'chapters']);
  assert.equal(actions.hidden, false);
  controls['更多'].click();
  assert.deepEqual(Object.keys(state.menu), ['舒适长文']);
  state.history = true;
  controls['更多'].click();
  state.menu['从上次位置续读']();
  state.menu['返回阅读位置']();
  state.menu['舒适长文']();
  assert.deepEqual(calls.slice(4), ['resume', 'return', 'prose']);
  assert.equal(actions.hidden, true);
  keys.get('keydown')({key:'Escape'});
  assert.equal(actions.hidden, false);
  controls['阅读'].click();
  assert.equal(actions.hidden, true);
  controls['退出专注'].click();
  state.menu['从上次位置续读']();
  assert.equal(calls.length, 7, 'a stale menu cannot act on another note');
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
