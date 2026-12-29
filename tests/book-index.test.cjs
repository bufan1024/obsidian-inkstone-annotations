'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const library = require('../src/library.cjs');
const { registerBookIndex } = require('../src/book-index.cjs');

test('index uses native chapter links, optional subfolders and skips previous indices', () => {
  const plugin = {
    t: key => key,
    app: { metadataCache: { getFileCache: file => file.classes && { frontmatter: { cssclasses: file.classes } } } },
  };
  let command, toggle, refreshes = 0;
  registerBookIndex(plugin, { ...library, registerFolderNote(owner, spec) { assert.equal(owner, plugin); command = spec; } });
  assert.equal(command.id, 'create-book-index');
  class Setting {
    setName() { return this; }
    addToggle(fn) { fn({ setValue() { return this; }, onChange(handler) { toggle = handler; } }); }
  }
  const md = (path, classes) => ({ path, extension: 'md', classes });
  const folder = { children: [
    md('10.md'), md('2.md'), md('阅读目录.md', 'inkstone-book-index'), md('旧目录.md', ['other', 'inkstone-book-index']),
    { path: '1.jpg', extension: 'jpg' },
    { children: [md('3/10.md'), md('3/2.md', ['inkstone-comic'])] },
  ] };
  const note = command.prepare(folder, '章节', null, Setting, () => { refreshes++; });
  assert.equal(note.filename, '阅读目录');
  assert.deepEqual(note.files().map(file => file.path), ['2.md', '10.md']);
  toggle(true);
  assert.equal(refreshes, 1);
  assert.deepEqual(note.files().map(file => file.path), ['2.md', '3/2.md', '3/10.md', '10.md']);
  assert.equal(note.render(['[[2]]', '[第二章](3/2.md)']), '---\ncssclasses:\n  - inkstone-book-index\n---\n\n# 章节\n\n1. [[2]]\n2. [第二章](3/2.md)\n');
});
