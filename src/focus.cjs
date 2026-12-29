'use strict';

const { Notice } = require('obsidian');

const messages = {
  '墨读：切换专注阅读': 'Inkstone: Toggle focused reading',
  '退出专注': 'Exit focus',
};

function registerFocus(plugin) {
  const { workspace } = plugin.app;
  const t = key => plugin.t(key);
  let focus = null;
  const single = root => [...root.querySelectorAll('.mod-root .workspace-leaf')].filter(el => el.clientHeight).length === 1;

  function exitFocus() {
    if (!focus) return;
    focus.view.containerEl.classList.remove('inkstone-reading-focus');
    focus.workspace?.classList.remove('inkstone-reading-workspace');
    focus.button.ownerDocument.removeEventListener('keydown', onKey);
    focus.button.remove();
    focus = null;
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
    const button = pane.createEl('button', { cls: 'inkstone-reading-exit', text: t('退出专注'), attr: { type: 'button' } });
    button.addEventListener('click', exitFocus);
    pane.ownerDocument.addEventListener('keydown', onKey);
    focus = { view, file: view.file, button, workspace: singlePane ? root : null };
  }

  function onKey(event) {
    if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
    const doc = focus?.button.ownerDocument;
    if (!doc || doc.querySelector('.modal-container, .menu, .inkstone-selection-toolbar')) return;
    exitFocus();
  }

  plugin.addCommand({
    id: 'toggle-reading-focus', name: t('墨读：切换专注阅读'),
    callback() {
      try { toggleFocus(); }
      catch (error) { new Notice(t(error.message)); }
    },
  });
  for (const name of ['active-leaf-change', 'file-open', 'layout-change']) {
    plugin.registerEvent(workspace.on(name, () => {
      if (focus && (workspace.activeLeaf !== focus.view.leaf || focus.view.file !== focus.file ||
          !focus.view.containerEl.isConnected || (focus.workspace && !single(focus.workspace)))) exitFocus();
    }));
  }
  plugin.registerEvent(workspace.on('window-close', (_window, win) => {
    if (focus?.button.ownerDocument === win.document) exitFocus();
  }));
  plugin.register(exitFocus);
}

module.exports = { registerFocus, messages };
