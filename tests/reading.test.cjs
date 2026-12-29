'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const heading = (name, line) => ({ heading: name, position: { start: { line } } });

function fixture(settings = {}) {
  const events = {}, commands = {}, listeners = {}, notices = [], saves = [], timers = new Map();
  let next = 0, cleanup, render, modal;
  const makeButton = () => ({
    addEventListener(name, handler) { this[name] = handler; },
    remove() { this.removed = true; },
  });
  class Modal {
    open() {
      modal = this;
      this.rows = [];
      this.titleEl = { setText() {} };
      this.contentEl = {
        classList: { add() {} }, createEl() {},
        createDiv: () => {
          const row = { buttons: [], remove() {}, createEl() { const button = makeButton(); this.buttons.push(button); return button; } };
          this.rows.push(row);
          return row;
        },
      };
      this.onOpen();
    }
    close() { this.onClose(); }
  }
  class MarkdownView {}
  const doc = { querySelectorAll: () => [], querySelector: () => null, createElement: makeButton };
  const scope = {
    module: { exports: {} }, document: doc,
    setTimeout(fn) { timers.set(++next, fn); return next; }, clearTimeout: id => timers.delete(id),
    require(name) {
      assert.equal(name, 'obsidian');
      return { MarkdownView, Modal, Notice: class { constructor(text) { notices.push(text); } } };
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/reading.cjs'), 'utf8'), scope);
  const node = { getBoundingClientRect: () => ({ top: -25, bottom: 175, height: 200 }) };
  const scroller = {
    scrollHeight: 1300, clientHeight: 300, scrollTop: 200, contains: () => true,
    getBoundingClientRect: () => ({ top: 0 }), querySelectorAll: () => [node],
  };
  const text = { source: '# A\n\n![[book/pages/p01.jpg]]\n\n# B\n\n下一章' };
  const file = { path: '目录/book.md', extension: 'md' };
  const view = Object.assign(new MarkdownView(), {
    file, containerEl: { ownerDocument: doc }, contentEl: { querySelector: () => scroller, querySelectorAll: () => [] },
    getMode: () => 'preview', getViewData: () => text.source,
    getEphemeralState: () => ({ scroll: 2.1 }), setEphemeralState(state) { this.lastMove = state; },
  });
  view.leaf = { view };
  const on = (name, cb) => { events[name] = cb; };
  const workspace = { on, onLayoutReady: fn => fn(), activeLeaf: view.leaf, getActiveViewOfType: () => view, getLeavesOfType: () => [view.leaf] };
  const metadataCache = {
    getFileCache: () => ({ headings: [heading('A', 0), heading('B', 4)] }),
    getFirstLinkpathDest: target => target === 'book' ? file : null,
  };
  const plugin = {
    active: true, settings, modals: new Set(), sections: new WeakMap(),
    app: { workspace, metadataCache, vault: { on, getAbstractFileByPath: value => value === file.path ? file : null } },
    currentView: () => view, addCommand(command) { commands[command.id] = command.callback; },
    t: (key, params) => key.replace(/\{(\w+)\}/g, (_, name) => params[name]),
    saveData: async data => saves.push(JSON.parse(JSON.stringify(data))),
    registerEvent() {}, register: cb => { cleanup = cb; }, registerMarkdownPostProcessor: cb => { render = cb; },
    registerDomEvent: (_, name, cb) => { listeners[name] = cb; },
  };
  plugin.sections.set(node, { context: { sourcePath: file.path, getSectionInfo: () => ({ lineStart: 2 }) } });
  const controller = scope.module.exports.registerReading(plugin);
  function tick() { for (const fn of [...timers.values()]) fn(); }
  function scroll() {
    listeners.wheel({ type: 'wheel', target: scroller });
    listeners.scroll({ target: scroller });
  }
  return { commands, listeners, events, saves, notices, timers, cleanup, render, controller, settings, scope, plugin,
    scroller, view, file, text, workspace, metadataCache, tick, scroll, doc, getModal: () => modal };
}

test('progress requires opt-in and manual scrolling; repeated movements are debounced', async () => {
  const { commands, controller, scroll, tick, scroller, listeners, saves, settings, timers } = fixture();
  scroll();
  tick();
  assert.equal(saves.length, 0);
  await controller.setEnabled(true);
  listeners.scroll({ target: scroller });
  tick();
  assert.equal(saves.length, 1);
  scroll();
  scroller.scrollTop = 420;
  scroll();
  assert.equal(timers.size, 1);
  tick();
  assert.equal(saves.length, 2);
  const mark = settings.readingHistory[0];
  assert.equal(mark.ratio, 0.42);
  assert.equal(mark.line, 2);
  assert.equal(mark.fraction, 0.125);
  assert.equal(JSON.stringify(mark).includes('p01.jpg'), false);
  scroller.scrollTop = 100;
  await commands['resume-reading']();
  assert.equal(scroller.scrollTop, 100); // the visible image is already at the recorded offset
  listeners.scroll({ target: scroller });
  tick();
  assert.equal(saves.length, 2, 'programmatic movement cannot replace saved progress');
});

test('chapter and image hints survive inserted text; missing chapter and image fall back to ratio', async () => {
  const { controller, view, tick, commands, scroller, text, metadataCache } = fixture({ rememberProgress: true });
  controller.recordPage(view);
  tick();
  scroller.querySelectorAll = () => [];
  text.source = '前言\n# A\n另加一段\n\n![[book/pages/p01.jpg]]';
  metadataCache.getFileCache = () => ({ headings: [heading('A', 1)] });
  await commands['resume-reading']();
  assert.equal(view.lastMove.scroll, 4.125);
  text.source = '前言\n# A\n没有原来的图片';
  await commands['resume-reading']();
  assert.equal(view.lastMove.scroll, 1);
  metadataCache.getFileCache = () => ({});
  scroller.scrollTop = 500;
  await commands['resume-reading']();
  assert.equal(scroller.scrollTop, 200);
});

test('stacked comic spreads follow the visible page even if another chapter repeats the image', async () => {
  const { view, text, plugin, settings, scroll, tick, scroller, commands, metadataCache } = fixture({ rememberProgress: true });
  text.source = '# A\n> [!comic-spread]\n> ![[first.png]]\n>\n> ![[second.png]]\n# B\n![[second.png]]';
  const node = scroller.querySelectorAll()[0];
  node.querySelectorAll = () => [
    { getBoundingClientRect: () => ({ top: -250, bottom: -50, height: 200 }) },
    { getBoundingClientRect: () => ({ top: -50, bottom: 150, height: 200 }) },
  ];
  plugin.sections.set(node, { context: { sourcePath: view.file.path, getSectionInfo: () => ({ lineStart: 1, lineEnd: 4, text: text.source }) } });
  metadataCache.getFileCache = () => ({ headings: [heading('A', 0), heading('B', 5)] });
  scroll();
  tick();
  assert.equal(settings.readingHistory[0].line, 4);
  assert.equal(settings.readingHistory[0].fraction, 0.25);
  scroller.querySelectorAll = () => [];
  text.source = '# A\n另一个画面\n# B\n> ![[second.png]]';
  metadataCache.getFileCache = () => ({ headings: [heading('A', 0), heading('B', 2)] });
  await commands['resume-reading']();
  assert.equal(view.lastMove.scroll, 0);
});

test('session return is independent of progress and does not scroll an unrelated file', async () => {
  const { controller, view, commands, notices, scroller, saves } = fixture();
  scroller.scrollTop = 0;
  controller.jumpToChapter(view, 4, 0.7);
  assert.equal(view.lastMove.scroll, 4);
  scroller.scrollTop = 730;
  view.file.path = 'other.md';
  await commands['return-to-reading']();
  assert.equal(scroller.scrollTop, 730);
  view.file.path = '目录/book.md';
  await commands['return-to-reading']();
  assert.equal(scroller.scrollTop, 0);
  await commands['return-to-reading']();
  assert.equal(notices.length, 2);
  assert.equal(saves.length, 0);
});

test('pausing, clearing and unloading cancel pending saves without recording future movement', async () => {
  const { controller, settings, scroll, tick, cleanup, saves, timers } = fixture({ rememberProgress: true });
  scroll();
  tick();
  scroll();
  await controller.setEnabled(false);
  tick();
  assert.equal(settings.readingHistory.length, 1);
  await controller.setEnabled(true);
  scroll();
  await controller.clearHistory();
  tick();
  assert.equal(settings.readingHistory.length, 0);
  scroll();
  cleanup();
  assert.equal(timers.size, 0);
  tick();
  assert.equal(saves.at(-1).readingHistory.length, 0);
});

test('recent list caps and deduplicates entries, follows renamed folders and forgets individual notes', async () => {
  const readingHistory = [{ path: '目录/book.md', ratio: 2 }, { path: '目录/book.md', ratio: 0 }, null, { path: 'bad', ratio: NaN },
    ...Array.from({ length: 80 }, (_, n) => ({ path: '目录2/' + n + '.md', ratio: 0.2 }))];
  const { settings, events, commands, getModal, plugin } = fixture({ readingHistory, rememberProgress: true });
  assert.equal(settings.readingHistory.length, 60);
  assert.equal(settings.readingHistory[0].ratio, 1);
  events.rename({ path: '新目录' }, '目录');
  assert.equal(settings.readingHistory[0].path, '新目录/book.md');
  assert.equal(settings.readingHistory[1].path, '目录2/0.md');
  events.delete({ path: '目录2' });
  assert.equal(settings.readingHistory.length, 1);
  await commands['recent-reading']();
  getModal().rows[0].buttons[1].click();
  assert.equal(settings.readingHistory.length, 0);
  assert.equal(plugin.modals.size, 0);
});

test('native link jumps do not start recording, and shelf resume only matches the saved chapter', () => {
  const { render, doc, scroller, scroll, tick, listeners, saves } = fixture({ rememberProgress: true });
  scroll();
  listeners.pointerdown({ type: 'pointerdown', target: {} });
  scroller.scrollTop = 800;
  listeners.scroll({ target: scroller });
  tick();
  assert.equal(saves[0].readingHistory[0].ratio, 0.2);
  scroll();
  tick();
  const shown = [];
  const links = ['book#A', 'book#B', 'missing', 'book'].map(target => ({
    getAttribute: () => target, ownerDocument: doc, closest: () => null, after(button) { shown.push([target, button.textContent]); },
  }));
  render({ querySelectorAll: () => links }, { sourcePath: 'index.md' });
  assert.deepEqual(shown, [['book#A', '续读 80%'], ['book', '续读 80%']]);
});

test('leaving an in-flight resume never scrolls the newly selected note', async () => {
  const { commands, view, workspace, scroller } = fixture({ rememberProgress: true, readingHistory: [{ path: '目录/book.md', ratio: .6 }] });
  workspace.revealLeaf = async () => { workspace.activeLeaf = { view: {} }; };
  workspace.activeLeaf = { view: {} };
  await commands['resume-reading']();
  assert.equal(scroller.scrollTop, 200);
  assert.equal(view.lastMove, undefined);
});

test('a finished comic resumes at its original page after more chapters are appended', async () => {
  const { text, scroller, scroll, tick, settings, commands, view, metadataCache } = fixture({ rememberProgress: true });
  text.source = '# 第一话\n\n![[page1.jpg]]';
  metadataCache.getFileCache = () => ({ headings: [heading('第一话', 0)] });
  scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight;
  scroll();
  tick();
  assert.equal(settings.readingHistory[0].ratio, 1);
  text.source += '\n\n# 第二话\n\n![[page2.jpg]]\n\n![[page3.jpg]]';
  metadataCache.getFileCache = () => ({ headings: [heading('第一话', 0), heading('第二话', 4)] });
  scroller.querySelectorAll = () => [];
  scroller.scrollTop = 0;
  scroller.scrollHeight = 4000;
  await commands['resume-reading']();
  assert.equal(view.lastMove.scroll, 2.125);
  assert.notEqual(scroller.scrollTop, 3700);
});

test('nested shelf links require the unique saved chapter path and a current heading cache', () => {
  const { metadataCache, render, doc, text, scroll, tick } = fixture({ rememberProgress: true });
  const h = (name, line, level) => ({ ...heading(name, line), level });
  const headings = [h('A', 0, 1), h('B', 1, 2), h('C', 3, 1), h('B', 4, 2)];
  metadataCache.getFileCache = () => ({ headings });
  text.source = '# A\n## B\n![[p.jpg]]\n# C\n## B\n![[q.jpg]]';
  scroll();
  tick();
  function shown() {
    const result = [];
    const links = ['book#A#B', 'book#C#B', 'book#B#other', 'book#A#C'].map(target => ({
      getAttribute: () => target, ownerDocument: doc, closest: () => null, after() { result.push(target); },
    }));
    render({ querySelectorAll: () => links }, { sourcePath: 'index.md' });
    return result;
  }
  assert.deepEqual(shown(), ['book#A#B']);
  headings.push(h('A', 6, 1), h('B', 7, 2));
  assert.deepEqual(shown(), []);
  metadataCache.getFileCache = () => null;
  assert.deepEqual(shown(), []);
});
