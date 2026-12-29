'use strict';

const messages = {
  '选择要追加的笔记': 'Choose a note to append to',
  '来源笔记已变化，请重新回顾。': 'A source note has changed. Start a new review.',
  '目标笔记已变化，请重新选择。': 'The target note has changed. Choose it again.',
  '新建关联笔记': 'Create linked note',
  '关联笔记': 'Linked note',
  '相关笔记': 'Related notes',
  '追加到已有笔记': 'Append to existing note',
  '将 {count} 条摘录追加至笔记末尾': 'Append {count} excerpts to the end of this note',
  '确认追加': 'Confirm append',
  '确认新建': 'Create note',
  '已追加到 {path}。': 'Appended to {path}.',
};

function openViews(plugin, file) {
  return plugin.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view)
    .filter(view => view.file === file && typeof view.getMode === 'function');
}

function viewText(view) {
  return view.getMode() === 'preview' ? view.getViewData() : view.editor.getValue();
}

function openText(plugin, file) {
  const views = openViews(plugin, file);
  const view = views.find(item => item.getMode() !== 'preview') || views[0];
  if (view) return viewText(view);
}

async function snapshotFor(plugin, file) {
  return openText(plugin, file) ?? await plugin.app.vault.cachedRead(file);
}

function checkFile(plugin, file, path, error) {
  if (!plugin.active || !file || file.path !== path || plugin.app.vault.getAbstractFileByPath(path) !== file) throw new Error(error);
}

function checkReviewSource(plugin, context, mtime) {
  const stale = '来源笔记已变化，请重新回顾。';
  checkFile(plugin, context.file, context.filePath, stale);
  const views = openViews(plugin, context.file);
  // An editor can legitimately be ahead of its rendered preview. Never pick
  // one of two conflicting editors as the source for a reviewed excerpt.
  const editors = views.filter(view => view.getMode() !== 'preview');
  if (context.file.stat?.mtime !== mtime ||
      (editors.length ? editors : views).some(view => viewText(view) !== context.snapshot)) throw new Error(stale);
}

async function checkSource(plugin, context) {
  if (context.view) return plugin.assertCurrent(context);
  const stale = '来源笔记已变化，请重新回顾。';
  checkFile(plugin, context.file, context.filePath, stale);
  const mtime = context.file.stat?.mtime;
  if (await snapshotFor(plugin, context.file) !== context.snapshot) throw new Error(stale);
  checkReviewSource(plugin, context, mtime);
  return mtime;
}

function appendText(current, markdown) {
  const newline = current.includes('\r\n') ? '\r\n' : '\n';
  const gap = !current || current.endsWith(newline + newline) ? '' : current.endsWith(newline) ? newline : newline + newline;
  return current + gap + markdown.replace(/\r?\n/g, newline);
}

async function appendExcerpts(plugin, context, target, markdown, isOpen) {
  const sourceMtime = await checkSource(plugin, context);
  const { file, path, snapshot } = target;
  const stale = '目标笔记已变化，请重新选择。';
  checkFile(plugin, file, path, stale);
  if (!isOpen() || file.extension !== 'md' || path === context.filePath) throw new Error(stale);
  await plugin.app.vault.process(file, current => {
    if (!isOpen()) throw new Error(stale);
    checkFile(plugin, file, path, stale);
    // Never overwrite a newer on-disk version or an editor's unsaved changes.
    if (current !== snapshot || openViews(plugin, file).some(view => viewText(view) !== current)) throw new Error(stale);
    if (context.view) plugin.assertCurrent(context);
    else checkReviewSource(plugin, context, sourceMtime);
    return appendText(current, markdown);
  });
}

function button(parent, label, click, cls) {
  const control = parent.createEl('button', { text: label, cls, attr: {type: 'button'} });
  control.addEventListener('click', click);
  return control;
}

function registerLinked(plugin) {
  const { FuzzySuggestModal, Modal, Notice } = require('obsidian');
  const { app } = plugin;
  const t = (source, params) => plugin.t(source, params);
  const notice = error => new Notice(t(error.message || '未能操作标注，请重新打开当前笔记。'));
  const opened = modal => plugin.active && plugin.modals.has(modal);
  const fileOf = context => context.view?.file || context.file;
  const excerpt = (context, records, path, at = new Date().toISOString()) =>
    plugin.excerptLines(fileOf(context), context.snapshot, path, at, records).join('\n');

  class Picker extends FuzzySuggestModal {
    constructor(context, choose) {
      super(app);
      this.source = context;
      this.choose = choose;
      this.setPlaceholder(t(context ? '选择要追加的笔记' : '选择要回顾的笔记或文件夹'));
    }
    onOpen() { plugin.modals.add(this); super.onOpen(); }
    onClose() { plugin.modals.delete(this); super.onClose(); }
    getItems() {
      return app.vault.getAllLoadedFiles().filter(file => this.source
        ? file.extension === 'md' && file.path !== this.source.filePath
        : file.extension === 'md' || Array.isArray(file.children));
    }
    getItemText(file) { return file.path === '/' ? t('笔记库根目录') : file.path; }
    onChooseItem(file) { if (plugin.active) this.choose(file); }
  }

  function confirmTransfer(context, records, destination) {
    const modal = new Modal(app);
    modal.onClose = () => { plugin.modals.delete(modal); modal.contentEl.empty(); };
    modal.onOpen = async () => {
      plugin.modals.add(modal);
      modal.modalEl.addClass('inkstone-annotation-modal');
      const content = modal.contentEl;
      content.createEl('h2', {text: destination ? t('将 {count} 条摘录追加至笔记末尾', {count: records.length}) : t('新建关联笔记')});
      const path = destination?.path || plugin.uniqueExcerptPath(context.filePath.slice(0, -3) + '-' + t('关联笔记'));
      content.createEl('p', {text: path, cls: 'inkstone-review-path'});
      try {
        await checkSource(plugin, context);
        if (!opened(modal)) return;
        const target = destination && { file: destination, path, snapshot: await snapshotFor(plugin, destination) };
        if (!opened(modal)) return;
        let markdown = excerpt(context, records, path);
        if (!target) markdown += '\n\n## ' + t('相关笔记') + '\n\n';
        content.createEl('pre', {text: markdown, cls: 'inkstone-review-preview'});
        const actions = content.createDiv({cls: 'inkstone-annotation-actions'});
        button(actions, t('取消'), () => modal.close());
        const save = button(actions, t(target ? '确认追加' : '确认新建'), async () => {
          if (save.disabled || !opened(modal)) return;
          save.disabled = true;
          try {
            if (target) {
              await appendExcerpts(plugin, context, target, markdown, () => opened(modal));
              modal.close();
              new Notice(t('已追加到 {path}。', {path}));
            } else {
              await checkSource(plugin, context);
              if (!opened(modal)) return;
              const note = await app.vault.create(path, markdown);
              modal.close();
              context.review?.close();
              await app.workspace.getLeaf('tab').openFile(note);
            }
          } catch (error) { save.disabled = false; notice(error); }
        }, 'mod-cta');
      } catch (error) { if (opened(modal)) { modal.close(); notice(error); } }
    };
    modal.open();
  }

  plugin.addLinkedActions = (add, context, records, single) => {
    if (single) add(t('新建关联笔记'), 'file-plus', () => confirmTransfer(context, records));
    add(t('追加到已有笔记'), 'file-input', () =>
      new Picker(context, file => confirmTransfer(context, records, file)).open());
  };
  plugin.pickReviewSource = choose => new Picker(null, choose).open();
}

module.exports = { registerLinked, messages, checkSource, snapshotFor, checkFile, appendExcerpts, button };
