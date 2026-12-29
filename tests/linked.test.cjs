'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {appendExcerpts, checkSource} = require('../src/linked.cjs');

function fixture() {
  const file = {path:'摘录.md',extension:'md'};
  const source = {path:'阅读/原文.md',extension:'md',stat:{mtime:1}};
  const context = {file:source,filePath:source.path,snapshot:'摘录原文'};
  const target = {file,path:file.path,snapshot:'前文\r\n保留\r\n'};
  const notes = new Map([[source,context.snapshot],[file,target.snapshot]]);
  const views = [];
  const vault = {
    getAbstractFileByPath: name => [file,source].find(item => item.path === name),
    getAllLoadedFiles: () => [file,source,{children:[]},{extension:'png'}],
    cachedRead: async item => notes.get(item),
    process: async (item,edit) => notes.set(item, edit(notes.get(item))),
  };
  const plugin = {active:true,app:{vault,workspace:{getLeavesOfType:()=>views}}};
  return {plugin,context,target,notes,views,vault};
}

test('atomic append retains target bytes, separates paragraphs, preserves CRLF and leaves the source untouched',async () => {
  const {plugin,context,target,notes} = fixture();
  await appendExcerpts(plugin,context,target,'摘录\n想法\n',()=>true);
  assert.equal(notes.get(target.file), target.snapshot + '\r\n摘录\r\n想法\r\n');
  assert.equal(notes.get(context.file),context.snapshot);
});

test('append refuses a stale, moved, unsaved or self-referential note and a dismissed confirmation',async () => {
  for (const scenario of ['source','target','unsaved','moved','self','cancel','unloaded']) {
    const {plugin,context,target,views,notes} = fixture();
    if (scenario === 'source') notes.set(context.file,'更新过');
    if (scenario === 'target') notes.set(target.file,'更新过');
    if (scenario === 'unsaved') views.push({view:{file:target.file,getMode:()=>'source',editor:{getValue:()=>'未保存'}}});
    if (scenario === 'moved') target.file.path = '移动.md';
    if (scenario === 'self') Object.assign(target,{file:context.file,path:context.filePath,snapshot:context.snapshot});
    if (scenario === 'unloaded') plugin.active = false;
    const before = Array.from(notes);
    await assert.rejects(appendExcerpts(plugin,context,target,'新摘录',()=>scenario !== 'cancel'), /笔记已变化/);
    assert.deepEqual(Array.from(notes),before,scenario);
  }
});

test('a stale sidebar capture cannot append if it changed while waiting for the atomic callback',async () => {
  const {plugin,context,target,notes} = fixture();
  context.view = {file:context.file};
  let checks = 0;
  plugin.assertCurrent = () => { if (++checks > 1) throw new Error('原文已变'); };
  await assert.rejects(appendExcerpts(plugin,context,target,'新摘录',()=>true), /原文已变/);
  assert.equal(notes.get(target.file),target.snapshot);
});

test('append checks every target pane, including a second editor and reading view', async () => {
  for (const mode of ['source','preview']) {
    const {plugin,context,target,notes,views} = fixture();
    const file = target.file;
    views.push({view:{file,getMode:()=>'source',editor:{getValue:()=>target.snapshot}}});
    views.push({view:{file,getMode:()=>mode,getViewData:()=>'不同步的预览',editor:{getValue:()=>'未保存'}}});
    await assert.rejects(appendExcerpts(plugin,context,target,'摘录',()=>true), /目标笔记已变化/);
    assert.equal(notes.get(file),target.snapshot);
  }
  const {plugin,context,target,notes,views} = fixture();
  const file = target.file;
  views.push({view:{file,getMode:()=>'source',editor:{getValue:()=>target.snapshot}}});
  views.push({view:{file,getMode:()=>'preview',getViewData:()=>target.snapshot}});
  await appendExcerpts(plugin,context,target,'摘录',()=>true);
  assert.equal(notes.get(file),target.snapshot + '\r\n摘录');
});

