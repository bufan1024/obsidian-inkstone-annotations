'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const annotationLinked = require('../src/linked.cjs');
const annotationViews = require('../src/views.cjs');
const core = require('../src/core.cjs');

class Element {
  constructor(tag, options = {}) {
    this.tag = tag;
    this.textContent = options.text || '';
    this.attr = options.attr || {};
    this.children = [];
    this.events = {};
    this.value = tag === 'select' ? 'all' : '';
  }
  createEl(tag, options) {
    const child = new Element(tag, options);
    child.parent = this;
    this.children.push(child);
    return child;
  }
  createDiv(options) { return this.createEl('div',options); }
  addClass() {}
  setAttribute(name, value) { this.attr[name] = value; }
  focus() {}
  remove() { this.parent.children = this.parent.children.filter(c=>c !== this); }
  empty() { this.children = []; }
  addEventListener(event, callback) { this.events[event] = callback; }
  findAll(tag) { return [this,...this.children.flatMap(c=>c.findAll(tag))].filter(c=>c.tag === tag); }
  button(label) { return this.findAll('button').find(child=>child.textContent === label); }
}

function setup() {
  const a = {path:'阅读/A.md',extension:'md'}, b = {path:'B.md',extension:'md'};
  const notes = new Map([
    [a,'<u class="inkstone-underline">甲</u>[^inkstone-1]\n\n[^inkstone-1]: 记得复习'],
    [b,'<mark class="inkstone-highlight inkstone-green">乙</mark>'],
  ]);
  const notices = [], created = [], leaves = [], reads = [], commands = [], reveals = [];
  let active;
  class Modal {
    constructor() { this.modalEl = new Element('div'); this.contentEl = this.modalEl.createDiv(); }
    open() { active = this; this.ready = this.onOpen(); }
    close() { this.onClose(); }
  }
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/review.cjs'),'utf8'), {
    module, annotationLinked, annotationViews, setTimeout,
    require:() => ({Modal, Notice:class {constructor(message){notices.push(message);}}}),
  });
  const workspace = {
    on(){},
    getLeavesOfType:() => leaves,
    getLeaf:() => ({view:{},openFile() {}}),
    setActiveLeaf(leaf) { this.activeLeaf = leaf; },
  };
  const vault = {
    getAbstractFileByPath: path => [a,b].find(file=>file.path===path),
    cachedRead: async file => {reads.push(file); return notes.get(file);},
    create: async (path,body) => {created.push({path,body});return {path};},
  };
  const plugin = {
    app:{vault,workspace}, active:true, modals:new Set(), addCommand:item=>commands.push(item), registerEvent(){},
    t:(source,params) => source.replace(/\{(\w+)\}/g,(_,key)=>params[key]),
    selectedMarkdownFiles: selected => [...new Set(selected.flatMap(item=>item.children||[item]))],
    recordsFor: snapshot=>core.parseAnnotations(snapshot),
    annotationLabel:record=>record.color || record.kind,
    uniqueExcerptPath: base=>base+'-2.md',
    excerptLines:(file,snapshot,destination,time,records)=>[file.path,...records.flatMap(r=>[r.text,r.note])],
    revealAnnotation:(offset,context)=>reveals.push({offset,context}),
  };
  module.exports.registerReview(plugin);
  return {a,b,plugin,notes,reads,notices,leaves,commands,created,reveals,get modal(){return active;},get ui(){return active.contentEl;}};
}

