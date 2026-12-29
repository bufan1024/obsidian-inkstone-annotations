'use strict';

const messages = Object.freeze({
  '墨读：从文件夹生成阅读目录': 'Inkstone: Create a reading index from a folder',
  '选择包含章节笔记的文件夹': 'Choose a folder of chapter notes',
  '生成阅读目录': 'Create reading index',
  '阅读目录': 'Reading index',
  '包含子文件夹': 'Include subfolders',
  '没有可加入目录的 Markdown 笔记。': 'No Markdown notes to include in the index.',
});

function registerBookIndex(plugin, { registerFolderNote, byPath, noteHeader }) {
  registerFolderNote(plugin, {
    id: 'create-book-index',
    name: '墨读：从文件夹生成阅读目录',
    placeholder: '选择包含章节笔记的文件夹',
    action: '生成阅读目录',
    empty: '没有可加入目录的 Markdown 笔记。',
    prepare(folder, title, container, Setting, refresh) {
      let recursive = false;
      new Setting(container).setName(plugin.t('包含子文件夹')).addToggle(input =>
        input.setValue(false).onChange(value => { recursive = value; refresh(); }));
      return {
        filename: plugin.t('阅读目录'),
        files() {
          const files = [];
          function visit(dir) {
            for (const file of dir.children) {
              if (Array.isArray(file.children)) {
                if (recursive) visit(file);
                continue;
              }
              if (file.extension?.toLowerCase() !== 'md') continue;
              const classes = plugin.app.metadataCache.getFileCache(file)?.frontmatter?.cssclasses;
              if (![].concat(classes || []).includes('inkstone-book-index')) files.push(file);
            }
          }
          visit(folder);
          return files.sort(byPath);
        },
        render(links) {
          const lines = noteHeader(title, ['inkstone-book-index']);
          links.forEach((target, i) => lines.push((i + 1) + '. ' + target));
          return [...lines, ''].join('\n');
        },
      };
    },
  });
}

module.exports = { registerBookIndex, messages };