test('review uses the live editor ahead of preview but refuses conflicting editors', async () => {
  const {plugin,context,views} = fixture();
  const file = context.file;
  views.push({view:{file,getMode:()=>'preview',getViewData:()=>'还未更新的阅读视图'}});
  views.push({view:{file,getMode:()=>'source',editor:{getValue:()=>context.snapshot}}});
  await checkSource(plugin,context);
  views.push({view:{file,getMode:()=>'source',editor:{getValue:()=>'另一个版本'}}});
  await assert.rejects(checkSource(plugin,context),/来源笔记已变化/);
});

test('review rejects a changed source during either a cached read or the atomic append wait', async () => {
  for (const phase of ['read','process']) for (const edit of ['disk','editor']) {
    const {plugin,context,target,notes,views,vault} = fixture();
    const file = context.file;
    const change = () => {
      if (edit === 'disk') {
        notes.set(file,'同步后的内容');
        file.stat.mtime++;
      } else {
        views.push({view:{file,getMode:()=>'source',editor:{getValue:()=>'另一窗格的修改'}}});
      }
    };
    if (phase === 'read') {
      vault.cachedRead = async () => { change(); return context.snapshot; };
      await assert.rejects(checkSource(plugin,context),/来源笔记已变化/);
    } else {
      vault.process = async (targetFile,editTarget) => {
        change();
        notes.set(targetFile,editTarget(notes.get(targetFile)));
      };
      await assert.rejects(appendExcerpts(plugin,context,target,'旧摘录',()=>true),/来源笔记已变化/);
    }
    assert.equal(notes.get(target.file),target.snapshot);
  }
});

test('new linked notes and appends require confirmation, render source metadata, and never overwrite the source', async () => {
  const {plugin,context,target,notes,vault} = fixture();
  const commands = new Map(), created = [], previews = [], opened = [];
  const controls = {};
  let active;
  class Modal {
    constructor() {
      this.modalEl = {addClass(){}};
      this.contentEl = {
        createEl(tag, data) {
          if (tag === 'pre') previews.push(data.text);
          return {addEventListener(event,callback) { controls[data.text] = callback; }};
        },
        createDiv() {return this;},
        empty() {},
      };
    }
    open(){ active=this; this.ready=this.onOpen(); }
    close(){this.onClose();}
  }
  class FuzzySuggestModal extends Modal {setPlaceholder(){} onOpen(){} onClose(){}}
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/linked.cjs'),'utf8'),{
    module,require:()=>({Modal,FuzzySuggestModal,Notice:class {}}),
  });
  plugin.modals = new Set();
  plugin.t = source => source;
  plugin.uniqueExcerptPath = base => base+'-2.md';
  plugin.excerptLines = (file,snapshot,dest,time,records) => [file.path,dest,'[[原文#章节]]',...records.flatMap(r=>[r.text,r.note])];
  plugin.app.workspace.getLeaf = () => ({openFile:file=>opened.push(file)});
  vault.create = async (path,body) => {created.push({path,body});return {path};};
  module.exports.registerLinked(plugin);
  plugin.addLinkedActions((label,icon,fn)=>commands.set(label,fn),context,[{text:'摘录原文',note:'想法'}],true);
  commands.get('新建关联笔记')();
  await active.ready;
  assert.equal(created.length,0);
  assert.match(previews[0],/\[\[原文#章节\]\]\n摘录原文\n想法\n\n## 相关笔记/);
  await controls['取消']();
  assert.equal(created.length,0);
  commands.get('新建关联笔记')();
  await active.ready;
  await controls['确认新建']();
  assert.deepEqual(created, [{path:'阅读/原文-关联笔记-2.md',body:previews[1]}]);
  assert.equal(opened[0].path,created[0].path);
  commands.get('追加到已有笔记')();
  assert.deepEqual(active.getItems(),[target.file]);
  const picker = active;
  picker.close();
  picker.onChooseItem(target.file);
  await active.ready;
  assert.equal(notes.get(target.file),target.snapshot);
  await controls['确认追加']();
  assert.equal(notes.get(target.file),target.snapshot + '\r\n' + previews[2].replace(/\n/g,'\r\n'));
  assert.equal(notes.get(context.file),context.snapshot);
  assert.equal(plugin.modals.size,0);
});