test('manual review uses live editors, deduplicates notes, and filters by filename, style and thoughts without rereading',async () => {
  const f = setup();
  assert.equal(f.commands[0].id,'review-annotations');
  assert.equal(f.reads.length,0);
  f.leaves.push({view:{file:f.b,getMode:()=>'source',editor:{getValue:()=>f.notes.get(f.b).replace('乙','未保存')}}});
  f.plugin.reviewAnnotations([{children:[f.a,f.b]},f.a]);
  await f.modal.ready;
  assert.deepEqual(f.reads,[f.a]);
  assert.deepEqual(f.ui.findAll('blockquote').map(el=>el.textContent),['甲','未保存']);
  const [search,thoughts] = f.ui.findAll('input');
  const style = f.ui.findAll('select')[0];
  search.value = 'b.MD';
  search.events.input();
  assert.deepEqual(f.ui.findAll('blockquote').map(el=>el.textContent),['未保存']);
  thoughts.checked = true;
  thoughts.events.change();
  assert.equal(f.ui.button('导出专题（0）').disabled,true);
  search.value = '复习';
  search.events.input();
  style.value = 'green';
  style.events.change();
  assert.equal(f.ui.findAll('article').length,0);
  style.value = 'underline';
  style.events.change();
  assert.deepEqual(f.reads,[f.a]);
  await f.ui.button('导出专题（1）').events.click();
  assert.deepEqual(f.created,[{path:'墨读专题摘录-2.md',body:'阅读/A.md\n甲\n记得复习'}]);
  assert.equal(f.plugin.lastExport.sourcePath,f.a.path);
  assert.equal(f.plugin.modals.size,0);
});

test('cancel stops a pending scan before another read, and stale search results cannot be exported or located',async () => {
  const f = setup();
  f.plugin.reviewAnnotations([f.a,f.b]);
  f.ui.button('取消').events.click();
  await f.modal.ready;
  assert.deepEqual(f.reads,[f.a]);
  assert.equal(f.ui.children.length,0);
  f.plugin.reviewAnnotations([f.a,f.b]);
  await f.modal.ready;
  f.notes.set(f.a,'新内容');
  await f.ui.button('导出专题（2）').events.click();
  await f.ui.button('定位原文').events.click();
  assert.equal(f.created.length,0);
  assert.equal(f.reveals.length,0);
  assert.deepEqual(f.notices,['来源笔记已变化，请重新回顾。','来源笔记已变化，请重新回顾。']);
});

test('returning to an open source checks the active note and navigates to the exact offset',async () => {
  const f = setup();
  f.notes.set(f.a, '引言\n\n'+f.notes.get(f.a));
  f.leaves.push({view:{file:f.a,getMode:()=>'preview',getViewData:()=>f.notes.get(f.a)}});
  const context = {filePath:f.a.path,snapshot:f.notes.get(f.a)};
  f.plugin.getAnnotationContext = () => context;
  f.plugin.reviewAnnotations([f.a]);
  await f.modal.ready;
  await f.ui.button('定位原文').events.click();
  assert.deepEqual(f.reveals,[{offset:4,context}]);
  assert.equal(f.plugin.modals.size,0);
});

test('review mounts results in batches but exports all matches, including hidden batches, to a unique collection',async () => {
  const f = setup();
  f.notes.set(f.b, (f.notes.get(f.b)+'\n\n').repeat(103));
  f.plugin.reviewAnnotations([f.a,f.b]);
  await f.modal.ready;
  assert.equal(f.ui.findAll('article').length,50);
  f.ui.button('加载更多').events.click();
  assert.equal(f.ui.findAll('article').length,100);
  await f.ui.button('导出专题（104）').events.click();
  assert.equal(f.created.length,1);
  assert.equal(f.plugin.lastExport.count,104);
  assert.equal(f.plugin.lastExport.sourcePath,null);
  assert.equal(f.created[0].body.match(/乙/g).length,103);
  assert.match(f.created[0].body,/\n---\n\nB.md/);
});

test('locating a review result prefers the live editor over a stale preview of the same note', async () => {
  const f=setup();
  const workspace=f.plugin.app.workspace;
  const editor={view:{file:f.a,getMode:()=>'source',editor:{getValue:()=>f.notes.get(f.a)}}};
  f.leaves.push({view:{file:f.a,getMode:()=>'preview',getViewData:()=> '旧内容'}},editor);
  f.plugin.getAnnotationContext=()=>({filePath:f.a.path,snapshot:workspace.activeLeaf===editor?f.notes.get(f.a):'旧内容'});
  f.plugin.reviewAnnotations([f.a]);
  await f.modal.ready;
  await f.ui.button('定位原文').events.click();
  assert.equal(workspace.activeLeaf,editor);
  assert.equal(f.reveals.length,1);
});
