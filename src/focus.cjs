'use strict';

const { Menu, Notice } = require('obsidian');

const messages = {
  '墨读：切换专注阅读': 'Inkstone: Toggle focused reading',
  '墨读：专注阅读': 'Inkstone: Focused reading',
  '阅读': 'Reading',
  '章节': 'Chapters',
  '从上次位置续读': 'Resume this note',
  '返回阅读位置': 'Return to previous position',
  '试读排版': 'Preview layout',
  '应用到本库': 'Apply to vault',
  '此排版需要墨读浅色主题。': 'This layout requires the Inkstone light theme.',
  '开启「可读行宽」后行宽生效。': 'Enable Readable line length to apply the width.',
  '当前窗格比设定行宽窄。': 'The pane is narrower than the chosen width.',
  '应用后开启灰阶': 'Enables grayscale on apply',
  '跟随主题': 'Theme',
  '未能保存阅读排版。': 'Could not save the reading layout.',
  '退出专注': 'Exit focus',
};

function registerFocus(plugin, presets) {
  const { workspace } = plugin.app;
  const t = key => plugin.t(key);
  let focus = null;
  const single = root => [...root.querySelectorAll('.mod-root .workspace-leaf')].filter(el => el.clientHeight).length === 1;

  function exitFocus() {
    if (!focus) return;
    focus.cancelPreview();
    focus.view.containerEl.classList.remove('inkstone-reading-focus');
    focus.workspace?.classList.remove('inkstone-reading-workspace');
    focus.controls.ownerDocument.removeEventListener('keydown', onKey);
    focus.controls.ownerDocument.removeEventListener('focusin', onInput);
    focus.controls.remove();
    focus = null;
  }

  function readingControls(view) {
    const controls = view.containerEl.createDiv({ cls: 'inkstone-reading-controls' });
    const header = controls.createDiv();
    const actions = controls.createDiv({ cls: 'inkstone-reading-actions' });
    // A native menu can outlive the note or window which opened it.
    const current = action => () => {
      if (focus?.controls === controls && workspace.activeLeaf === view.leaf && view.file === focus.file) return action();
    };
    const captions = [];
    function button(parent, label, action, {cls, short} = {}) {
      const el = parent.createEl('button', { cls, attr: { type: 'button' } });
      captions.push(() => {
        const name = t(label);
        el.textContent = short && plugin.settings?.language === 'en' ? short : name;
        if (short) el.setAttribute('aria-label', name);
      });
      el.addEventListener('click', current(action));
      return el;
    }
    const toggle = button(header, '阅读', () => expand(actions.hidden), {cls: 'inkstone-reading-toggle'});
    let closePreview;
    function expand(open) {
      closePreview?.();
      actions.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    }
    expand(false);
    button(header, '退出专注', exitFocus, {cls: 'inkstone-reading-exit'});
    for (const [direction, label, short] of [[-1, '上一屏', 'Prev'], [1, '下一屏', 'Next']]) {
      button(actions, label, () => plugin.turnPage(direction), {short});
    }
    button(actions, '章节', () => plugin.showReadingChapters());
    const more = button(actions, '更多', () => {
      const menu = new Menu();
      plugin.reading.addChapterLinks(menu, view);
      const add = (label, action) => menu.addItem(item => item.setTitle(t(label)).onClick(current(action)));
      if (plugin.reading.canReturn(view)) add('返回阅读位置', plugin.reading.returnToReading);
      if (plugin.reading.canResume(view)) add('从上次位置续读', plugin.reading.resumeCurrent);
      menu.addItem(item => item.setTitle(t('试读排版')).setIsLabel(true));
      for (const [id, [name]] of Object.entries(presets)) {
        add(name, () => {
          actions.hidden = true;
          closePreview = plugin.previewReadingLayout(view, controls, id, () => {
            closePreview = null;
            actions.hidden = false;
          });
          if (!closePreview) actions.hidden = false;
        });
      }
      const rect = more.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom }, controls.ownerDocument);
    });
    more.setAttribute('aria-haspopup', 'menu');
    function refreshLanguage() {
      for (const update of captions) update();
      closePreview?.refreshLanguage?.();
    }
    refreshLanguage();
    return { controls, expand, refreshLanguage, cancelPreview: () => closePreview?.() };
  }

  function onInput(event) {
    if (event.target.matches('textarea, input, [contenteditable=true]')) focus.expand(false);
  }

  function toggleFocus() {
    if (focus) return exitFocus();
    const view = plugin.currentView();
    if (workspace.activeLeaf !== view.leaf) workspace.setActiveLeaf(view.leaf, { focus: true });
    const pane = view.containerEl;
    const root = pane.closest('.workspace');
    pane.classList.add('inkstone-reading-focus');
    // Split panes retain their own layout and sidebars.
    const singlePane = root && single(root);
    if (singlePane) root.classList.add('inkstone-reading-workspace');
    focus = { view, file: view.file, ...readingControls(view), workspace: singlePane ? root : null };
    pane.ownerDocument.addEventListener('keydown', onKey);
    pane.ownerDocument.addEventListener('focusin', onInput);
  }

  function onKey(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    const doc = focus?.controls.ownerDocument;
    if (!doc || doc.querySelector('.modal-container, .menu, .inkstone-selection-toolbar')) return;
    if (!focus.cancelPreview()) exitFocus();
  }

  plugin.addLocalizedCommand({
    id: 'toggle-reading-focus', name: '墨读：切换专注阅读',
    callback() {
      try { toggleFocus(); }
      catch (error) { new Notice(t(error.message)); }
    },
  });
  plugin.registerEvent(workspace.on('file-menu', (menu, file, source, leaf) => {
    const view = workspace.activeLeaf?.view;
    if (focus || source !== 'more-options' || (leaf && leaf !== workspace.activeLeaf) ||
        view?.getViewType() !== 'markdown' || view.file !== file) return;
    plugin.reading.addChapterLinks(menu, view);
    menu.addItem(item => item.setTitle(t('墨读：专注阅读')).setIcon('book-open').onClick(() => {
      if (plugin.active && !focus && workspace.activeLeaf?.view === view && view.file === file) toggleFocus();
    }));
  }));
  for (const name of ['active-leaf-change', 'file-open', 'layout-change']) {
    plugin.registerEvent(workspace.on(name, () => {
      if (focus && (workspace.activeLeaf !== focus.view.leaf || focus.view.file !== focus.file ||
          !focus.view.containerEl.isConnected || (focus.workspace && !single(focus.workspace)))) exitFocus();
    }));
  }
  plugin.registerEvent(workspace.on('window-close', (_window, win) => {
    if (focus?.controls.ownerDocument === win.document) exitFocus();
  }));
  plugin.register(exitFocus);
  return () => focus?.refreshLanguage();
}

module.exports = { registerFocus, messages };
