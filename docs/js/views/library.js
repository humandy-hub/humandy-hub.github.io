import { call } from '../api.js';
import { state, userName, canManage } from '../store.js';
import { $, esc, ago, fileSize, modal, confirmBox, toast, fileToBase64, downloadBase64 } from '../util.js';
import { tSys, t } from '../i18n.js';
import { rank, levelName, LEVELS } from './access.js';
import { saveBtn, bindSaveBtns } from '../bookmarks.js';

function icon(item) {
  if (!item.isFile) return '🔗';
  const n = (item.fileName || '').toLowerCase();
  if (/\.pdf$/.test(n)) return '📕';
  if (/\.(docx?|odt|rtf)$/.test(n)) return '📘';
  if (/\.(xlsx?|csv|ods)$/.test(n)) return '📗';
  if (/\.(pptx?|key|odp)$/.test(n)) return '📙';
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(n)) return '🖼';
  if (/\.(mp4|mov|mp3|m4a|wav)$/.test(n)) return '🎞';
  if (/\.(zip|rar|7z)$/.test(n)) return '🗜';
  return '📄';
}

export async function view(folderId, query) {
  const view = $('#view');
  const folders = await call('library.folders');
  const current = folders.find((f) => f.id === folderId) || folders[0];
  if (current && current.id !== folderId) {
    history.replaceState(null, '', '#/library/' + current.id);
  }
  const items = current ? await call('library.items', { folderId: current.id }) : [];
  const can = (level) => !!current && rank(current.myLevel || 'none') >= rank(level);
  const canUpload = can('contribute');

  view.innerHTML = `
    <div class="lib">
      <aside class="card lib-tree">
        <div class="lib-tree-head"><b>${t('资料库')}</b>${canManage() ? `<button class="link-btn small" id="new-folder">${t('＋ 分类')}</button>` : ''}</div>
        ${folders.map((f) => `
          <a class="lib-folder ${current && f.id === current.id ? 'active' : ''}" href="#/library/${f.id}">
            <span>📁 ${esc(tSys(f.name))}</span><small>${f.count}</small>
          </a>`).join('') || `<p class="muted small">${t('还没有分类')}</p>`}
      </aside>
      <section class="lib-main">
        ${current ? `
          <div class="card lib-head">
            <div>
              <h2>${esc(tSys(current.name))}</h2>
              ${current.description ? `<p class="muted">${esc(tSys(current.description))}</p>` : ''}
              <p class="muted small">${t('你的权限：{level}', { level: levelName(current.myLevel) })}</p>
            </div>
            <div class="lib-actions">
              ${canUpload ? `<button class="btn btn-primary" id="upload">${t('⬆ 上传文件')}</button><button class="btn btn-ghost" id="add-link">${t('🔗 贴链接')}</button>` : ''}
              ${can('manage') ? `<button class="btn btn-ghost btn-sm" id="edit-folder">${t('设定')}</button>` : ''}
            </div>
          </div>
          <div class="card lib-items">
            ${items.length ? items.map((i) => `
              <div class="lib-item" data-item="${i.id}">
                <span class="file-icon">${icon(i)}</span>
                <div class="grow">
                  <b>${esc(i.title)}</b>
                  ${i.description ? `<div class="small">${esc(i.description)}</div>` : ''}
                  <div class="muted small">${esc(userName(i.uploadedBy))} · ${ago(i.createdAt)}${i.isFile ? ' · ' + fileSize(i.size) : ''}</div>
                </div>
                <div class="item-actions">
                  ${saveBtn('item', i.id, false)}
                  ${i.isFile ? `<button class="btn btn-ghost btn-sm" data-dl="${i.id}">${t('下载')}</button>` : `<a class="btn btn-ghost btn-sm" href="${esc(i.url)}" target="_blank" rel="noopener">${t('打开')}</a>`}
                  ${(i.uploadedBy === state.me.id && can('contribute')) || can('edit') ? `<button class="icon-btn small danger-text" data-del="${i.id}" title="${t('删除')}">🗑</button>` : ''}
                </div>
              </div>`).join('') : `<div class="empty small">${t('这个分类还没有资料')}</div>`}
          </div>` : `<div class="empty">${t('还没有资料分类')}</div>`}
      </section>
    </div>`;

  bindSaveBtns(view);
  // 从搜索 / 收藏点进来：捲到那一份并标示出来
  const target = query?.get('item') && view.querySelector(`[data-item="${CSS.escape(query.get('item'))}"]`);
  if (target) {
    target.classList.add('flash');
    target.scrollIntoView({ block: 'center' });
  }

  $('#new-folder')?.addEventListener('click', () => folderForm());
  $('#edit-folder')?.addEventListener('click', () => folderForm(current));
  $('#upload')?.addEventListener('click', () => uploadForm(current));
  $('#add-link')?.addEventListener('click', () => linkForm(current));
  view.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    b.textContent = t('下载中…');
    try {
      const f = await call('library.download', { id: b.dataset.dl });
      downloadBase64(f.data, f.fileName, f.mimeType);
    } catch (e) { toast(e.message, 'error'); }
    b.disabled = false;
    b.textContent = t('下载');
  }));
  view.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox(t('确定删除这份资料？'), t('删除')))) return;
    await call('library.delete', { id: b.dataset.del });
    toast(t('已删除'));
    view_(current.id);
  }));
}

