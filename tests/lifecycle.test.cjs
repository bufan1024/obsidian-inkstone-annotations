'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../src/core.cjs');

function fixture() {
  const settings = [], opened = [], dialogs = [];
  class Modal {
    constructor() {
      this.buttons = [];
      this.titleEl = { setText: title => { this.title = title; } };
      this.contentEl = {
        createEl: (tag, options) => { this.text = options.text; },
        createDiv: () => ({
          createEl: (tag, {text, cls}) => {
            assert.equal(tag, 'button');
            const button = { label: text, cls, addEventListener(type, fn) { this[type] = fn; } };
            this.buttons.push(button);
            return button;
          },
        }),
        empty() {},
      };
    }
    open() { dialogs.push(this); this.onOpen(); }
    close() { this.onClose(); }
  }
  class Setting {
    constructor() { settings.push(this); }
    setName(name) { this.name = name; return this; }
    setDesc() { return this; }
    setHeading() { this.heading = true; return this; }
    addToggle(callback) { callback({ setValue() { return this; }, onChange() {} }); return this; }
    addDropdown(callback) {
      callback({ addOptions() { return this; }, setValue() { return this; }, onChange: fn => { this.change = fn; } });
      return this;
    }
    addTextArea(callback) { callback({ inputEl:{}, setValue() { return this; }, setPlaceholder() { return this; }, onChange() {} }); return this; }
    addText(callback) { callback({ setValue() { return this; }, setPlaceholder() { return this; }, onChange() {} }); return this; }
    addButton(callback) {
      const control = { setButtonText(label) { this.label = label; return this; }, setCta() { return this; },
        onClick(action) { this.click = action; return this; } };
      callback(control);
      (this.buttons ||= []).push(control);
      return this;
    }
  }
  const context = vm.createContext({
    window: { open: (...args) => opened.push(args) },
    annotationI18n: require('../src/i18n.cjs'),
    module: { exports: {} }, annotationCore: core, annotationViews: { VIEW_TYPE: 'inkstone-annotations-list' },
    require(name) {
      assert.equal(name, 'obsidian');
      return { Plugin: class {}, Modal, PluginSettingTab: class {}, Setting };
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/plugin.cjs'), 'utf8'), context);
  return { Plugin: context.module.exports, SettingsTab: vm.runInContext('AnnotationSettings', context), settings, opened, dialogs };
}

test('settings sections use native headings with their original names and keep the reading controls', () => {
  const { SettingsTab, settings } = fixture();
  const tab = new SettingsTab({}, { settings: { monochrome: false, toolbar: true } });
  const elements = [];
  tab.containerEl = {
    empty() { elements.length = 0; },
    createEl(tag, options) { elements.push({ tag, ...options }); },
  };
  tab.display();
  assert.deepEqual(settings.filter(setting => setting.heading).map(setting => setting.name), ['墨读阅读与标注', '阅读排版']);
  assert.deepEqual(settings.filter(setting => !setting.heading).map(setting => setting.name), ['墨水屏显示', '快捷标注条', '界面语言 / Interface language', '颜色含义', '黄色', '绿色', '蓝色', '粉色', '摘录模板', '显示原生高亮', '快速应用排版', '记住阅读进度', '清空阅读进度', '阅读行高', '阅读行宽', '恢复阅读预设', '支持墨读']);
  assert.equal(elements.some(element => /^h[1-6]$/.test(element.tag)), false);
  assert.match(elements.find(element => element.tag === 'p').text, /字号与字体/);
});

test('unloading does not detach workspace leaves and clears plugin-owned UI and reading overrides', () => {
  const { Plugin } = fixture();
  const plugin = new Plugin();
  const leaf = { state: { type: 'inkstone-annotations-list', group: 'user-sidebar-position' } };
  const leaves = [leaf];
  let detached = 0, closed = 0, disposed = 0, removed = 0;
  const clearedTimers = [], values = new Map([
    ['--inkstone-line-height', { value: '2', priority: '' }],
    ['--inkstone-line-width', { value: '32em', priority: '' }],
  ]);
  const classes = new Set(['inkstone-annotations-monochrome']);
  const doc = {
    defaultView: { clearTimeout: timer => clearedTimers.push(timer) },
    body: {
      classList: { remove: name => classes.delete(name) },
      style: {
        setProperty: (name, value, priority) => values.set(name, { value, priority }),
        removeProperty: name => values.delete(name),
      },
    },
  };
  Object.assign(plugin, {
    active: true,
    app: { workspace: { detachLeavesOfType() { detached++; leaves.length = 0; } } },
    modals: new Set(), documents: new Set([doc]),
    toolbars: new Map([[doc, { inkstoneDispose() { disposed++; }, remove() { removed++; } }]]),
    toolbarTimers: new Map([[doc, 42]]),
    readingOriginals: new Map([[doc, [
      { name: '--inkstone-line-height', value: '1.6', priority: 'important' },
      { name: '--inkstone-line-width', value: '', priority: '' },
    ]]]),
    recordCache: new Map([['note.md', { snapshot: 'cached note' }]]),
    lastAction: { view: leaf }, lastMarkdownView: leaf,
  });
  const modal = { close() { closed++; plugin.modals.delete(modal); } };
  plugin.modals.add(modal);

  plugin.onunload();

  assert.equal(detached, 0);
  assert.equal(leaves[0], leaf);
  assert.equal(leaves.length, 1);
  assert.equal(leaf.state.group, 'user-sidebar-position');
  assert.equal(plugin.active, false);
  assert.equal(closed, 1);
  assert.equal(plugin.modals.size, 0);
  assert.equal(disposed, 1);
  assert.equal(removed, 1);
  assert.equal(plugin.toolbars.size, 0);
  assert.deepEqual(clearedTimers, [42]);
  assert.equal(classes.has('inkstone-annotations-monochrome'), false);
  assert.deepEqual(values.get('--inkstone-line-height'), { value: '1.6', priority: 'important' });
  assert.equal(values.has('--inkstone-line-width'), false);
  assert.equal(plugin.recordCache.size, 0);
  assert.equal(plugin.lastAction, null);
  assert.equal(plugin.lastMarkdownView, null);
});

const repo = 'https://github.com/bufan1024/obsidian-inkstone';

async function start(f, data) {
  const plugin = new f.Plugin();
  plugin.active = true;
  plugin.modals = new Set();
  plugin.loadData = async () => data;
  plugin.saveData = async value => { f.saved = structuredClone(value); };
  await plugin.loadSettings();
  return plugin;
}

test('changing the language updates registered commands in place without losing shortcuts or user text', async () => {
  const f = fixture();
  const plugin = await start(f, {language: 'zh', colorLabels: {yellow: '原文'}});
  const registered = [];
  const button = { setAttribute(key, value) { this[key] = value; } };
  const mark = { ...button, textContent: '原文' };
  Object.assign(plugin, {
    app: {workspace: {getLeavesOfType: () => []}},
    addCommand(command) {
      command.name = 'Inkstone Annotations: ' + command.name;
      registered.push(command);
      return command;
    },
    commandLabels: [], toolbars: new Map(), documents: [{querySelectorAll: () => [mark]}],
    annotationRibbon: {...button}, pageButtons: [{button, label:'墨读：上一屏'}],
    refreshFocusLanguage() {}, reading: {refreshLinks() {}},
  });
  const callback = () => {};
  plugin.addLocalizedCommand({ id: 'annotate', name: '墨读：标注与想法', callback });
  const tab = new f.SettingsTab({}, plugin);
  tab.containerEl = {empty() { f.settings.length = 0; }, createEl() {}};
  tab.display();
  for (const language of ['en','zh','en']) {
    await f.settings.find(setting => setting.name.includes('Interface language')).change(language);
    const english = language === 'en';
    const label = english ? 'Inkstone: Annotations and thoughts' : '墨读：标注与想法';
    assert.equal(registered.length, 1);
    assert.equal(registered[0].id, 'annotate');
    assert.equal(registered[0].callback, callback);
    assert.equal(registered[0].name, 'Inkstone Annotations: ' + label);
    assert.equal(plugin.annotationRibbon['aria-label'], label);
    assert.equal(button.title, english ? 'Inkstone: Previous screen' : '墨读：上一屏');
    assert.equal(mark['aria-label'], english ? 'Edit annotation: 原文' : '编辑标注：原文');
    assert.equal(f.saved.language, language);
    assert.equal(f.saved.colorLabels.yellow, '原文');
    if (english) assert.doesNotMatch(f.settings.map(setting => setting.name).join(' '), /\p{Script=Han}/u);
  }
});

test('welcome waits for manual enable and stays dismissed after reading, closing, or re-enabling', async () => {
  for (const dismiss of ['开始阅读', 'close']) {
    const f = fixture();
    const plugin = await start(f, null);
    assert.equal(f.dialogs.length, 0);
    await Promise.all([plugin.onUserEnable(),plugin.onUserEnable()]);
    assert.equal(f.dialogs.length, 1);
    assert.equal(f.dialogs[0].title, '欢迎使用墨读');
    assert.match(f.dialogs[0].text,/GitHub.*Star/);
    if (dismiss === 'close') f.dialogs[0].close();
    else f.dialogs[0].buttons.find(button=>button.label===dismiss).click();
    assert.equal(plugin.modals.size,0);
    assert.equal(f.saved.welcomeSeen,true);
    const reloaded = await start(f,f.saved);
    await reloaded.onUserEnable();
    assert.equal(f.dialogs.length,1);
    assert.deepEqual(f.opened,[]);
  }
});

test('existing data, including legacy settings, skips welcome and remains untouched', async () => {
  for (const data of [{}, {language:'en',readingLineWidth:'48em'}, {welcomeSeen:true}]) {
    const f = fixture();
    const plugin = await start(f,data);
    await plugin.onUserEnable();
    assert.equal(f.dialogs.length,0);
    assert.equal(f.saved,undefined);
    assert.deepEqual(f.opened,[]);
    if (data.readingLineWidth) assert.equal(plugin.settings.readingLineWidth,'48em');
  }
});

test('only explicit support clicks open the main repository in either language', async () => {
  for (const language of ['zh','en']) {
    const f = fixture();
    const plugin = await start(f,null);
    plugin.settings.language = language;
    await plugin.onUserEnable();
    assert.deepEqual(f.opened,[]);
    const [startReading, support] = f.dialogs[0].buttons;
    assert.equal(startReading.cls,'mod-cta');
    assert.equal(startReading.label,language==='en'?'Start reading':'开始阅读');
    assert.equal(support.label,language==='en'?'☆ Support Inkstone':'☆ 支持墨读');
    support.click();
    assert.equal(plugin.modals.size,0);
    assert.deepEqual(f.opened,[[repo,'_blank','noopener,noreferrer']]);
    const tab = new f.SettingsTab({},plugin);
    tab.containerEl = {empty(){},createEl(){}};
    tab.display();
    assert.equal(f.opened.length,1);
    assert.equal(f.settings.at(-1).name,language==='en'?'Support Inkstone':'支持墨读');
    f.settings.at(-1).buttons[0].click();
    assert.deepEqual(f.opened[1],[repo,'_blank','noopener,noreferrer']);
  }
});

test('no welcome appears after unload or if the first-run marker cannot be saved', async () => {
  for (const mode of ['unload','failed']) {
    const f = fixture();
    const plugin = await start(f,null);
    plugin.saveData = async () => {
      if (mode === 'failed') throw new Error('read only');
      plugin.active=false;
    };
    await plugin.onUserEnable();
    assert.equal(f.dialogs.length,0);
    assert.deepEqual(f.opened,[]);
  }
});
