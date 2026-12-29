'use strict';

const messages = Object.freeze({
  '墨读：从图片文件夹生成漫画章节': 'Inkstone: Create a comic chapter from images',
  '选择包含漫画图片的文件夹': 'Choose a folder of comic images',
  '生成漫画章节': 'Create comic chapter',
  '漫画章节': 'Comic chapter',
  '阅读方式': 'Reading mode',
  '分页连读': 'Continuous pages',
  '无缝条漫': 'Seamless strip',
  '双页，左起': 'Two pages, left to right',
  '双页，右起': 'Two pages, right to left',
  '用「{name}」作封面': 'Use “{name}” as the cover',
  '封面排在最前，双页阅读时单独显示。': 'Place the cover first, on its own page in a spread.',
  '整页适应阅读窗格': 'Fit each page to the reading pane',
  '按文件名自然排序。只新建一篇笔记，保留已有文件。': 'Sort names in natural order and create one new note. Existing files stay unchanged.',
  '当前文件夹里没有可用的图片。': 'No supported images in this folder.',
  '共 {count} 项，首项为「{first}」，末项为「{last}」。': '{count} entries, from “{first}” to “{last}”.',
  '封面': 'Cover',
  '第 {page} 页': 'Page {page}',
  '第 {first}–{last} 页': 'Pages {first}–{last}',
  '文件夹内容或新笔记路径已变化，请重新确认。': 'The source folder or destination changed. Check the preview and confirm again.',
  '文件夹已移动或删除，请重新选择。': 'The folder was moved or deleted. Choose it again.',
  '无法创建笔记，请检查文件名和文件夹。': 'Could not create the note. Check the file name and folder.',
  '已创建「{path}」，请在文件树中打开。': 'Created “{path}”. Open it in the file explorer.',
});

const images = new Set(['avif', 'bmp', 'gif', 'jpeg', 'jpg', 'png', 'svg', 'webp']);
const order = new Intl.Collator('zh-Hans', { numeric: true, sensitivity: 'base' });
const byPath = (a, b) => order.compare(a.path, b.path) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

const isCover = file => /^(?:\d+[ ._-]*)?(?:front[ _-]?cover|cover|封面)$/i.test(file.basename);

function comicFiles(folder, cover) {
  const files = folder.children.filter(file => images.has(file.extension?.toLowerCase())).sort(byPath);
  const index = files.findIndex(isCover);
  if (cover && index > 0) files.unshift(...files.splice(index, 1));
  return files;
}

