'use strict';

const { Plugin, Modal, Setting, Notice, Menu, MarkdownView, PluginSettingTab, FuzzySuggestModal, Scope, setIcon, Platform } = require('obsidian');
const { buildAnnotationPlan, buildEditAnnotationPlan, buildRemoveAnnotationPlan, parseAnnotations, projectReadingParagraph, validateSelection, applyChanges } = annotationCore;
const PALETTE = [['yellow', '黄色'], ['green', '绿色'], ['blue', '蓝色'], ['rose', '粉色']];
const PRESETS = {
  standard: ['标准阅读', '40em', '1.75'],
  prose: ['舒适长文', '36em', '1.9'],
  compact: ['紧凑文档', '48em', '1.6'],
  paper: ['墨水屏阅读', '', '1.85'],
};
const READING_PROPERTIES = ['--inkstone-line-height', '--inkstone-line-width'];

const openRepository = () => {
  window.open('https://github.com/bufan1024/obsidian-inkstone', '_blank', 'noopener,noreferrer');
};

class AnnotationModal extends Modal {
  constructor(plugin, capture, requestedKind) {
    super(plugin.app);
    this.plugin = plugin;
    this.capture = capture;
    this.kind = capture.annotation?.kind || requestedKind || plugin.settings.lastKind;
    this.focusNote = requestedKind === 'note';
    this.color = capture.annotation ? capture.annotation.color : plugin.settings.lastColor;
    this.note = capture.annotation?.note || '';
    this.busy = false;
    this.focusFrame = null;
  }
  onOpen() {
    const t = (source, params) => this.plugin.t(source, params);
    this.plugin.modals.add(this);
    this.modalEl.addClass('inkstone-annotation-modal');
    this.contentEl.createEl('h2', { text: t(this.capture.annotation ? '编辑标注' : '标注与想法') });
    this.contentEl.createEl('p', { cls: 'inkstone-dialog-description', text: t(this.capture.multiParagraph ? '每段单独划线，可一次撤销。' : '选择一种标记，可附加想法。点击标记旁的脚注编号即可查看想法。') });
    const selected = this.capture.annotation?.text || this.capture.snapshot.slice(this.capture.from, this.capture.to);
    this.contentEl.createEl('blockquote', { cls: 'inkstone-selection-preview', text: Array.from(selected).slice(0, 200).join('') + (Array.from(selected).length > 200 ? '…' : '') });
    const choices = this.contentEl.createDiv({ cls: 'inkstone-annotation-choices', attr: { 'aria-label': t('标注样式'), role: 'group' } });
    this.choiceButtons = [];
    const addChoice = (kind, color, label) => {
      const button = choices.createEl('button', { cls: 'inkstone-annotation-choice', attr: { type: 'button', 'aria-label': label } });
      button.createSpan({ cls: kind === 'highlight' ? `inkstone-annotation-swatch inkstone-swatch-${color}` : 'inkstone-annotation-underline-swatch', text: kind === 'highlight' ? '' : 'Aa' });
      button.createSpan({ text: label });
      this.choiceButtons.push({ button, kind, color });
      button.addEventListener('click', () => { this.kind = kind; this.color = color; this.refreshChoices(); });
    };
    for (const [color] of PALETTE) addChoice('highlight', color, this.plugin.annotationLabel({kind: 'highlight', color}));
    addChoice('underline', 'yellow', t('下划线'));
    this.refreshChoices();
    if (!this.capture.multiParagraph) new Setting(this.contentEl).setName(t('想法')).setDesc(t('可选，想法以脚注形式保存在当前笔记的文末。'))
      .addTextArea(input => {
        input.setValue(this.note).setPlaceholder(t('写下你的想法…')).onChange(value => { this.note = value; });
        input.inputEl.setAttribute('aria-label', t('想法内容'));
        this.noteInput = input.inputEl;
      });
    new Setting(this.contentEl).setName(t('墨水屏显示')).setDesc(t('使用灰底和不同线型区分颜色。'))
      .addToggle(toggle => toggle.setValue(this.plugin.settings.monochrome).onChange(value => this.plugin.setMonochrome(value)));
    this.errorEl = this.contentEl.createDiv({ cls: 'inkstone-annotation-error', attr: { role: 'alert' } });
    const actions = this.contentEl.createDiv({ cls: 'inkstone-annotation-actions' });
    if (this.capture.annotation) {
      const remove = actions.createEl('button', { text: t('删除标注'), cls: 'inkstone-remove-annotation', attr: { type: 'button' } });
      remove.addEventListener('click', () => this.perform(() => this.plugin.removeAnnotation(this.capture.annotation.from, this.capture)));
    }
    actions.createEl('button', { text: t('取消'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
    this.saveButton = actions.createEl('button', { text: t('保存标注'), cls: 'mod-cta', attr: { type: 'button' } });
    this.saveButton.addEventListener('click', () => this.submit());
    this.contentEl.createEl('p', { cls: 'inkstone-dialog-hint', text: t('可在命令面板中使用「墨读：撤销上次标注」。编辑视图也可使用系统撤销。') });
    this.scope.register(['Mod'], 'Enter', event => { event.preventDefault(); void this.submit(); return false; });
    if (this.focusNote && this.noteInput) {
      this.focusFrame = this.contentEl.ownerDocument.defaultView.requestAnimationFrame(() => {
        this.focusFrame = null;
        if (this.plugin.modals.has(this) && this.noteInput.isConnected) this.noteInput.focus();
      });
    }
  }
  refreshChoices() {
    for (const choice of this.choiceButtons) {
      const selected = choice.kind === (this.kind === 'note' ? 'underline' : this.kind) && (choice.kind === 'underline' || choice.color === this.color);
      choice.button.classList.toggle('is-selected', selected);
      choice.button.setAttribute('aria-pressed', String(selected));
    }
  }
  async perform(work) {
    if (this.busy) return;
    this.busy = true;
    this.saveButton.disabled = true;
    this.errorEl.setText('');
    try { await work(); this.close(); }
    catch (error) { this.errorEl.setText(this.plugin.t(error.message || '未能保存标注，请重新选择文字。')); }
    finally { this.busy = false; this.saveButton.disabled = false; }
  }
  submit() { return this.perform(() => this.plugin.commit(this.capture, { kind: this.kind, color: this.color, note: this.note })); }
  onClose() {
    if (this.focusFrame !== null) this.contentEl.ownerDocument.defaultView.cancelAnimationFrame(this.focusFrame);
    this.plugin.modals.delete(this); this.contentEl.empty();
  }
}

class ThoughtDraftModal extends Modal {
  constructor(plugin) { super(plugin.app); this.plugin = plugin; }
  onOpen() {
    const { plugin } = this;
    plugin.modals.add(this);
    this.modalEl.addClass('inkstone-thought-drafts');
    this.modalEl.addClass('inkstone-annotation-modal');
    this.contentEl.createEl('h2', {text: plugin.t('会话想法草稿')});
    this.contentEl.createEl('p', {text: plugin.t('草稿仅保留在本次会话中。复制后请重新选择原文，再保存想法。')});
    for (const [filePath, draft] of plugin.sessionDrafts) {
      this.contentEl.createEl('h3', {text: filePath});
      this.contentEl.createEl('blockquote', {text: draft.quote});
      const input = this.contentEl.createEl('textarea', {attr: {'aria-label': plugin.t('想法内容')}});
      input.value = draft.note;
      input.addEventListener('input', () => { draft.note = input.value; });
      new Setting(this.contentEl).addButton(button => button.setButtonText(plugin.t('复制草稿')).onClick(async () => {
        try { await this.contentEl.ownerDocument.defaultView.navigator.clipboard.writeText(input.value); draft.copied = true; new Notice(plugin.t('已复制想法草稿。')); }
        catch { new Notice(plugin.t('复制失败，请选中文字手动复制。')); }
      })).addButton(button => button.setButtonText(plugin.t('丢弃草稿')).onClick(() => { plugin.sessionDrafts.delete(filePath); this.contentEl.empty(); this.onOpen(); }));
    }
  }
  onClose() { this.plugin.modals.delete(this); this.contentEl.empty(); }
}
class ExcerptSourceModal extends (FuzzySuggestModal || Modal) {
  constructor(plugin) { super(plugin.app); this.plugin = plugin; }
  getItems() { return this.app.vault.getAllLoadedFiles().filter(file => Array.isArray(file.children) || file.extension === 'md'); }
  getItemText(file) { return file.path; }
  onChooseItem(file) { void this.plugin.exportSelectedAnnotations([file]); }
}

class AnnotationSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
  display() {
    const plugin = this.plugin;
    const t = (source, params) => plugin.t ? plugin.t(source, params) : source;
    this.containerEl.empty();
    new Setting(this.containerEl).setName(t('墨读阅读与标注')).setHeading();
    new Setting(this.containerEl).setName(t('墨水屏显示')).setDesc(t('使用灰底及实线、双线、点线、虚线。'))
      .addToggle(toggle => toggle.setValue(plugin.settings.monochrome).onChange(value => plugin.setMonochrome(value)));
    new Setting(this.containerEl).setName(t('快捷标注条')).setDesc(t('选中文字后显示划线和写想法操作，支持触控。'))
      .addToggle(toggle => toggle.setValue(plugin.settings.toolbar).onChange(async value => {
        plugin.settings.toolbar = value; plugin.hideToolbars(); await plugin.saveData(plugin.settings);
      }));
    new Setting(this.containerEl).setName(t('界面语言 / Interface language')).setDesc(t('界面和命令名称会立即更新，已有快捷键保持不变。'))
      .addDropdown(dropdown => dropdown.addOptions({zh: t('简体中文'), en: 'English'}).setValue(plugin.settings.language || 'zh').onChange(async value => {
        plugin.settings.language = value;
        plugin.refreshLanguage();
        this.display();
        await plugin.saveData(plugin.settings);
      }));
    new Setting(this.containerEl).setName(t('颜色含义')).setDesc(t('只修改显示名称，不改变颜色、正文或标注格式。'));
    for (const [color, label] of PALETTE) new Setting(this.containerEl).setName(t(label)).addText(input => input
      .setValue(plugin.settings.colorLabels?.[color] || '').setPlaceholder(t(label)).onChange(async value => {
        plugin.settings.colorLabels ||= {}; plugin.settings.colorLabels[color] = plugin.cleanColorLabel(value);
        await plugin.saveData(plugin.settings);
        plugin.app.workspace.getLeavesOfType(annotationViews.VIEW_TYPE).forEach(leaf => leaf.view.render?.());
      }));
    const hint = t('每条使用 {location}、{quote}、{thought}，可加 {index} 和 {label}。留空恢复默认。');
    const template = new Setting(this.containerEl).setName(t('摘录模板')).setDesc(hint);
    template.addTextArea(input => {
      input.setValue(plugin.settings.excerptTemplate || '').setPlaceholder('## {index} · {label}\n\n{location}\n\n{quote}\n\n{thought}');
      input.inputEl.rows = 5;
      const describe = value => template.setDesc(!value.trim() || annotationExcerpts.validTemplate(value)
        ? hint : t('缺少 {location}、{quote} 或 {thought}。补齐前按默认格式导出。'));
      describe(plugin.settings.excerptTemplate || '');
      input.onChange(async value => {
        describe(value);
        plugin.settings.excerptTemplate = value;
        await plugin.saveData(plugin.settings);
      });
    });
    new Setting(this.containerEl).setName(t('显示原生高亮')).setDesc(t('在侧栏和摘录中只读显示单行 ==高亮==。'))
      .addToggle(toggle => toggle.setValue(plugin.settings.nativeHighlights).onChange(async value => {
        plugin.settings.nativeHighlights = value;
        plugin.recordCache.clear();
        for (const {view} of plugin.app.workspace.getLeavesOfType('markdown')) {
          if (view.getMode?.() === 'preview') view.previewMode?.rerender(true);
        }
        plugin.app.workspace.getLeavesOfType(annotationViews.VIEW_TYPE).forEach(leaf => leaf.view.render?.());
        await plugin.saveData(plugin.settings);
      }));
    new Setting(this.containerEl).setName(t('阅读排版')).setHeading();
    this.containerEl.createEl('p', { cls: 'inkstone-dialog-description', text: t('字号与字体使用「设置 → 外观」中的原生控制。下列预设用于 Inkstone 主题。') });
    new Setting(this.containerEl).setName(t('快速应用排版')).setDesc(t('应用后仍可微调。墨水屏预设会开启灰阶，其余预设保留当前显示方式。'))
      .addDropdown(input => input.addOptions({
        '': t('选择阅读场景'),
        ...Object.fromEntries(Object.entries(PRESETS).map(([id, [name]]) => [id, t(name)])),
      }).setValue(Object.keys(PRESETS).find(id => PRESETS[id][1] === plugin.settings.readingLineWidth &&
        PRESETS[id][2] === plugin.settings.readingLineHeight && (id !== 'paper' || plugin.settings.monochrome)) || '')
      .onChange(async id => { if (id) { await plugin.applyReadingPreset(id); this.display(); } }));
    new Setting(this.containerEl).setName(t('记住阅读进度')).setDesc(t('在插件设置中保存最近 60 篇的路径与阅读位置。关闭后暂停记录。'))
      .addToggle(toggle => toggle.setValue(plugin.settings.rememberProgress).onChange(value => plugin.reading.setEnabled(value)));
    new Setting(this.containerEl).setName(t('清空阅读进度')).setDesc(t('仅移除历史位置。笔记和标注保持原样。'))
      .addButton(button => {
        let confirm = false;
        button.setButtonText(t('清空记录')).onClick(async () => {
          if (!confirm) { confirm = true; button.setButtonText(t('确认清空')); return; }
          await plugin.reading.clearHistory();
          this.display();
        });
      });
    new Setting(this.containerEl).setName(t('阅读行高')).addDropdown(dropdown => dropdown
      .addOptions({ '': t('跟随主题 / CSS'), '1.5': t('紧凑 · 1.5'), '1.6': '1.6', '1.75': t('舒适 · 1.75'), '1.85': '1.85', '1.9': '1.9', '2': t('宽松 · 2.0') })
      .setValue(plugin.settings.readingLineHeight || '').onChange(value => plugin.setReadingPreference('readingLineHeight', value)));
    new Setting(this.containerEl).setName(t('阅读行宽')).addDropdown(dropdown => dropdown
      .addOptions({ '': t('跟随主题 / CSS'), '32em': t('窄 · 32em'), '36em': '36em', '40em': t('标准 · 40em'), '48em': t('宽 · 48em') })
      .setValue(plugin.settings.readingLineWidth || '').onChange(value => plugin.setReadingPreference('readingLineWidth', value)));
    new Setting(this.containerEl).setName(t('恢复阅读预设')).setDesc(t('恢复主题或 CSS 设置，保留原生字号与字体。'))
      .addButton(button => button.setButtonText(t('恢复默认')).onClick(async () => {
        plugin.settings.readingLineHeight = ''; plugin.settings.readingLineWidth = '';
        plugin.applyReadingPreferences(); await plugin.saveData(plugin.settings); this.display();
      }));
    new Setting(this.containerEl).setName(t('支持墨读'))
      .setDesc(t('如果喜欢墨读，欢迎到 GitHub 给项目点个 Star。'))
      .addButton(button => button.setButtonText(t('打开 GitHub 仓库')).onClick(openRepository));
  }
}

module.exports = class InkstoneAnnotations extends Plugin {
  async loadSettings() {
    const data = await this.loadData();
    const saved = data ?? {};
    this.settings = {
      // Older installs have no welcome flag. Any existing settings count as seen.
      welcomeSeen: saved.welcomeSeen ?? (data != null),
      excerptTemplate: typeof saved.excerptTemplate === 'string' ? saved.excerptTemplate : '',
      nativeHighlights: saved.nativeHighlights === true,
      rememberProgress: saved.rememberProgress === true,
      readingHistory: Array.isArray(saved.readingHistory) ? saved.readingHistory : [],
      reviewTopics: Array.isArray(saved.reviewTopics) ? saved.reviewTopics : [],
      monochrome: Boolean(saved.monochrome), toolbar: saved.toolbar !== false,
      lastKind: saved.lastKind === 'underline' ? 'underline' : 'highlight',
      lastColor: PALETTE.some(([color]) => color === saved.lastColor) ? saved.lastColor : 'yellow',
      readingLineHeight: ['1.5', '1.6', '1.75', '1.85', '1.9', '2'].includes(saved.readingLineHeight) ? saved.readingLineHeight : '',
      language: saved.language === 'en' ? 'en' : 'zh',
      colorLabels: Object.fromEntries(PALETTE.map(([color]) => [color, this.cleanColorLabel(saved.colorLabels?.[color])])),
      readingLineWidth: ['32em', '36em', '40em', '48em'].includes(saved.readingLineWidth) ? saved.readingLineWidth : ''
    };
  }
  async onUserEnable() {
    if (!this.active || this.settings.welcomeSeen) return;
    this.settings.welcomeSeen = true;
    // Do not repeat a prompt on a read-only vault, or after an unload.
    try { await this.saveData(this.settings); } catch { return; }
    if (!this.active) return;
    const modal = new Modal(this.app);
    modal.onOpen = () => {
      this.modals.add(modal);
      modal.titleEl.setText(this.t('欢迎使用墨读'));
      modal.contentEl.createEl('p', {text: this.t('选中文字就能划线、写想法。如果喜欢墨读，欢迎到 GitHub 给项目点个 Star。')});
      const actions = modal.contentEl.createDiv({cls: 'inkstone-welcome-actions'});
      const start = actions.createEl('button', {text: this.t('开始阅读'), cls: 'mod-cta', attr: {type: 'button'}});
      start.addEventListener('click', () => modal.close());
      const support = actions.createEl('button', {text: this.t('☆ 支持墨读'), attr: {type: 'button'}});
      support.addEventListener('click', () => {
        modal.close();
        openRepository();
      });
    };
    modal.onClose = () => { this.modals.delete(modal); modal.contentEl.empty(); };
    modal.open();
  }
  async onload() {
    const t = (source, params) => this.t(source, params);
    await this.loadSettings();
    this.active = true;
    this.modals = new Set(); this.documents = new Set(); this.sections = new WeakMap();
    this.readingTargets = new WeakMap(); this.readingRefreshes = new WeakMap(); this.recordCache = new Map();
    this.toolbars = new Map(); this.toolbarStates = new WeakMap(); this.toolbarTimers = new Map(); this.readingOriginals = new Map();
    this.lastAction = null; this.lastMarkdownView = null; this.sessionDrafts = new Map();
    this.commandLabels = [];
    this.refreshFocusLanguage = annotationFocus.registerFocus(this, PRESETS);
    this.reading = annotationReading.registerReading(this);
    annotationChapters.registerChapters(this);
    annotationViews.registerExcerptActions(this);
    annotationLinked.registerLinked(this);
    annotationReview.registerReview(this);
    annotationLibrary.registerLibrary(this);
    annotationBookIndex.registerBookIndex(this, annotationLibrary);
    this.registerView(annotationViews.VIEW_TYPE, leaf => new (annotationViews.createSidebarClass(this))(leaf));
    this.registerEditorExtension(annotationEditor.createEditorExtension(this));
    this.registerMarkdownPostProcessor((element, context) => this.processReadingSection(element, context));
    this.app.workspace.onLayoutReady(() => {
      if (!this.active) return;
      this.rememberMarkdownView();
      this.app.workspace.iterateAllLeaves(leaf => {
        if (leaf.view instanceof MarkdownView && leaf.view.getMode() === 'preview') leaf.view.previewMode.rerender(true);
      });
    });
    this.bindDocument(document);
    this.registerEvent(this.app.workspace.on('window-open', (_window, win) => this.bindDocument(win.document)));
    this.registerEvent(this.app.workspace.on('active-leaf-change', leaf => this.handleActiveLeafChange(leaf)));
    this.registerEvent(this.app.workspace.on('editor-change', () => {
      this.hideToolbars(); this.scheduleToolbar(this.currentDocument());
    }));
    this.addSettingTab(new AnnotationSettings(this.app, this));
    this.annotationRibbon = this.addRibbonIcon('highlighter', t('墨读：标注与想法'), () => this.openAnnotation());
    this.addLocalizedCommand({ id: 'annotate', name: '墨读：标注与想法', callback: () => this.openAnnotation() });
    this.addLocalizedCommand({ id: 'underline', name: '墨读：添加下划线', callback: () => this.quickUnderline() });
    this.addLocalizedCommand({ id: 'add-note', name: '墨读：写想法', callback: () => this.writeThought() });
    for (const [color, label] of PALETTE) this.addLocalizedCommand({ id: `highlight-${color}`, name: `墨读：${label}高亮`, callback: () => this.quickHighlight(color) });
    this.addLocalizedCommand({ id: 'toggle-monochrome', name: '墨读：切换彩色／灰阶标注', callback: () => this.setMonochrome(!this.settings.monochrome) });
    this.addLocalizedCommand({ id: 'show-annotations', name: '墨读：打开标注侧栏', callback: () => this.showAnnotations() });
    this.addLocalizedCommand({ id: 'export-annotations', name: '墨读：导出当前笔记摘录', callback: () => this.exportAnnotations() });
    this.addLocalizedCommand({ id: 'next-annotation', name: '墨读：下一条标注', callback: () => this.navigateAnnotation(1) });
    this.addLocalizedCommand({ id: 'previous-annotation', name: '墨读：上一条标注', callback: () => this.navigateAnnotation(-1) });
    this.addLocalizedCommand({ id: 'restore-thought-draft', name: '墨读：恢复会话想法草稿', callback: () => this.restoreThoughtDraft() });
    this.addLocalizedCommand({ id: 'collect-excerpts', name: '墨读：汇总笔记或文件夹摘录', callback: () => this.chooseExcerptSource() });
    this.addLocalizedCommand({ id: 'next-page', name: '墨读：下一屏', callback: () => this.turnPage(1) });
    this.addLocalizedCommand({ id: 'previous-page', name: '墨读：上一屏', callback: () => this.turnPage(-1) });
    this.addLocalizedCommand({ id: 'undo-annotation', name: '墨读：撤销上次标注', checkCallback: checking => {
      const available = !!this.lastAction;
      if (!checking && available) void this.undoAnnotation();
      return available;
    } });
    this.registerEvent(this.app.workspace.on('editor-menu', (menu, editor, info) => {
      let capture;
      try { capture = this.captureEditor(editor, info); } catch { return; }
      menu.addSeparator();
      menu.addItem(item => item.setTitle(t(capture.annotation ? '墨读：编辑标注…' : '墨读：标注与想法…')).setIcon('highlighter').onClick(() => this.openAnnotation(capture)));
      menu.addItem(item => item.setTitle(t('墨读：添加下划线')).setIcon('underline').onClick(() => this.quickUnderline(capture)));
    }));
    for (const event of ['file-menu', 'files-menu']) this.registerEvent(this.app.workspace.on(event, (menu, selected) => {
      const files = Array.isArray(selected) ? selected : [selected];
      if (files.some(file => file?.extension === 'md' || Array.isArray(file?.children))) menu.addItem(item => item.setTitle(this.t('汇总墨读摘录')).setIcon('file-output').onClick(() => this.exportSelectedAnnotations(files)));
    }));
    const status = this.addStatusBarItem();
    status.addClass('inkstone-reading-navigation');
    this.pageButtons = [];
    for (const [direction, label, text] of [[-1, '墨读：上一屏', '↑'], [1, '墨读：下一屏', '↓']]) {
      const button = status.createEl('button', { text, attr: { type: 'button' } });
      button.addEventListener('click', () => this.turnPage(direction));
      this.pageButtons.push({button, label});
    }
    this.refreshNavigation();
  }
  addLocalizedCommand({name, ...options}) {
    const label = this.t(name);
    const command = this.addCommand({...options, name: label});
    // Obsidian prefixes command names. Keep its prefix and the registered ID intact.
    const prefix = command.name.slice(0, -label.length);
    this.commandLabels.push({command, prefix, name});
  }
  refreshNavigation() {
    this.annotationRibbon.setAttribute('aria-label', this.t('墨读：标注与想法'));
    for (const {button, label} of this.pageButtons) {
      button.title = this.t(label);
      button.setAttribute('aria-label', button.title);
    }
  }
  refreshLanguage() {
    this.hideToolbars();
    for (const {command, prefix, name} of this.commandLabels) command.name = prefix + this.t(name);
    this.refreshNavigation();
    this.refreshFocusLanguage();
    this.reading.refreshLinks();
    for (const doc of this.documents) {
      for (const mark of doc.querySelectorAll('.inkstone-live-annotation[role="button"], [data-inkstone-from][role="button"]')) {
        mark.setAttribute('aria-label', this.t('编辑标注：{text}', {text: mark.textContent}));
      }
    }
    for (const leaf of this.app.workspace.getLeavesOfType(annotationViews.VIEW_TYPE)) {
      leaf.view.render?.();
      // Refresh the host tab title too, without detaching the sidebar.
      if (!leaf.isDeferred) void leaf.setViewState(leaf.getViewState());
    }
  }
  onunload() {
    this.active = false;
    this.sessionDrafts?.clear();
    for (const modal of [...this.modals]) modal.close();
    this.hideToolbars();
    for (const [doc, timer] of this.toolbarTimers) doc.defaultView.clearTimeout(timer);
    for (const doc of this.documents) {
      doc.body.classList.remove('inkstone-annotations-monochrome');
      this.restoreReadingProperties(doc);
    }
    this.recordCache.clear();
    this.lastAction = null; this.lastMarkdownView = null;
  }
  rememberMarkdownView() {
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view) this.lastMarkdownView = view;
    return view;
  }
  handleActiveLeafChange(leaf) {
    this.rememberMarkdownView();
    const content = leaf?.view?.getViewType?.() === annotationViews.VIEW_TYPE ? leaf.view.contentEl : null;
    const doc = content?.ownerDocument;
    const state = doc && this.toolbarStates.get(doc);
    if (this.app.workspace.activeLeaf === leaf && state?.anchor?.isConnected && content.contains(state.anchor) && this.toolbars.get(doc)?.isConnected) {
      // Obsidian can emit sidebar activation after its edit button has opened a menu.
      try { this.assertCurrent(state.capture); return; } catch {}
    }
    const sourceDocument = leaf?.view?.containerEl?.ownerDocument;
    if (this.app.workspace.activeLeaf === leaf && sourceDocument && this.preserveThoughtDraft(sourceDocument)) return;
    this.hideToolbars();
  }
  currentView() {
    const active = this.rememberMarkdownView();
    const sidebarActive = this.app.workspace.activeLeaf?.view?.getViewType?.() === annotationViews.VIEW_TYPE;
    const view = active || (sidebarActive ? this.lastMarkdownView : null);
    if (!view?.file || !this.app.workspace.getLeavesOfType('markdown').some(leaf => leaf.view === view)) throw new Error('请先打开一篇 Markdown 笔记。');
    return view;
  }
  currentDocument() { try { return this.currentView().containerEl.ownerDocument; } catch { return document; } }
  recordsFor(snapshot, filePath) {
    const cached = this.recordCache.get(filePath);
    const native = Boolean(this.settings?.nativeHighlights);
    if (cached?.snapshot === snapshot && cached.native === native) return cached.records;
    const records = parseAnnotations(snapshot, {native});
    if (this.recordCache.size >= 8 && !this.recordCache.has(filePath)) this.recordCache.delete(this.recordCache.keys().next().value);
    this.recordCache.set(filePath, { snapshot, records, native });
    return records;
  }
  getAnnotationContext() {
    try {
      const view = this.currentView();
      const snapshot = view.getMode() === 'preview' ? view.getViewData() : view.editor.getValue();
      return { view, filePath: view.file.path, snapshot, records: this.recordsFor(snapshot, view.file.path) };
    } catch { return null; }
  }
  async showAnnotations() {
    this.rememberMarkdownView();
    let leaf = this.app.workspace.getLeavesOfType(annotationViews.VIEW_TYPE)[0];
    if (!leaf) { leaf = this.app.workspace.getRightLeaf(false); if (!leaf) return; await leaf.setViewState({ type: annotationViews.VIEW_TYPE, active: true }); }
    await this.app.workspace.revealLeaf(leaf);
  }
  processReadingSection(element, context) {
    this.sections.set(element, { context, element });
    const info = context.getSectionInfo(element);
    if (!info) return;
    const lines = info.text.split('\n');
    const start = lines.slice(0, info.lineStart).reduce((total, line) => total + line.length + 1, 0);
    const end = lines.slice(0, info.lineEnd + 1).reduce((total, line) => total + line.length + 1, 0);
    const sectionRecords = this.recordsFor(info.text, context.sourcePath).filter(record => record.from >= start && record.to <= end);
    if (this.settings.nativeHighlights) {
      const native = sectionRecords.filter(record => record.native);
      const marks = [...element.querySelectorAll('mark:not(.inkstone-highlight)')];
      if (marks.length === native.length) marks.forEach((node, index) => {
        const record = native[index];
        if (node.textContent !== record.text) return;
        this.readingTargets.set(node, { filePath:context.sourcePath, snapshot:info.text, from:record.from, text:record.text });
        node.dataset.inkstoneNative = String(record.from);
        node.setAttribute('tabindex', '-1');
      });
    }
    const records = sectionRecords.filter(record => !record.native);
    const nodes = [...element.querySelectorAll('mark.inkstone-highlight, u.inkstone-underline')];
    if (nodes.length !== records.length) return;
    nodes.forEach((node, index) => {
      const record = records[index];
      if (node.textContent === record.text) {
        this.readingTargets.set(node, { filePath: context.sourcePath, snapshot: info.text, from: record.from, text: record.text });
        node.dataset.inkstoneFrom = String(record.from);
        node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button');
        node.setAttribute('aria-label', this.t('编辑标注：{text}', {text: record.text}));
      }
    });
  }
  refreshReadingTargets(view, snapshot) {
    if (view.getMode() !== 'preview' || view.getViewData() !== snapshot) return;
    const refreshed = new Set();
    for (const node of view.contentEl.querySelectorAll('mark, u.inkstone-underline')) {
      let element = node;
      while (element && element !== view.contentEl && !this.sections.has(element)) element = element.parentElement;
      const section = this.sections.get(element);
      if (!section || refreshed.has(element) || section.context.sourcePath !== view.file?.path) continue;
      refreshed.add(element);
      try {
        if (section.context.getSectionInfo(element)?.text === snapshot) this.processReadingSection(element, section.context);
      } catch { /* A detached section keeps its stale guard until the renderer replaces it. */ }
    }
  }
  readingAnnotationContext(node, view) {
    let rendered = this.readingTargets.get(node);
    if (!rendered || rendered.filePath !== view.file?.path) throw new Error('嵌入笔记中的标注请先打开原笔记后编辑。');
    const refresh = this.readingRefreshes.get(view);
    if (refresh?.filePath === view.file?.path && rendered.snapshot === refresh.before && view.getViewData() === refresh.after) {
      this.refreshReadingTargets(view, refresh.after);
      rendered = this.readingTargets.get(node);
    }
    if (rendered.snapshot !== view.getViewData() || node.textContent !== rendered.text) throw new Error('笔记正在更新，请重新点击标注。');
    const context = { view, filePath: rendered.filePath, snapshot: rendered.snapshot, records: this.recordsFor(rendered.snapshot, rendered.filePath) };
    this.assertCurrent(context);
    return context;
  }
  bindDocument(doc) {
    if (this.documents.has(doc)) return;
    this.documents.add(doc);
    this.readingOriginals.set(doc, READING_PROPERTIES.map(name => ({ name, value: doc.body.style.getPropertyValue(name), priority: doc.body.style.getPropertyPriority(name) })));
    doc.body.classList.toggle('inkstone-annotations-monochrome', this.settings.monochrome);
    this.applyReadingPreferences();
    this.registerDomEvent(doc, 'contextmenu', event => {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view || view.getMode() !== 'preview' || !view.contentEl.contains(event.target)) return;
      const mark = event.target.closest?.('[data-inkstone-from]');
      if (mark) {
        let context;
        try { context = this.readingAnnotationContext(mark, view); } catch (error) { new Notice(this.t(error.message)); return; }
        event.preventDefault(); event.stopPropagation();
        const menu = new Menu();
        menu.addItem(item => item.setTitle(this.t('墨读：编辑标注…')).setIcon('highlighter').onClick(() => this.editAnnotation(Number(mark.dataset.inkstoneFrom), context)));
        menu.addItem(item => item.setTitle(this.t('墨读：删除标注')).setIcon('eraser').onClick(() => this.removeAnnotation(Number(mark.dataset.inkstoneFrom), context)));
        menu.showAtMouseEvent(event); return;
      }
      const selected = doc.getSelection();
      if (!selected || selected.isCollapsed || !view.contentEl.contains(selected.anchorNode) || !view.contentEl.contains(selected.focusNode)) return;
      let capture;
      try { capture = this.captureReading(view); } catch (error) { this.selectionError(error); return; }
      event.preventDefault(); event.stopPropagation(); this.hideToolbars();
      const menu = new Menu();
      menu.addItem(item => item.setTitle(this.t('墨读：标注与想法…')).setIcon('highlighter').onClick(() => this.openAnnotation(capture)));
      menu.addItem(item => item.setTitle(this.t('墨读：添加下划线')).setIcon('underline').onClick(() => this.quickUnderline(capture)));
      menu.showAtMouseEvent(event);
    }, true);
    this.registerDomEvent(doc, 'click', event => {
      const mark = event.target.closest?.('[data-inkstone-from]');
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (mark && view?.getMode() === 'preview' && view.contentEl.contains(mark) && doc.getSelection()?.isCollapsed !== false) {
        event.preventDefault();
        try { this.showAnnotationMenu(Number(mark.dataset.inkstoneFrom), this.readingAnnotationContext(mark, view), mark); }
        catch (error) { new Notice(this.t(error.message)); }
      }
    });
    this.registerDomEvent(doc, 'keydown', event => {
      if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('[data-inkstone-from]')) {
        event.preventDefault();
        try { this.showAnnotationMenu(Number(event.target.dataset.inkstoneFrom), this.readingAnnotationContext(event.target, this.currentView()), event.target, true); }
        catch (error) { new Notice(this.t(error.message)); }
        return;
      }
      if (event.key === 'Escape') {
        if (event.isComposing || event.defaultPrevented) return;
        if (this.toolbars.has(doc)) event.preventDefault?.();
        this.dismissToolbar(doc, true);
      } else this.scheduleToolbar(doc);
    });
    for (const name of ['selectionchange', 'pointerup', 'keyup', 'touchend']) this.registerDomEvent(doc, name, () => this.scheduleToolbar(doc));
    this.registerDomEvent(doc, 'scroll', event => {
      if (!this.toolbars.get(doc)?.contains(event.target) && !this.preserveThoughtDraft(doc)) this.dismissToolbar(doc);
    }, true);
    this.registerDomEvent(doc, 'pointerdown', event => {
      if (!event.target.closest?.('.inkstone-selection-toolbar') && !this.preserveThoughtDraft(doc)) { this.toolbarStates.delete(doc); this.hideToolbars(); }
    });
  }
  restoreReadingProperties(doc) {
    for (const { name, value, priority } of this.readingOriginals.get(doc) || []) {
      if (value) doc.body.style.setProperty(name, value, priority); else doc.body.style.removeProperty(name);
    }
  }
  applyReadingPreferences(documents = this.documents) {
    for (const doc of documents) {
      this.restoreReadingProperties(doc);
      if (this.settings.readingLineHeight) doc.body.style.setProperty('--inkstone-line-height', this.settings.readingLineHeight);
      if (this.settings.readingLineWidth) doc.body.style.setProperty('--inkstone-line-width', this.settings.readingLineWidth);
    }
  }
  previewReadingLayout(view, controls, key, onClose) {
    const pane = view.contentEl;
    const win = pane.ownerDocument.defaultView;
    const t = source => this.t(source);
    if (!win.getComputedStyle(pane).getPropertyValue('--inkstone-paper')) {
      new Notice(t('此排版需要墨读浅色主题。'));
      return;
    }
    const restorePosition = this.reading.beginLayoutPreview(view);
    // Read the actual theme/snippet width without the saved vault override.
    this.restoreReadingProperties(pane.ownerDocument);
    const themeWidth = win.getComputedStyle(pane).getPropertyValue('--inkstone-line-width');
    this.applyReadingPreferences([pane.ownerDocument]);
    const panel = controls.createDiv({cls: 'inkstone-layout-preview'});
    const captions = [];
    const select = (label, options) => {
      const input = panel.createEl('select', {cls: 'dropdown'});
      captions.push(() => input.setAttribute('aria-label', t(label)));
      for (const [value, text] of options) {
        const option = input.createEl('option', {attr: {value}});
        captions.push(() => { option.textContent = t(text); });
      }
      return input;
    };
    const scene = select('试读排版', Object.entries(PRESETS).map(([id, [name]]) => [id, name]));
    const width = select('阅读行宽', ['', '32em', '36em', '40em', '48em'].map(x => [x, x || '跟随主题']));
    const height = select('阅读行高', ['1.5', '1.6', '1.75', '1.85', '1.9', '2'].map(x => [x, x + '×']));
    const cancel = panel.createEl('button');
    const apply = panel.createEl('button');
    const hint = panel.createEl('small', {attr: {role: 'status'}});
    const original = pane.querySelector(view.getMode() === 'preview' ? '.markdown-preview-view' : '.markdown-source-view');
    const file = view.file;
    const update = () => {
      pane.style.setProperty('--inkstone-preview-width', width.value || themeWidth);
      pane.style.setProperty('--inkstone-preview-height', height.value);
      const narrow = original && original.clientWidth < parseFloat(width.value) * parseFloat(win.getComputedStyle(original).fontSize);
      const message = !original?.classList.contains('is-readable-line-width') ? '开启「可读行宽」后行宽生效。'
        : narrow ? '当前窗格比设定行宽窄。' : '';
      hint.textContent = [message, scene.value === 'paper' && '应用后开启灰阶'].filter(Boolean).map(t).join(' ');
      hint.hidden = !hint.textContent;
    };
    const choose = () => { [, width.value, height.value] = PRESETS[scene.value]; };
    const close = () => {
      pane.style.removeProperty('--inkstone-preview-width');
      pane.style.removeProperty('--inkstone-preview-height');
      panel.remove();
      onClose();
      restorePosition();
      return true;
    };
    close.refreshLanguage = () => {
      for (const caption of captions) caption();
      cancel.textContent = t('取消');
      apply.textContent = t('应用到本库');
      update();
    };
    scene.value = key;
    scene.onchange = () => { choose(); update(); };
    width.onchange = height.onchange = update;
    cancel.onclick = close;
    apply.onclick = () => {
      if (!panel.isConnected || !this.active || view.file !== file || this.app.workspace.activeLeaf !== view.leaf) return;
      close();
      this.applyReadingPreset(scene.value, width.value, height.value).catch(() => new Notice(t('未能保存阅读排版。')));
    };
    choose();
    close.refreshLanguage();
    scene.focus();
    return close;
  }
  async applyReadingPreset(key, width, height) {
    if (!Object.hasOwn(PRESETS, key)) return;
    this.settings.readingLineWidth = width ?? PRESETS[key][1];
    this.settings.readingLineHeight = height ?? PRESETS[key][2];
    this.applyReadingPreferences();
    if (key === 'paper') await this.setMonochrome(true);
    else await this.saveData(this.settings);
  }
  async setReadingPreference(key, value) { this.settings[key] = value; this.applyReadingPreferences(); await this.saveData(this.settings); }
  async setMonochrome(value) {
    this.settings.monochrome = value;
    for (const doc of this.documents) doc.body.classList.toggle('inkstone-annotations-monochrome', value);
    await this.saveData(this.settings);
  }
  scheduleToolbar(doc) {
    if (!this.active || !this.settings.toolbar || this.modals.size || doc.activeElement?.closest?.('.inkstone-selection-toolbar')) return;
    const previous = this.toolbarTimers.get(doc);
    if (previous) doc.defaultView.clearTimeout(previous);
    this.toolbarTimers.set(doc, doc.defaultView.setTimeout(() => { this.toolbarTimers.delete(doc); this.showToolbar(doc); }, 120));
  }
  hideToolbars() {
    for (const [doc, toolbar] of this.toolbars) {
      const draft = this.active && toolbar.inkstoneGetDraft?.();
      const capture = this.toolbarStates?.get(doc)?.capture;
      const filePath = capture?.filePath;
      if (draft && filePath) {
        this.sessionDrafts ||= new Map();
        this.sessionDrafts.delete(filePath);
        const archived = { note: draft.note, quote: draft.quote, kind: draft.kind, color: draft.color };
        this.sessionDrafts.set(filePath, archived);
        this.draftsByCapture ||= new WeakMap();
        this.draftsByCapture.set(capture, archived);
        while (this.sessionDrafts.size > 10) this.sessionDrafts.delete(this.sessionDrafts.keys().next().value);
      }
      toolbar.inkstoneDispose?.(); toolbar.remove();
    }
    this.toolbars.clear();
  }
  preserveThoughtDraft(doc) {
    if (!this.toolbars.get(doc)?.inkstoneHasDraft?.()) return false;
    const capture = this.toolbarStates.get(doc)?.capture;
    if (!capture) return false;
    try { this.assertCurrent(capture); return true; } catch { return false; }
  }
  forgetDraft(capture, savedNote, previous) {
    const draft = this.sessionDrafts?.get(capture?.filePath);
    if (!draft) return;
    // A transaction can synchronously dismiss its own composer. Discard
    // that temporary archive only after success, preserving an earlier draft.
    if (this.draftsByCapture?.get(capture) === draft) {
      this.sessionDrafts.delete(capture.filePath);
      if (previous && draft !== previous) this.sessionDrafts.set(capture.filePath, previous);
    }
    const remaining = this.sessionDrafts.get(capture.filePath);
    if (!savedNote || !remaining?.copied) return;
    const quote = capture.annotation?.text ?? capture.snapshot.slice(capture.from, capture.to);
    if (remaining.quote === quote && remaining.note.trim() === savedNote.trim()) {
      this.sessionDrafts.delete(capture.filePath);
    }
  }
  dismissToolbar(doc, discardDraft = false) {
    if (discardDraft && this.toolbars.get(doc)?.inkstoneDiscardDraft) {
      this.toolbars.get(doc).inkstoneDiscardDraft();
      this.forgetDraft(this.toolbarStates.get(doc)?.capture);
    }
    const state = this.toolbarStates.get(doc);
    if (state) state.dismissed = true;
    this.hideToolbars();
  }
  positionToolbar(toolbar, capture, rect) {
    const win = toolbar.ownerDocument.defaultView;
    const viewport = win.visualViewport;
    const x = viewport?.offsetLeft || 0, y = viewport?.offsetTop || 0;
    const width = viewport?.width || win.innerWidth, height = viewport?.height || win.innerHeight;
    toolbar.style.maxHeight = Math.max(0, height - 16) + 'px';
    toolbar.style.maxWidth = Math.max(0, width - 16) + 'px';
    const viewRect = capture.view.contentEl.getBoundingClientRect();
    const bounds = toolbar.getBoundingClientRect();
    const center = rect?.width ? rect.left + rect.width / 2 : viewRect.left + viewRect.width / 2;
    const above = rect?.height ? rect.top - bounds.height - 10 : viewRect.top + 8;
    const below = rect?.height ? rect.bottom + 10 : above;
    const belowFits = below + bounds.height <= y + height - 8;
    const top = Platform?.isAndroidApp && belowFits ? below : above >= y + 8 ? above : below;
    toolbar.style.left = Math.max(x + 8, Math.min(center - bounds.width / 2, x + width - bounds.width - 8)) + 'px';
    toolbar.style.top = Math.max(y + 8, Math.min(top, y + height - bounds.height - 8)) + 'px';
  }
  async copySelection(capture, text, doc, asQuote = false) {
    this.assertCurrent(capture);
    if (asQuote) {
      const link = this.app.fileManager.generateMarkdownLink(capture.view.file, '');
      text = [...annotationExcerpts.quoteLines(text), '', this.t('来源：{link}', { link })].join('\n');
    }
    await doc.defaultView.navigator.clipboard.writeText(text);
    new Notice(this.t('已复制选中文字。'));
  }
  showToolbar(doc) {
    if (this.toolbars.get(doc)?.classList?.contains('inkstone-annotation-menu')) return;
    if (!this.active || !this.settings.toolbar || this.modals.size || doc.querySelector('.modal-container, .menu') || doc.activeElement?.closest?.('.inkstone-selection-toolbar')) return;
    let capture;
    try {
      const view = this.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view || view.containerEl.ownerDocument !== doc) return this.hideToolbars();
      if (view.getMode() !== 'preview' && !view.editor.somethingSelected()) { this.toolbarStates.delete(doc); return this.hideToolbars(); }
      try { capture = this.capture(); }
      catch (error) {
        const selection = doc.getSelection();
        if (view.getMode() !== 'preview' || !/复杂格式|同一段|同一行|跨段划线|原生高亮为只读|含有 Markdown/.test(error.message) ||
            !selection?.toString().trim() || !view.contentEl.contains(selection.anchorNode) || !view.contentEl.contains(selection.focusNode)) throw error;
        capture = { view, filePath: view.file.path, snapshot: view.getViewData(), reading: true, quoteOnly: selection.toString() };
      }
    } catch { this.toolbarStates.delete(doc); return this.hideToolbars(); }
    const previous = this.toolbarStates.get(doc);
    if (previous && previous.capture.view === capture.view && previous.capture.filePath === capture.filePath && previous.capture.reading === capture.reading && previous.capture.snapshot === capture.snapshot && previous.capture.from === capture.from && previous.capture.to === capture.to && previous.capture.quoteOnly === capture.quoteOnly && (previous.dismissed || this.toolbars.get(doc)?.isConnected)) return;
    this.toolbarStates.set(doc, { capture, dismissed: false });
    this.hideToolbars();
    const selection = doc.getSelection();
    const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
    const copiedText = capture.reading ? selection.toString() : capture.snapshot.slice(capture.from, capture.to);
    const toolbar = doc.createElement('div'); toolbar.className = 'inkstone-selection-toolbar';
    toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', this.t('墨读快捷标注'));
    toolbar.addEventListener('pointerdown', event => event.preventDefault());
    toolbar.addEventListener('mousedown', event => event.preventDefault());
    const row = doc.createElement('div'); row.className = 'inkstone-toolbar-actions'; toolbar.appendChild(row);
    const styles = doc.createElement('div'); styles.className = 'inkstone-toolbar-styles'; styles.hidden = true;
    styles.id = 'inkstone-toolbar-styles'; styles.setAttribute('role', 'group'); styles.setAttribute('aria-label', this.t('划线样式'));
    toolbar.appendChild(styles);
    const run = work => {
      this.dismissToolbar(doc);
      Promise.resolve().then(() => { this.assertCurrent(capture); return work(); }).catch(error => new Notice(this.t(error.message || '操作未完成，请重新选择文字。')));
    };
    const add = (parent, label, icon, text, work, keepOpen = false, literal = false) => {
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'inkstone-toolbar-action';
      button.setAttribute('aria-label', literal ? label : this.t(label)); button.title = literal ? label : this.t(label);
      if (icon) {
        const glyph = doc.createElement('span'); glyph.className = 'inkstone-toolbar-icon'; glyph.setAttribute('aria-hidden', 'true');
        setIcon(glyph, icon); button.appendChild(glyph);
      }
      if (text) { const caption = doc.createElement('span'); caption.textContent = literal ? text : this.t(text); button.appendChild(caption); }
      button.addEventListener('click', event => {
        event.preventDefault(); event.stopPropagation();
        const anchor = button.getBoundingClientRect();
        if (keepOpen) work(event, anchor); else run(() => work(event, anchor));
      });
      parent.appendChild(button); return button;
    };
    add(row, '复制', 'copy', '复制', () => this.copySelection(capture, copiedText, doc));
    if (capture.quoteOnly) {
      add(row, '复制为引用并附出处', null, '复制为引用并附出处', () => this.copySelection(capture, copiedText, doc, true));
      doc.body.appendChild(toolbar); this.toolbars.set(doc, toolbar);
      return this.positionToolbar(toolbar, capture, rect);
    }
    const stroke = doc.createElement('div'); stroke.className = 'inkstone-toolbar-stroke'; row.appendChild(stroke);
    const kind = capture.annotation?.kind || this.settings.lastKind;
    const color = capture.annotation ? capture.annotation.color : this.settings.lastColor;
    const mark = add(stroke, '划线', kind === 'underline' ? 'underline' : 'highlighter', '划线', () => this.commit(capture, { kind, color }));
    const label = this.annotationLabel({kind, color});
    const colorName = kind === 'highlight' && this.t(PALETTE.find(([id]) => id === color)?.[1] || '高亮');
    mark.title = [this.t('划线'), colorName && colorName !== label && colorName, label].filter(Boolean).join(' · ');
    mark.setAttribute('aria-label', mark.title);
    if (kind === 'highlight') mark.firstElementChild.createEl('span', {cls: `inkstone-toolbar-sample inkstone-swatch-${color}`});
    const toggle = add(stroke, '划线样式', 'chevron-down', '', event => {
      styles.hidden = !styles.hidden;
      toggle.setAttribute('aria-expanded', String(!styles.hidden));
      this.positionToolbar(toolbar, capture, rect);
      if (!styles.hidden && event.detail === 0) styles.querySelector('button')?.focus();
    }, true);
    toggle.classList.add('inkstone-toolbar-dropdown'); toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', styles.id);
    for (const [nextColor, label] of PALETTE) {
      const display = this.annotationLabel({kind: 'highlight', color: nextColor});
      const button = add(styles, display, null, display, () => this.commit(capture, { kind: 'highlight', color: nextColor }), false, true);
      button.classList.add('inkstone-toolbar-style');
      button.setAttribute('aria-pressed', String(kind === 'highlight' && color === nextColor));
      const dot = doc.createElement('span'); dot.className = `inkstone-toolbar-dot inkstone-swatch-${nextColor}`; dot.setAttribute('aria-hidden', 'true');
      button.prepend(dot);
    }
    const underline = add(styles, '下划线', null, '下划线', () => this.commit(capture, { kind: 'underline' }));
    underline.classList.add('inkstone-toolbar-style', 'inkstone-toolbar-underline'); underline.setAttribute('aria-pressed', String(kind === 'underline'));
    if (!capture.multiParagraph) add(row, '写想法', 'message-square', this.settings.language === 'en' ? '想法' : '写想法', () => this.showSelectionIdea(capture, rect, copiedText));
    const more = add(row, '更多', 'ellipsis', '', (_event, anchor) => {
      const menu = new Menu();
      menu.addItem(item => item.setTitle(this.t('打开标注侧栏')).setIcon('list').onClick(() => this.showAnnotations()));
      menu.addItem(item => item.setTitle(this.t('导出当前笔记摘录')).setIcon('file-output').onClick(() => run(() => this.exportAnnotations())));
      if (capture.annotation) menu.addItem(item => item.setTitle(this.t('删除标注')).setIcon('eraser').onClick(() => {
        this.removeAnnotation(capture.annotation.from, capture).catch(() => {});
      }));
      menu.showAtPosition({ x: anchor.left, y: anchor.bottom + 4 }, doc);
    });
    more.setAttribute('aria-haspopup', 'menu');
    doc.body.appendChild(toolbar); this.toolbars.set(doc, toolbar);
    this.positionToolbar(toolbar, capture, rect);
  }
  assertEditableRange(snapshot, filePath, from, to) {
    if (this.settings?.nativeHighlights && this.recordsFor(snapshot, filePath).some(record =>
      record.native && from < record.to && to > record.from)) {
      throw new Error('原生高亮为只读，请在源码中修改。');
    }
  }
  captureEditor(editor, info) {
    const view = this.currentView();
    if (view.editor !== editor || view.file.path !== info.file?.path) throw new Error('请在当前笔记中重新选择文字。');
    if (editor.listSelections().length !== 1) throw new Error('请一次只选择一段文字。');
    const snapshot = editor.getValue();
    const from = editor.posToOffset(editor.getCursor('from')), to = editor.posToOffset(editor.getCursor('to'));
    this.assertEditableRange(snapshot, view.file.path, from, to);
    const annotation = this.recordsFor(snapshot, view.file.path).find(record => from >= record.contentFrom && to <= record.contentTo);
    if (!annotation || from !== to) validateSelection({ document: snapshot, from, to });
    const multiParagraph = /[\r\n]/.test(snapshot.slice(from, to));
    return { view, editor, filePath: view.file.path, snapshot, from, to, annotation, reading: false, multiParagraph };
  }
  readingSectionInfo(view, paragraph, snapshot) {
    let element = paragraph;
    while (element && element !== view.contentEl && !this.sections.has(element)) element = element.parentElement;
    const mapped = this.sections.get(element);
    const info = mapped?.context.getSectionInfo(mapped.element);
    if (!mapped || mapped.context.sourcePath !== view.file.path || !info || info.lineStart !== info.lineEnd || !element.classList.contains('el-p')) throw new Error('此段含有复杂格式，请切换到编辑视图标注。');
    if (info.text !== snapshot) throw new Error('笔记正在更新，请重新选择文字后标注。');
    return info;
  }
  readingSection(view, paragraph) {
    const snapshot = view.getViewData();
    const info = this.readingSectionInfo(view, paragraph, snapshot);
    const lines = snapshot.split('\n');
    const raw = lines[info.lineStart]?.replace(/\r$/, '');
    const projection = projectReadingParagraph(raw);
    if (!projection) throw new Error('此段含有复杂格式，请切换到编辑视图标注。');
    const lineOffset = lines.slice(0, info.lineStart).reduce((offset, line) => offset + line.length + 1, 0);
    return { snapshot, projection, lineOffset };
  }
  captureReadingParagraphs(view, range, first) {
    const invalid = new Error('跨段划线只支持用空行分开的普通段落。');
    const last = range.endContainer.parentElement?.closest('p');
    if (!last || first.closest('.markdown-embed') || first.firstChild !== range.startContainer || last.firstChild !== range.endContainer) throw invalid;
    const snapshot = view.getViewData(), lines = snapshot.split('\n');
    let start, end;
    // Check each rendered sibling against its own source line, even for repeated sentences.
    for (let el = first.parentElement; ; el = el.nextElementSibling) {
      const p = el?.firstElementChild;
      if (!p || p.tagName !== 'P' || el.childElementCount !== 1 || p.childNodes.length !== 1 || p.firstChild.nodeType !== 3) throw invalid;
      const { lineStart } = this.readingSectionInfo(view, p, snapshot);
      if (!Number.isInteger(lineStart) || lines[lineStart]?.replace(/\r$/, '') !== p.textContent) throw invalid;
      if (end !== undefined && (lineStart <= end || lines.slice(end + 1, lineStart).some(line => line.trim()))) throw invalid;
      start ??= lineStart;
      end = lineStart;
      if (p === last) break;
    }
    const offset = line => lines.slice(0, line).reduce((sum, value) => sum + value.length + 1, 0);
    const from = offset(start) + range.startOffset, to = offset(end) + range.endOffset;
    validateSelection({ document: snapshot, from, to });
    return { view, editor: view.editor, filePath: view.file.path, snapshot, from, to, reading: true, multiParagraph: true };
  }
  captureReading(view) {
    const doc = view.containerEl.ownerDocument;
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || !view.contentEl.contains(selection.anchorNode) || !view.contentEl.contains(selection.focusNode)) throw new Error('请先选中笔记中的普通文字，再添加标注。');
    const range = selection.getRangeAt(0), paragraph = range.startContainer.parentElement?.closest('p');
    if (!paragraph) throw new Error('请只选择同一段中的普通文字。');
    if (!paragraph.contains(range.endContainer)) {
      if (selection.rangeCount > 1) throw new Error('请一次只选择一段文字。');
      return this.captureReadingParagraphs(view, range, paragraph);
    }
    const { snapshot, projection, lineOffset } = this.readingSection(view, paragraph);
    const walker = doc.createTreeWalker(paragraph, 4);
    let node, text = '', position = 0, from = null, to = null;
    while ((node = walker.nextNode())) {
      if (node.parentElement?.closest('sup.footnote-ref, .footnote-ref')) continue;
      if (node === range.startContainer) from = position + range.startOffset;
      if (node === range.endContainer) to = position + range.endOffset;
      text += node.nodeValue; position += node.nodeValue.length;
    }
    if (text !== projection.text || from === null || to === null || from >= to || projection.starts.slice(from, to).includes(-1)) throw new Error('此选区含有复杂格式，请切换到编辑视图标注。');
    const sourceFrom = lineOffset + projection.starts[from], sourceTo = lineOffset + projection.ends[to - 1];
    this.assertEditableRange(snapshot, view.file.path, sourceFrom, sourceTo);
    validateSelection({ document: snapshot, from: sourceFrom, to: sourceTo });
    const annotation = this.recordsFor(snapshot, view.file.path).find(record => sourceFrom >= record.contentFrom && sourceTo <= record.contentTo);
    return { view, editor: view.editor, filePath: view.file.path, snapshot, from: sourceFrom, to: sourceTo, annotation, reading: true };
  }
  capture() { const view = this.currentView(); return view.getMode() === 'preview' ? this.captureReading(view) : this.captureEditor(view.editor, view); }
  selectionError(error) {
    const text = this.t(error.message);
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!error.message.includes('复杂格式') || view?.getMode() !== 'preview' || !view.file) return new Notice(text);
    const doc = view.containerEl.ownerDocument;
    const capture = {view, filePath:view.file.path, snapshot:view.getViewData()};
    const selection = doc.getSelection()?.toString();
    const message = doc.createDocumentFragment();
    message.append(doc.createTextNode(text));
    const action = (label, run) => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = this.t(label);
      button.addEventListener('click', async () => {
        try { this.assertCurrent(capture); await run(); notice.hide?.(); }
        catch (failure) { new Notice(this.t(failure.message)); }
      });
      message.append(button);
    };
    action('切换到编辑视图', () => {
      const state = view.leaf.getViewState();
      return view.leaf.setViewState({...state, state:{...state.state,mode:'source'}});
    });
    if (selection) {
      action('复制', () => this.copySelection(capture, selection, doc));
      action('复制为引用并附出处', () => this.copySelection(capture, selection, doc, true));
    }
    const notice = new Notice(message, 8000);
  }
  openAnnotation(capture = null, kind) {
    try { this.hideToolbars(); new AnnotationModal(this, capture || this.capture(), kind).open(); }
    catch (error) { this.selectionError(error); }
  }
  showAnnotationMenu(from, context = this.getAnnotationContext(), anchor, focusFirst = false) {
    try {
      if (!context) throw new Error('请先打开一篇 Markdown 笔记。');
      this.assertCurrent(context);
      const annotation = this.recordsFor(context.snapshot, context.filePath).find(record => record.from === from);
      if (!annotation) throw new Error('标注已发生变化，请重新点击。');
      const doc = context.view.containerEl.ownerDocument;
      if (!anchor?.isConnected || anchor.ownerDocument !== doc || !context.view.contentEl.contains(anchor) || anchor.textContent !== annotation.text) throw new Error('标注正在更新，请重新点击。');
      const rect = anchor.getBoundingClientRect();
      const capture = { ...context, editor: context.view.editor, from: annotation.contentFrom, to: annotation.contentTo, annotation, reading: context.view.getMode() === 'preview' };
      this.showAnnotationPopover(capture, annotation, rect, { anchor, focusFirst });
    } catch (error) { new Notice(this.t(error.message)); }
  }
  showSidebarAnnotationMenu(from, context, anchor) {
    try {
      if (!context) throw new Error('请先打开一篇 Markdown 笔记。');
      this.assertCurrent(context);
      const annotation = this.recordsFor(context.snapshot, context.filePath).find(record => record.from === from);
      if (!annotation) throw new Error('标注已发生变化，请重新点击。');
      const doc = context.view.containerEl.ownerDocument;
      if (!anchor?.isConnected || anchor.ownerDocument !== doc || !anchor.matches?.('button') ||
          !this.app.workspace.getLeavesOfType(annotationViews.VIEW_TYPE).some(leaf => leaf.view.contentEl?.ownerDocument === doc && leaf.view.contentEl.contains(anchor))) {
        throw new Error('标注列表正在更新，请重新点击「编辑」。');
      }
      const capture = { ...context, editor: context.view.editor, from: annotation.contentFrom, to: annotation.contentTo, annotation, reading: context.view.getMode() === 'preview' };
      this.showAnnotationPopover(capture, annotation, anchor.getBoundingClientRect(), { anchor, focusFirst: true });
    } catch (error) { new Notice(this.t(error.message)); }
  }
  showSelectionIdea(capture, rect, text) {
    try {
      this.assertCurrent(capture);
      if (capture.multiParagraph) throw new Error('写想法时请只选择一段文字。');
      const record = capture.annotation || { kind: 'underline', text, note: '' };
      this.showAnnotationPopover(capture, record, rect, { startComposer: true });
    } catch (error) { new Notice(this.t(error.message)); }
  }
  writeThought(capture = null) {
    try {
      capture = capture || this.capture();
      const selection = capture.view.containerEl.ownerDocument.getSelection();
      const rect = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : null;
      const text = capture.annotation?.text || (capture.reading ? selection.toString() : capture.snapshot.slice(capture.from, capture.to));
      this.showSelectionIdea(capture, rect, text);
    } catch (error) { this.selectionError(error); }
  }
  showAnnotationPopover(capture, record, rect, { anchor, focusFirst = false, startComposer = false } = {}) {
    const doc = capture.view.containerEl.ownerDocument;
    this.hideToolbars();
    this.toolbarStates.set(doc, { capture, dismissed: true, anchor });
    const timer = this.toolbarTimers.get(doc);
    if (timer) { doc.defaultView.clearTimeout(timer); this.toolbarTimers.delete(doc); }
    let menu;
    const perform = async work => {
      try {
        this.assertCurrent(capture);
        await work();
        this.dismissToolbar(doc);
      } catch (error) {
        if (!menu.isConnected) new Notice(this.t(error.message));
        throw error;
      }
    };
    const close = () => { menu.inkstoneDiscardDraft?.(); this.forgetDraft(capture); this.dismissToolbar(doc); if (anchor?.isConnected) anchor.focus({ preventScroll: true }); };
    menu = annotationMenu.createAnnotationMenu({
      doc, record, startComposer, t: (source, params) => this.t(source, params), labelForRecord: item => this.annotationLabel(item),
      bindSaveHotkey: save => {
        const scope = new Scope(this.app.scope);
        scope.register(['Mod'], 'Enter', event => {
          if (menu.contains(event.target) && !event.isComposing) { save(); return false; }
        });
        this.app.keymap.pushScope(scope);
        return () => this.app.keymap.popScope(scope);
      },
      onStyle: options => perform(() => this.commit(capture, options)),
      onSaveNote: (note, style = record) => perform(() => {
        if (!capture.annotation && !note.trim()) throw new Error('请先写下想法，再保存。');
        return this.commit(capture, { kind: style.kind, color: style.color, note });
      }),
      onDelete: () => perform(() => this.removeAnnotation(capture.annotation.from, capture)),
      onClose: close,
      onCancel: startComposer ? close : undefined,
      onResize: () => { if (menu?.isConnected) this.positionToolbar(menu, capture, rect); },
    });
    menu.addEventListener('pointerdown', event => {
      if (!event.target.closest('textarea, input')) event.preventDefault();
    });
    menu.addEventListener('mousedown', event => {
      if (!event.target.closest('textarea, input')) event.preventDefault();
    });
    doc.body.appendChild(menu); this.toolbars.set(doc, menu);
    this.positionToolbar(menu, capture, rect);
    const viewport = doc.defaultView?.visualViewport;
    if (viewport) {
      const reposition = () => {
        if (menu.isConnected) this.positionToolbar(menu, capture, anchor?.isConnected ? anchor.getBoundingClientRect() : rect);
      };
      viewport.addEventListener('resize', reposition);
      viewport.addEventListener('scroll', reposition);
      const dispose = menu.inkstoneDispose;
      menu.inkstoneDispose = () => {
        viewport.removeEventListener('resize', reposition);
        viewport.removeEventListener('scroll', reposition);
        dispose?.();
      };
    }
    if (focusFirst) menu.querySelector('button')?.focus();
  }
  editAnnotation(from, context = this.getAnnotationContext()) {
    try {
      if (!context) throw new Error('请先打开一篇 Markdown 笔记。');
      this.assertCurrent(context);
      const annotation = this.recordsFor(context.snapshot, context.filePath).find(record => record.from === from);
      if (!annotation) throw new Error('标注已发生变化，请重新选择。');
      this.openAnnotation({ ...context, editor: context.view.editor, from: annotation.contentFrom, to: annotation.contentTo, annotation, reading: context.view.getMode() === 'preview' });
    } catch (error) { new Notice(this.t(error.message)); }
  }
  async removeAnnotation(from, context = this.getAnnotationContext()) {
    try {
      if (!context) throw new Error('请先打开一篇 Markdown 笔记。');
      this.assertCurrent(context);
      const plan = buildRemoveAnnotationPlan({ document: context.snapshot, from });
      await this.applyPlan(context, plan); this.hideToolbars();
    } catch (error) { new Notice(this.t(error.message)); throw error; }
  }
  async quickUnderline(capture = null) {
    try { await this.commit(capture || this.capture(), { kind: 'underline' }); }
    catch (error) { this.selectionError(error); }
  }
  async quickHighlight(color) {
    try { await this.commit(this.capture(), { kind: 'highlight', color }); }
    catch (error) { this.selectionError(error); }
  }
  assertCurrent(capture) {
    if (!this.active) throw new Error('标注插件已关闭。');
    if (this.currentView() !== capture.view || capture.view.file?.path !== capture.filePath) throw new Error('当前笔记已切换，请关闭面板后重新选择文字。');
    const text = capture.view.getMode() === 'preview' ? capture.view.getViewData() : capture.view.editor.getValue();
    if (text !== capture.snapshot) throw new Error('笔记已发生变化，请关闭面板后重新选择文字。');
  }
  async inEditor(view, work) {
    const state = view.leaf.getViewState(), reading = view.getMode() === 'preview';
    if (reading) await view.leaf.setViewState({ ...state, state: { ...state.state, mode: 'source' } });
    try { return await work(view.editor); }
    finally { if (reading && view.file?.path === state.state?.file) await view.leaf.setViewState(state); }
  }
  async applyPlan(capture, plan) {
    this.assertCurrent(capture);
    const after = applyChanges(capture.snapshot, plan.changes);
    await this.inEditor(capture.view, editor => {
      this.assertCurrent(capture);
      if (editor.getValue() !== capture.snapshot) throw new Error('笔记已发生变化，请重新选择文字。');
      const changes = plan.changes.map(change => ({ from: editor.offsetToPos(change.from), to: editor.offsetToPos(change.to), text: change.text }));
      editor.transaction({ changes }, 'inkstone-annotation');
      editor.setCursor(editor.offsetToPos(plan.caretOffset));
      this.lastAction = { view: capture.view, filePath: capture.filePath, before: capture.snapshot, after };
    });
    // Footnote-only edits may reuse the rendered paragraph without rerunning its postprocessor.
    this.readingRefreshes.set(capture.view, { filePath: capture.filePath, before: capture.snapshot, after });
    this.refreshReadingTargets(capture.view, after);
  }
  async commit(capture, options) {
    this.assertCurrent(capture);
    this.assertEditableRange(capture.snapshot, capture.filePath, capture.from, capture.to);
    const plan = capture.annotation
      ? buildEditAnnotationPlan({ document: capture.snapshot, from: capture.annotation.from, ...options })
      : buildAnnotationPlan({ document: capture.snapshot, from: capture.from, to: capture.to, ...options });
    const previous = this.sessionDrafts?.get(capture.filePath);
    await this.applyPlan(capture, plan);
    const doc = capture.view.containerEl.ownerDocument;
    if (this.toolbarStates.get(doc)?.capture === capture) this.toolbars.get(doc)?.inkstoneDiscardDraft?.();
    this.forgetDraft(capture, options.note, previous);
    this.settings.lastKind = options.kind === 'highlight' ? 'highlight' : 'underline';
    if (options.color) this.settings.lastColor = options.color;
    this.hideToolbars(); await this.saveData(this.settings);
  }
  async undoAnnotation() {
    const action = this.lastAction;
    if (!action) return;
    try {
      if (this.currentView() !== action.view || action.view.file?.path !== action.filePath) throw new Error('请先打开刚才标注的笔记。');
      const current = action.view.getMode() === 'preview' ? action.view.getViewData() : action.view.editor.getValue();
      if (current !== action.after) throw new Error('笔记已发生其他修改，请使用编辑器的系统撤销。');
      await this.inEditor(action.view, editor => {
        this.assertCurrent({ view: action.view, filePath: action.filePath, snapshot: action.after });
        editor.undo();
        if (editor.getValue() !== action.before) throw new Error('撤销历史已变化，请在编辑视图中检查撤销结果。');
      });
      this.readingRefreshes.set(action.view, { filePath: action.filePath, before: action.after, after: action.before });
      this.refreshReadingTargets(action.view, action.before);
      this.lastAction = null;
    } catch (error) { new Notice(this.t(error.message)); }
  }
  async revealAnnotation(from, context = this.getAnnotationContext()) {
    try {
      if (!context) return;
      this.assertCurrent(context);
      this.reading?.rememberReturn(context.view);
      this.app.workspace.setActiveLeaf(context.view.leaf, { focus: true });
      if (context.view.getMode() === 'preview') {
        const node = [...context.view.contentEl.querySelectorAll(`[data-inkstone-from="${from}"], [data-inkstone-native="${from}"]`)].find(candidate => {
          const rendered = this.readingTargets.get(candidate);
          return rendered?.filePath === context.filePath && rendered.snapshot === context.snapshot && rendered.from === from && candidate.textContent === rendered.text;
        });
        if (node) { node.scrollIntoView({ block: 'center', behavior: 'instant' }); node.focus({ preventScroll: true }); return; }
      }
      await this.inEditor(context.view, editor => {
        this.assertCurrent(context);
        const pos = editor.offsetToPos(from); editor.setCursor(pos); editor.scrollIntoView({ from: pos, to: pos }, true);
      });
    } catch (error) { new Notice(this.t(error.message)); }
  }
  t(source, params = {}) {
    if (typeof annotationI18n !== 'undefined') return annotationI18n.translate(this.settings?.language, source, params);
    return source.replace(/\{(\w+)\}/g, (match, key) => Object.hasOwn(params, key) ? String(params[key]) : match);
  }
  cleanColorLabel(value) { return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 40) : ''; }
  annotationLabel(record) {
    if (record.native) return this.t('原生高亮');
    if (record.kind === 'underline') return this.t('下划线');
    return this.cleanColorLabel(this.settings.colorLabels?.[record.color]) || this.t(PALETTE.find(([color]) => color === record.color)?.[1] || '高亮');
  }
  async navigateAnnotation(direction) {
    try {
      const context = this.getAnnotationContext();
      if (!context?.records.length) throw new Error('当前笔记还没有墨读标注。');
      this.assertCurrent(context);
      const { view, records } = context;
      let position;
      if (view.getMode() !== 'preview') position = view.editor.posToOffset(view.editor.getCursor());
      else {
        const focused = view.containerEl.ownerDocument.activeElement;
        const target = this.readingTargets.get(focused);
        if (target?.filePath === context.filePath && target.snapshot === context.snapshot) position = target.from;
        else {
          const scroller = view.contentEl.querySelector('.markdown-preview-view');
          const top = scroller?.getBoundingClientRect().top ?? 0;
          const candidates = [...view.contentEl.querySelectorAll(this.settings.nativeHighlights ? '[data-inkstone-from], [data-inkstone-native]' : '[data-inkstone-from]')].filter(node => {
            const mapped = this.readingTargets.get(node);
            return mapped?.filePath === context.filePath && mapped.snapshot === context.snapshot && node.getBoundingClientRect().height > 0;
          });
          const nearest = direction > 0 ? candidates.find(node => node.getBoundingClientRect().bottom >= top)
            : candidates.reverse().find(node => node.getBoundingClientRect().top <= top);
          position = nearest ? this.readingTargets.get(nearest).from + (direction > 0 ? -1 : 1) : (direction > 0 ? Infinity : -1);
        }
      }
      const record = direction > 0 ? records.find(item => item.from > position) : [...records].reverse().find(item => item.from < position);
      if (!record) throw new Error(direction > 0 ? '已到最后一条标注。' : '已到第一条标注。');
      await this.revealAnnotation(record.from, context);
    } catch (error) { new Notice(this.t(error.message)); }
  }
  restoreThoughtDraft() {
    this.hideToolbars();
    if (!this.sessionDrafts?.size) return new Notice(this.t('本次会话没有可恢复的想法草稿。'));
    new ThoughtDraftModal(this).open();
  }
  selectedMarkdownFiles(selected) {
    const files = new Map();
    const visit = entry => {
      if (Array.isArray(entry?.children)) entry.children.forEach(visit);
      else if (entry?.extension === 'md') files.set(entry.path, entry);
    };
    selected.forEach(visit);
    return [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
  }
  chooseExcerptSource() { new ExcerptSourceModal(this).open(); }
  headingsFor(file, snapshot) {
    const cached = this.app.metadataCache?.getFileCache(file)?.headings || [];
    const candidates = [];
    const formatted = /`|\*\*|__|~~|==|\[\[|\]\]|\[\^|!\[|\[[^\]]*\]\s*\([^)]*\)|<\/?[A-Za-z][^>]*>|<!--|-->|\*[^*\r\n]+\*|_[^_\r\n]+_/;
    for (const heading of cached) {
      const offset = heading.position?.start?.offset;
      if (!Number.isInteger(offset) || offset < 0 || offset >= snapshot.length || (offset && !/[\r\n]/.test(snapshot[offset - 1]))) continue;
      const [line, nextLine = ''] = snapshot.slice(offset).split(/\r\n|\r|\n/, 2);
      const atx = line.match(/^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*$/);
      const setext = nextLine.match(/^ {0,3}(=+|-+)[ \t]*$/);
      const matches = atx ? atx[1].length === heading.level && atx[2].replace(/[ \t]+#+[ \t]*$/, '') === heading.heading
        : setext && /^ {0,3}\S/.test(line) && (setext[1][0] === '=' ? 1 : 2) === heading.level && line.trim() === heading.heading;
      if (!matches || !heading.heading || formatted.test(heading.heading)) continue;
      const from = offset + (atx ? line.match(/^ {0,3}#{1,6}[ \t]+/)[0].length : line.indexOf(line.trim()));
      candidates.push({ heading, from });
    }
    // Current source protection is shared across all candidates in this snapshot.
    const allowed = new Set(annotationCore.unprotectedOffsets(snapshot, candidates.map(candidate => candidate.from)));
    return candidates.filter(candidate => allowed.has(candidate.from)).map(candidate => candidate.heading)
      .sort((a, b) => a.position.start.offset - b.position.start.offset);
  }
  headingTargets(headings) {
    const stack = [], paths = new Map(), counts = new Map();
    for (const heading of headings) {
      while (stack.length && stack.at(-1).level >= heading.level) stack.pop();
      stack.push(heading);
      const path = stack.map(item => item.heading).join('#');
      paths.set(heading, path);
      for (const key of new Set([heading.heading, path])) {
        const normalized = key.toLowerCase();
        counts.set(normalized, (counts.get(normalized) || 0) + 1);
      }
    }
    for (const [heading, path] of paths) {
      const target = [heading.heading, path].find(item => counts.get(item.toLowerCase()) === 1);
      paths.set(heading, target && !/[#|]/.test(heading.heading) ? '#' + target : '');
    }
    return paths;
  }
  sourceLinkFor(file, snapshot, path, record) {
    const headings = this.headingsFor(file, snapshot);
    const section = headings.findLast(item => item.position.start.offset <= record.from);
    const target = this.headingTargets(headings).get(section) || '';
    return this.app.fileManager.generateMarkdownLink(file, path, target, this.t('原文'));
  }
  excerptLines(file, snapshot, path, generatedAt, records = this.recordsFor(snapshot, file.path)) {
    const headings = this.headingsFor(file, snapshot);
    const targets = this.headingTargets(headings);
    const link = subpath => this.app.fileManager.generateMarkdownLink(file, path, subpath, this.t('原文'));
    return annotationExcerpts.buildExcerptLines({ template:this.settings.excerptTemplate, sourceName: file.basename, records, generatedAt,
      sourceLink: link(''), headings, linkForHeading: heading => link(targets.get(heading)),
      labelForRecord: record => this.annotationLabel(record), t: (source, params) => this.t(source, params) });
  }
  uniqueExcerptPath(base) {
    let path = `${base}.md`, sequence = 2;
    while (this.app.vault.getAbstractFileByPath(path)) path = `${base}-${sequence++}.md`;
    return path;
  }
  validateExcerptSelection(context, records) {
    this.assertCurrent(context);
    const current = new Set(context.records);
    if (!records.length || records.some(item => !current.has(item))) throw new Error('标注已发生变化，请重新选择。');
  }
  async copyExcerpts(context, records, plainText = false) {
    this.validateExcerptSelection(context, records);
    const text = plainText
      ? records.map(record => [record.text, record.note].filter(Boolean).join('\n')).join('\n\n')
      : this.excerptLines(context.view.file, context.snapshot, '', new Date().toISOString(), records).join('\n');
    await context.view.containerEl.ownerDocument.defaultView.navigator.clipboard.writeText(text);
    new Notice(this.t('已复制到剪贴板。'));
  }
  async returnToSource() {
    const { sourcePath, filters } = this.lastExport || {};
    const file = sourcePath && this.app.vault.getAbstractFileByPath(sourcePath);
    if (!file || file.extension !== 'md') throw new Error('未找到原笔记。');
    const workspace = this.app.workspace;
    const leaf = workspace.getLeavesOfType('markdown').find(item => item.view.file === file);
    if (leaf) await workspace.revealLeaf(leaf);
    else await workspace.getLeaf('tab').openFile(file);
    if (leaf && leaf.view.file === file) workspace.setActiveLeaf(leaf, {focus:true});
    const sidebar = workspace.getLeavesOfType(annotationViews.VIEW_TYPE)[0]?.view;
    if (filters && sidebar && this.getAnnotationContext()?.filePath === sourcePath) {
      sidebar.render();
      sidebar.query = filters.query;
      sidebar.filter = filters.filter;
      sidebar.thoughtsOnly = filters.thoughtsOnly;
      sidebar.render();
      if (sidebar.listEl) sidebar.listEl.scrollTop = filters.scrollTop;
    }
  }
  async exportAnnotations(context = this.getAnnotationContext(), records = context?.records) {
    try {
      if (!context?.records.length) throw new Error('当前笔记还没有墨读标注。');
      this.validateExcerptSelection(context, records);
      const file = context.view.file;
      const folder = file.parent?.path && file.parent.path !== '/' ? file.parent.path + '/' : '';
      const path = this.uniqueExcerptPath(folder + this.t('{name}-墨读摘录', { name: file.basename }));
      const lines = this.excerptLines(file, context.snapshot, path, new Date().toISOString(), records);
      const bar = this.app.workspace.getLeavesOfType(annotationViews.VIEW_TYPE)[0]?.view;
      const filters = bar?.renderedFilePath === context.filePath ? {
        query:bar.query, filter:bar.filter, thoughtsOnly:bar.thoughtsOnly, scrollTop:bar.listEl?.scrollTop || 0,
      } : null;
      const exported = await this.app.vault.create(path, lines.join('\n'));
      this.lastExport = { path, sourcePath:context.filePath, count:records.length, filters };
      await this.app.workspace.getLeaf('tab').openFile(exported);
    } catch (error) { new Notice(this.t(error.message)); }
  }
  async exportSelectedAnnotations(selected) {
    try {
      const files = this.selectedMarkdownFiles(selected);
      const path = this.uniqueExcerptPath(this.t('墨读摘录汇总'));
      const generatedAt = new Date().toISOString(), sections = [];
      for (const file of files) {
        const view = this.app.workspace.getLeavesOfType('markdown').map(leaf => leaf.view).find(view => view.file?.path === file.path);
        const snapshot = view ? (view.getMode() === 'preview' ? view.getViewData() : view.editor.getValue()) : await this.app.vault.cachedRead(file);
        if (this.recordsFor(snapshot, file.path).length) sections.push(this.excerptLines(file, snapshot, path, generatedAt).join('\n'));
      }
      if (!sections.length) throw new Error('所选笔记没有墨读标注。');
      const exported = await this.app.vault.create(path, sections.join('\n---\n\n'));
      await this.app.workspace.getLeaf('tab').openFile(exported);
    } catch (error) { new Notice(this.t(error.message)); }
  }
  turnPage(direction) {
    try {
      const view = this.currentView();
      const scroller = view.getMode() === 'preview' ? view.contentEl.querySelector('.markdown-preview-view') : view.contentEl.querySelector('.cm-scroller');
      if (!scroller) return;
      const distance = Math.max(1, scroller.clientHeight - Math.min(80, scroller.clientHeight * 0.15));
      scroller.scrollTo({ top: Math.max(0, Math.min(scroller.scrollTop + direction * distance, scroller.scrollHeight - scroller.clientHeight)), left: scroller.scrollLeft, behavior: 'instant' });
      this.reading?.recordPage(view);
    } catch (error) { new Notice(this.t(error.message)); }
  }
};
