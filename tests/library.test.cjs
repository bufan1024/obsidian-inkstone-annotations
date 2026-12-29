'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { comicFiles, comicMarkdown, messages } = require('../src/library.cjs');

const translate = (key, params = {}) => key.replace(/\{(\w+)\}/g, (_, name) => params[name]);
const file = name => ({ name, path: '第十话/' + name, basename: name.slice(0, name.lastIndexOf('.')), extension: name.split('.').pop() });

test('only direct images enter the chapter, with natural sorting and an optional named cover', () => {
  const folder = { children: ['10.png', '2.JPG', 'cover.jpeg', '1.webp', '索引.md', '07.avif'].map(file) };
  folder.children.push({ children: [file('3.png')] });
  const original = [...folder.children];
  assert.deepEqual(comicFiles(folder, true).map(f => f.name), ['cover.jpeg', '1.webp', '2.JPG', '07.avif', '10.png']);
  assert.deepEqual(comicFiles(folder, false).map(f => f.name), ['1.webp', '2.JPG', '07.avif', '10.png', 'cover.jpeg']);
  assert.deepEqual(folder.children, original);
});

test('RTL pairs preserve source order, cover, odd tail and both native link formats', () => {
  const links = ['[[封面.jpg]]', '![[1.jpg]]', '[2](2%20a.jpg)', '[[3.jpg]]'];
  const text = comicMarkdown('第 [一] 话', links, { mode: 'rtl', fit: true, cover: true }, translate);
  assert.match(text, /^---\ncssclasses:\n  - inkstone-comic-spread\n  - inkstone-comic-rtl\n  - inkstone-comic-fit\n---/);
  assert.ok(text.includes('# 第 \\[一\\] 话'));
  assert.ok(text.includes('> [!comic-spread] 封面\n> ![[封面.jpg]]\n\n> [!comic-spread] 第 1–2 页\n> ![[1.jpg]]\n>\n> ![2](2%20a.jpg)\n\n> [!comic-spread] 第 3 页\n> ![[3.jpg]]\n'));
  assert.equal(links.length, 4);
});

test('strip layout ignores fit, and no-cover mode starts pairing on the first page', () => {
  const links = ['[[1.jpg]]', '[[2.jpg]]'];
  const strip = comicMarkdown('一卷', links, { mode: 'strip', fit: true }, translate);
  assert.match(strip, /inkstone-comic-strip/);
  assert.doesNotMatch(strip, /comic-fit|comic-spread/);
  assert.ok(strip.endsWith('![[1.jpg]]\n\n![[2.jpg]]\n'));
  const fit = comicMarkdown('一卷', links, { mode: 'pages', fit: true }, translate);
  assert.match(fit, /inkstone-comic-fit/);
  const spread = comicMarkdown('一卷', links, { mode: 'spread', cover: false }, (key, params) => translate(messages[key], params));
  assert.ok(spread.includes('> [!comic-spread] Pages 1–2\n> ![[1.jpg]]\n>\n> ![[2.jpg]]'));
  assert.doesNotMatch(spread, /Cover|comic-rtl/);
});

function fixture() {
  const notices = [], writes = [], opened = [], modals = new Set(), commands = [];
  const root = { path: '/', children: [] };
  const folder = { name: '第十话', path: '第十话', children: [file('2.png'), file('1.png')] };
  const taken = new Set(['第十话/第十话 - 漫画章节.md']);
  class Modal {
    constructor() { this.contentEl = { createEl() { return { setText(value) { this.text = value; } }; }, empty() {} }; }
    open() { this.onOpen(); }
    close() { this.onClose(); }
    onOpen() {}
    onClose() {}
    setPlaceholder() {}
  }
  class Control {
    addOptions() { return this; }
    setValue() { return this; }
    onChange() { return this; }
    setButtonText() { return this; }
    setCta() { return this; }
    onClick(fn) { this.click = fn; return this; }
    setDisabled(value) { this.disabled = value; }
  }
  class Setting {
    setName() { return this; }
    setDesc() { return this; }
    addToggle(fn) { fn(new Control()); return this; }
    addButton(fn) { fn(new Control()); return this; }
    addDropdown(fn) { fn(new Control()); return this; }
  }
  class Notice { constructor(message) { notices.push(message); } }
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/library.cjs'), 'utf8'), {
    module,
    require(name) { assert.equal(name, 'obsidian'); return { Modal, FuzzySuggestModal: Modal, Notice, Setting }; },
  });
  const plugin = {
    active: true, modals, t: translate,
    addLocalizedCommand(command) { commands.push(command); },
    uniqueExcerptPath(base) { return base + (taken.has(base + '.md') ? '-2.md' : '.md'); },
    app: {
      vault: {
        getRoot: () => root, getAllLoadedFiles: () => [root, folder, ...folder.children],
        getAbstractFileByPath: source => source === folder.path && folder,
        async create(dest, text) { assert.ok(!taken.has(dest)); writes.push({ dest, text }); return { path: dest }; },
      },
      fileManager: { generateMarkdownLink(source, dest) { assert.equal(dest, '第十话/第十话 - 漫画章节-2.md'); return '[[' + source.name + ']]'; } },
      workspace: { getLeaf: () => ({ openFile: async note => opened.push(note.path) }) },
    },
  };
  module.exports.registerLibrary(plugin);
  assert.equal(commands[0].id, 'create-comic-chapter');
  commands[0].callback();
  const [picker] = modals;
  assert.deepEqual([...picker.getItems()], [root, folder]);
  picker.onChooseItem(folder);
  picker.close();
  const [dialog] = modals;
  return { plugin, folder, dialog, notices, writes, opened };
}

test('a preview creates nothing and a double submit makes just one new, non-overwriting note', async () => {
  const { dialog, writes, opened } = fixture();
  assert.equal(writes.length, 0);
  assert.equal(dialog.destination.text, '第十话/第十话 - 漫画章节-2.md');
  await Promise.all([dialog.create.click(), dialog.create.click()]);
  assert.equal(writes.length, 1);
  assert.ok(writes[0].text.endsWith('![[1.png]]\n\n![[2.png]]\n'));
  assert.deepEqual(opened, ['第十话/第十话 - 漫画章节-2.md']);
});

test('a changed source requires a fresh confirmation, and cancellation never writes', async () => {
  const { folder, dialog, notices, writes } = fixture();
  folder.children.push(file('3.png'));
  await dialog.create.click();
  assert.equal(writes.length, 0);
  assert.match(notices[0], /重新确认/);
  assert.match(dialog.summary.text, /共 3 项/);
  dialog.close();
  await dialog.create.click();
  assert.equal(writes.length, 0);
});

test('an empty or moved folder cannot create a chapter', async () => {
  const { folder, dialog, notices, writes } = fixture();
  folder.children = [];
  await dialog.create.click();
  assert.ok(dialog.create.disabled);
  folder.path = '改名';
  await dialog.create.click();
  assert.match(notices.at(-1), /重新选择/);
  assert.equal(writes.length, 0);
});
