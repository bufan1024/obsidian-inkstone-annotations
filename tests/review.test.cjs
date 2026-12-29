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
    child.ownerDocument = this.ownerDocument;
    this.children.push(child);
    return child;
  }
  createDiv(options) { return this.createEl('div',options); }
  addClass() {}
  setAttribute(name, value) { this.attr[name] = value; }
  focus() {}
  getBoundingClientRect() { return {left:0, bottom:0}; }
  remove() { this.parent.children = this.parent.children.filter(c=>c !== this); }
  empty() { this.children = []; this.textContent = ''; }
  addEventListener(event, callback) { this.events[event] = callback; }
  findAll(tag) { return [this,...this.children.flatMap(c=>c.findAll(tag))].filter(c=>c.tag === tag); }
  button(label) { return this.findAll('button').find(child=>child.textContent === label); }
}

function setup(reviewTopics = []) {
  const a = {path:'阅读/A.md',extension:'md'}, b = {path:'B.md',extension:'md'};
  const notes = new Map([
    [a,'<u class="inkstone-underline">甲</u>[^inkstone-1]\n\n[^inkstone-1]: 记得复习'],
    [b,'<mark class="inkstone-highlight inkstone-green">乙</mark>'],
  ]);
  const notices = [], created = [], leaves = [], reads = [], commands = [], reveals = [], copied = [];
  let active;
  const menu = new Map();
  class Menu {
    addItem(callback) {
      callback({setTitle:title=>({onClick: action => menu.set(title,action)})});
    }
    showAtPosition() {}
  }
  class Modal {
    constructor() {
      this.modalEl = new Element('div');
      this.modalEl.ownerDocument = {defaultView: {navigator: {clipboard: {writeText: value => copied.push(value)}}}};
      this.contentEl = this.modalEl.createDiv();
    }
    open() { active = this; this.ready = this.onOpen(); }
    close() { this.onClose(); }
  }
  const module = {exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/review.cjs'),'utf8'), {
    module, annotationLinked, annotationViews, annotationCore:core, setTimeout,
    require:() => ({Menu, Modal, Notice:class {constructor(message){notices.push(message);}}}),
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
    app:{vault,workspace}, settings:{reviewTopics}, active:true, modals:new Set(), addLocalizedCommand:item=>commands.push(item), registerEvent(){},
    t:(source,params) => source.replace(/\{(\w+)\}/g,(_,key)=>params[key]),
    selectedMarkdownFiles: selected => [...new Set(selected.flatMap(item=>item.children||[item]))],
    recordsFor: snapshot=>core.parseAnnotations(snapshot),
    headingsFor:()=>[],
    annotationLabel:record=>record.color || record.kind,
    uniqueExcerptPath: base=>base+'-2.md',
    excerptLines:(file,snapshot,destination,time,records)=>[file.path,...records.flatMap(r=>[r.text,r.note])],
    revealAnnotation:(offset,context)=>reveals.push({offset,context}),
  };
  module.exports.registerReview(plugin);
  return {a,b,plugin,notes,reads,notices,leaves,commands,created,reveals,copied,menu,get modal(){return active;},get ui(){return active.contentEl;}};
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

test('review expands the exact passage in place and keeps context out of search and export', async () => {
  const f = setup();
  const mark = f.notes.get(f.a).split('\n')[0];
  f.notes.set(f.a, '# 上卷\n## 小结\n第一处甲。\n\n另一段。过了**桥**，'+mark+'还在。下一句。\n\n[^inkstone-1]: 记得复习');
  f.plugin.headingsFor = () => ['上卷','小结'].map((heading,i)=>({heading, level:i+1, position:{start:{offset:i*5}}}));
  f.plugin.reviewAnnotations([f.a,f.b]);
  await f.modal.ready;
  const search = f.ui.findAll('input')[0];
  search.value = '复习';
  search.events.input();
  const item = f.ui.findAll('article')[0];
  assert.match(item.findAll('span')[0].textContent, /上卷 › 小结/);
  item.parent.scrollTop = 100;
  const toggle = item.button('看上下文');
  await toggle.events.click();
  assert.equal(toggle.attr['aria-expanded'], 'true');
  const quote = item.findAll('blockquote')[0];
  assert.deepEqual(quote.children.map(el=>el.textContent), ['过了桥，','甲','还在。']);
  assert.equal(item.parent.scrollTop,100);
  assert.equal(search.value,'复习');
  await item.button('收起').events.click();
  assert.equal(toggle.attr['aria-expanded'], 'false');
  assert.equal(quote.textContent, '甲');
  await toggle.events.click();
  await f.ui.button('导出专题（1）').events.click();
  assert.equal(f.created[0].body, '阅读/A.md\n甲\n记得复习');
});

test('context limits long lines, strips nearby mark syntax and refuses stale notes', async () => {
  const f = setup();
  f.notes.set(f.b, '甲'.repeat(5000)+'==乙==和'+f.notes.get(f.b)+'。\n\n下一段');
  f.plugin.recordsFor = snapshot=>core.parseAnnotations(snapshot, {native:true});
  f.plugin.reviewAnnotations([f.b]);
  await f.modal.ready;
  const item = f.ui.findAll('article')[0];
  await item.button('看上下文').events.click();
  const [before, focus, after] = item.findAll('blockquote')[0].children;
  assert.match(before.textContent,/^…甲{1,100}$/);
  assert.equal(focus.textContent,'乙');
  assert.equal(after.textContent,'和乙。');
  await item.button('收起').events.click();
  f.notes.set(f.b,'原文有改动');
  await item.button('看上下文').events.click();
  assert.deepEqual(f.notices,['来源笔记已变化，请重新回顾。']);
  assert.equal(item.button('看上下文').attr['aria-expanded'],'false');
});

test('review selects across batches, resets hidden picks after filtering and exports only those picked', async () => {
  const f = setup();
  f.notes.set(f.b, f.notes.get(f.b).repeat(49)+f.notes.get(f.b).replace('乙','丙'));
  f.plugin.reviewAnnotations([f.a, f.b]);
  await f.modal.ready;
  const pick = index => {
    const box = f.ui.findAll('article')[index].findAll('input')[0];
    box.checked = true;
    box.events.change();
  };
  f.ui.button('多选').events.click();
  assert.equal(f.ui.button('导出所选（0）').disabled,true);
  pick(0);
  f.ui.button('加载更多').events.click();
  pick(50);
  assert.ok(f.ui.findAll('span').some(el=>el.textContent==='已选 2 / 匹配 51'));
  f.ui.button('复制').events.click();
  await f.menu.get('复制纯文本（2）')();
  await f.menu.get('复制 Markdown（2）')();
  assert.deepEqual(f.copied, ['甲\n记得复习\n\n丙','阅读/A.md\n甲\n记得复习\n---\n\nB.md\n丙\n']);
  const search = f.ui.findAll('input')[0];
  search.value = 'B.md';
  search.events.input();
  assert.equal(f.ui.button('导出所选（0）').disabled,true);
  pick(0);
  f.notes.set(f.a, '无关的笔记已改变');
  await f.ui.button('导出所选（1）').events.click();
  assert.equal(f.created[0].body,'B.md\n乙\n');
});

test('a changed selected note prevents partial copies and export', async () => {
  const f = setup();
  f.plugin.reviewAnnotations([f.a, f.b]);
  await f.modal.ready;
  f.ui.button('多选').events.click();
  for (const item of f.ui.findAll('article')) {
    const box = item.findAll('input')[0];
    box.checked = true;
    box.events.change();
  }
  f.notes.set(f.b, '已改变');
  f.ui.button('复制').events.click();
  await f.menu.get('复制 Markdown（2）')();
  await f.ui.button('导出所选（2）').events.click();
  assert.deepEqual(f.created, []);
  assert.deepEqual(f.copied, []);
  assert.equal(f.notices.length, 2);
  f.ui.button('退出多选').events.click();
  assert.equal(f.ui.button('导出专题（2）').disabled,false);
});

test('saved topics persist only the requested scope and filters, rescan on demand and allow removal', async () => {
  const f = setup();
  let saved;
  f.plugin.saveData = async settings => {saved = JSON.parse(JSON.stringify(settings.reviewTopics));};
  f.plugin.reviewAnnotations([f.a,f.b]);
  await f.modal.ready;
  const [search, thoughts] = f.ui.findAll('input');
  search.value = '复习';
  thoughts.checked = true;
  f.ui.findAll('select')[0].value = 'underline';
  search.events.input();
  assert.equal(saved,undefined);
  f.ui.button('保存条件').events.click();
  f.ui.findAll('input').find(input=>input.attr.type==='text').value = '课后';
  await f.ui.button('保存专题').events.click();
  assert.deepEqual(saved,[{name:'课后',paths:[f.a.path,f.b.path],query:'复习',style:'underline',thoughtsOnly:true}]);
  const next = setup(saved);
  next.plugin.saveData = f.plugin.saveData;
  next.notes.set(next.a,next.notes.get(next.a).replace('甲','新原文'));
  next.plugin.reviewAnnotations();
  assert.equal(next.reads.length,0);
  next.ui.button('课后').events.click();
  await next.modal.ready;
  assert.deepEqual(next.ui.findAll('blockquote').map(el=>el.textContent),['新原文']);
  assert.equal(next.ui.findAll('input')[0].value,'复习');
  assert.equal(next.ui.findAll('input')[1].checked,true);
  next.modal.close();
  next.plugin.reviewAnnotations();
  next.ui.button('删除').events.click();
  await next.ui.button('确认删除').events.click();
  assert.deepEqual(saved,[]);
  assert.equal(next.created.length,0);
});

test('saved topics reject missing sources and retain the topic on failed deletion', async () => {
  const f = setup([{name:'失效',paths:['B.md','旧笔记.md'],query:'',style:'all',thoughtsOnly:false}]);
  f.plugin.reviewAnnotations();
  f.ui.button('失效').events.click();
  assert.equal(f.reads.length,0);
  assert.match(f.notices[0],/来源路径/);
  f.plugin.saveData = async () => { throw new Error('read-only'); };
  f.ui.button('删除').events.click();
  await f.ui.button('确认删除').events.click();
  assert.equal(f.plugin.settings.reviewTopics.length,1);
  assert.match(f.notices[1],/无法保存/);
});

test('missing-thoughts filter composes with styles, clears the opposite choice and survives a saved topic', async () => {
  const f = setup();
  f.plugin.saveData = async () => {};
  f.notes.set(f.b,f.notes.get(f.b)+'==丙==');
  f.plugin.recordsFor = snapshot => core.parseAnnotations(snapshot, {native:true});
  f.plugin.reviewAnnotations([f.a,f.b]);
  await f.modal.ready;
  const [, thoughts, missing] = f.ui.findAll('input');
  thoughts.checked = true;
  thoughts.events.change();
  missing.checked = true;
  missing.events.change();
  assert.equal(thoughts.checked,false);
  assert.deepEqual(f.ui.findAll('blockquote').map(el=>el.textContent),['乙','丙']);
  const style = f.ui.findAll('select')[0];
  style.value = 'native';
  style.events.change();
  f.ui.button('保存条件').events.click();
  f.ui.findAll('input').find(input=>input.attr.type==='text').value = '待写';
  await f.ui.button('保存专题').events.click();
  f.modal.close();
  f.plugin.reviewAnnotations();
  f.ui.button('待写').events.click();
  await f.modal.ready;
  assert.equal(f.ui.findAll('input')[2].checked,true);
  assert.deepEqual(f.ui.findAll('blockquote').map(el=>el.textContent),['丙']);
});