const view_ = (id) => view(id);

function folderForm(f) {
  modal({
    title: f ? t('分类设定') : t('新增分类'),
    body: `
      <label>${t('名称')}<input name="name" maxlength="60" required value="${esc(f?.name || '')}" placeholder="${t('例如：Meeting Minutes')}"></label>
      <label>${t('说明')}<input name="description" maxlength="300" value="${esc(f?.description || '')}"></label>
      <label>${t('排序（数字小的在上面）')}<input type="number" name="sort" value="${f?.sort ?? 10}"></label>
      ${!f || state.me.role === 'admin' ? `<label>${t('所有人的预设权限')}<select name="defaultLevel">${LEVELS.map((l) => `<option value="${l}" ${(f?.defaultLevel || 'view') === l ? 'selected' : ''}>${levelName(l)}</option>`).join('')}</select></label>
      <p class="hint">${t('个别成员的权限可以在「成员管理 → 权限」调整。')}</p>` : ''}
      ${f && canManage() ? `<button type="button" class="link-btn danger-text" id="del-folder">${t('删除这个分类')}</button>` : ''}`,
    onMount(form, close) {
      $('#del-folder', form)?.addEventListener('click', async () => {
        try {
          await call('library.deleteFolder', { id: f.id });
          close();
          toast(t('已删除'));
          location.hash = '/library';
        } catch (e) { toast(e.message, 'error'); }
      });
    },
    async onSubmit(form) {
      const saved = await call('library.saveFolder', {
        id: f?.id, name: form.name.value, description: form.description.value,
        sort: Number(form.sort.value || 0), defaultLevel: form.defaultLevel?.value,
      });
      toast(t('已保存'));
      if (location.hash === '#/library/' + saved.id) view_(saved.id);
      else location.hash = '/library/' + saved.id;
    },
  });
}

function uploadForm(folder) {
  const max = state.app.maxUploadMb || 25;
  modal({
    title: t('上传到「{name}」', { name: tSys(folder.name) }),
    submitText: t('上传'),
    body: `
      <label>${t('文件')}<input type="file" name="file" required></label>
      <p class="hint">${t('单个文件最大 {max} MB。上课录影这类大文件，请先放到公司 Google Drive，再用「贴链接」。', { max })}</p>
      <label>${t('标题（不填就用文件名）')}<input name="title" maxlength="150" placeholder="${t('例如：2026-12-04 周会记录')}"></label>
      <label>${t('说明（可选）')}<textarea name="description" rows="2" maxlength="1000"></textarea></label>`,
    async onSubmit(form) {
      const file = form.file.files[0];
      if (!file) throw new Error(t('请选择文件'));
      if (file.size > max * 1024 * 1024) throw new Error(t('文件 {size}，超过 {max} MB。请放到 Drive 后用「贴链接」。', { size: fileSize(file.size), max }));
      const data = await fileToBase64(file);
      await call('library.upload', {
        folderId: folder.id, title: form.title.value, description: form.description.value,
        fileName: file.name, mimeType: file.type, data,
      });
      toast(t('上传完成'));
      view_(folder.id);
    },
  });
}

function linkForm(folder) {
  modal({
    title: t('贴链接到「{name}」', { name: tSys(folder.name) }),
    body: `
      <label>${t('标题')}<input name="title" maxlength="150" required></label>
      <label>${t('链接')}<input name="url" type="url" required placeholder="https://drive.google.com/…"></label>
      <p class="hint">${t('Google Drive 的文件请先在 Drive 里「分享」给团队成员的 Google 账号，不要设成「知道链接的人都能看」。')}</p>
      <label>${t('说明（可选）')}<textarea name="description" rows="2" maxlength="1000"></textarea></label>`,
    async onSubmit(form) {
      await call('library.addLink', { folderId: folder.id, title: form.title.value, url: form.url.value, description: form.description.value });
      toast(t('已新增'));
      view_(folder.id);
    },
  });
}