function noteHeader(title, classes) {
  const heading = title.replace(/[\r\n]/g, ' ').replace(/[\\`*_{}\[\]()#+!<>|~=$&]/g, char => '\\' + char);
  return ['---', 'cssclasses:', ...classes.map(name => '  - ' + name), '---', '', '# ' + heading, ''];
}

function comicMarkdown(title, links, { mode, cover, fit }, t) {
  const spread = mode === 'spread' || mode === 'rtl';
  const classes = [spread ? 'inkstone-comic-spread' : 'inkstone-comic'];
  if (mode === 'strip') classes.push('inkstone-comic-strip');
  if (mode === 'rtl') classes.push('inkstone-comic-rtl');
  if (fit && mode !== 'strip') classes.push('inkstone-comic-fit');
  const lines = noteHeader(title, classes);
  const pages = links.map(value => value.startsWith('!') ? value : '!' + value);
  if (spread) {
    if (cover && pages.length) lines.push('> [!comic-spread] ' + t('封面'), '> ' + pages.shift(), '');
    for (let i = 0; i < pages.length; i += 2) {
      const label = pages[i + 1] ? t('第 {first}–{last} 页', { first: i + 1, last: i + 2 }) : t('第 {page} 页', { page: i + 1 });
      lines.push('> [!comic-spread] ' + label, '> ' + pages[i]);
      if (pages[i + 1]) lines.push('>', '> ' + pages[i + 1]);
      lines.push('');
    }
  } else {
    for (const target of pages) lines.push(target, '');
  }
  return lines.join('\n');
}

// Each command provides its small set of controls, a file selection and a
// renderer. The destination and source list are rechecked at confirmation.
function registerFolderNote(plugin, command) {
  const { FuzzySuggestModal, Modal, Notice, Setting } = require('obsidian');
  const { app } = plugin;
  const t = (key, params) => plugin.t(key, params);
  class NewNote extends Modal {
    constructor(folder) {
      super(app);
      this.folder = folder;
      this.source = folder.path;
    }
    onOpen() {
      plugin.modals.add(this);
      const action = t(command.action);
      this.contentEl.createEl('h2', { text: action });
      this.contentEl.createEl('p', { text: this.source });
      const title = this.source === '/' ? app.vault.getName() : this.folder.name;
      this.note = command.prepare(this.folder, title, this.contentEl, Setting, () => this.preview());
      this.contentEl.createEl('p', { text: t('按文件名自然排序。只新建一篇笔记，保留已有文件。') });
      this.summary = this.contentEl.createEl('p', { attr: { 'aria-live': 'polite' } });
      this.destination = this.contentEl.createEl('p');
      new Setting(this.contentEl).addButton(button => button.setButtonText(t('取消')).onClick(() => this.close()))
        .addButton(button => { this.create = button.setButtonText(action).setCta().onClick(() => this.save()); });
      this.preview();
    }
    preview() {
      const files = this.note.files();
      const path = plugin.uniqueExcerptPath((this.source === '/' ? '' : this.source + '/') + this.note.filename);
      this.summary.setText(files.length ? t('共 {count} 项，首项为「{first}」，末项为「{last}」。', {
        count: files.length, first: files[0].name, last: files[files.length - 1].name,
      }) : t(command.empty));
      this.destination.setText(files.length ? path : '');
      this.create.setDisabled(this.busy || !files.length);
      this.paths = files.map(file => file.path);
      this.path = path;
      return { files, path };
    }
    async save() {
      if (!plugin.active || this.busy || !plugin.modals.has(this)) return;
      const { folder, source, paths } = this;
      const selected = source === '/' ? app.vault.getRoot() : app.vault.getAbstractFileByPath(source);
      if (folder.path !== source || selected !== folder) {
        new Notice(t('文件夹已移动或删除，请重新选择。'));
        this.close();
        return;
      }
      const expected = this.path;
      const { files, path } = this.preview();
      if (!files.length || expected !== path || paths.length !== files.length || files.some((file, i) => file.path !== paths[i])) {
        new Notice(t('文件夹内容或新笔记路径已变化，请重新确认。'));
        return;
      }
      this.busy = true;
      this.create.setDisabled(true);
      try {
        const links = files.map(file => app.fileManager.generateMarkdownLink(file, path));
        if (links.some(value => !value || /[\r\n]/.test(value))) throw new Error('Invalid file link');
        const note = await app.vault.create(path, this.note.render(links));
        this.close();
        if (plugin.active) {
          try { await app.workspace.getLeaf('tab').openFile(note); }
          catch { new Notice(t('已创建「{path}」，请在文件树中打开。', { path })); }
        }
      } catch {
        new Notice(t('无法创建笔记，请检查文件名和文件夹。'));
        this.busy = false;
        this.create.setDisabled(false);
      }
    }
    onClose() { plugin.modals.delete(this); this.contentEl.empty(); }
  }

  function chooseFolder() {
    class Picker extends FuzzySuggestModal {
      getItems() {
        const root = app.vault.getRoot();
        return [root, ...app.vault.getAllLoadedFiles().filter(file => file !== root && Array.isArray(file.children))];
      }
      getItemText(file) { return file.path; }
      onChooseItem(file) { if (plugin.active) new NewNote(file).open(); }
      onOpen() { plugin.modals.add(this); super.onOpen(); }
      onClose() { plugin.modals.delete(this); super.onClose(); }
    }
    const picker = new Picker(app);
    picker.setPlaceholder(t(command.placeholder));
    picker.open();
  }
  plugin.addLocalizedCommand({ id: command.id, name: command.name, callback: chooseFolder });
}

function registerLibrary(plugin) {
  const t = (key, params) => plugin.t(key, params);
  registerFolderNote(plugin, {
    id: 'create-comic-chapter',
    name: '墨读：从图片文件夹生成漫画章节',
    placeholder: '选择包含漫画图片的文件夹',
    action: '生成漫画章节',
    empty: '当前文件夹里没有可用的图片。',
    prepare(folder, title, container, Setting, refresh) {
      const options = { mode: 'pages', fit: false, cover: folder.children.some(file => images.has(file.extension?.toLowerCase()) && isCover(file)) };
      let fit;
      new Setting(container).setName(t('阅读方式')).addDropdown(input => input.addOptions({
        pages: t('分页连读'), strip: t('无缝条漫'), spread: t('双页，左起'), rtl: t('双页，右起'),
      }).setValue(options.mode).onChange(mode => {
        options.mode = mode;
        fit.setDisabled(mode === 'strip');
      }));
      const cover = new Setting(container).setDesc(t('封面排在最前，双页阅读时单独显示。'))
        .addToggle(input => input.setValue(options.cover).onChange(value => { options.cover = value; refresh(); }));
      new Setting(container).setName(t('整页适应阅读窗格')).addToggle(input => {
        fit = input.setValue(options.fit).onChange(value => { options.fit = value; });
      });
      return {
        filename: title + ' - ' + t('漫画章节'),
        files() {
          const files = comicFiles(folder, options.cover);
          const candidate = files.find(isCover) || files[0];
          cover.setName(candidate ? t('用「{name}」作封面', { name: candidate.name }) : t('封面'));
          return files;
        },
        render: links => comicMarkdown(title, links, options, t),
      };
    },
  });
}

module.exports = { registerLibrary, messages, registerFolderNote, byPath, noteHeader, comicFiles, comicMarkdown };
