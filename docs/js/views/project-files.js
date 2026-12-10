import { call } from '../api.js';
import { state, userName } from '../store.js';
import { $, esc, ago, fileSize, modal, confirmBox, toast, fileToBase64, downloadBase64 } from '../util.js';
import { t } from '../i18n.js';
import { icon } from '../icons.js';

/*
 * 项目文件：照片、文件、链接、文件夹（一层一层）。
 * 可以选文件、选整个文件夹，或直接拖进来。上传在背景进行，右下角看进度，可以先去别的页面。
 */

const isPhoto = (f) => f.kind === 'file' && /^image\//.test(f.mimeType || '');
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true });

/** 文件图示：缩图，或印着副档名的小方块 */
function face(f, thumbs) {
  if (f.kind === 'folder') return `<span class="pf-face pf-folder">${icon('folder', 34)}</span>`;
  if (f.kind === 'link') return `<span class="pf-face">${icon('link', 28)}</span>`;
  if (thumbs?.[f.id]) return `<span class="pf-face pf-photo"><img src="${esc(thumbs[f.id])}" alt="" loading="lazy"></span>`;
  if (isPhoto(f)) return `<span class="pf-face">${icon('image', 30)}</span>`;
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(f.name || '') || [])[1] || '';
  const kind = /^(pdf)$/i.test(ext) ? 'x-pdf' : /^(docx?|odt|rtf|txt|md)$/i.test(ext) ? 'x-doc' : /^(xlsx?|csv|ods)$/i.test(ext) ? 'x-xls' : /^(pptx?|key|odp)$/i.test(ext) ? 'x-ppt' : '';
  return `<span class="pf-face">${ext ? `<span class="pf-ext ${kind}">${esc(ext.toUpperCase())}</span>` : icon('file', 30)}</span>`;
}

/** 概览页的「最近的文件」小格子 */
export function recentFiles(files, thumbs, projectId) {
  const list = files.filter((f) => f.kind !== 'folder').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, 6);
  return list.map((f) => `<a class="pf-mini" href="#/projects/p/${projectId}?tab=files${f.parentId ? '&f=' + f.parentId : ''}" title="${esc(f.name)}" data-face="${f.id}">${face(f, thumbs)}<small>${esc(f.name)}</small></a>`).join('');
}

/** 缩图晚一步才拿到：补进已经画好的格子 */
export function fillThumbs(root, files, thumbs) {
  root.querySelectorAll('[data-face]').forEach((el) => {
    const f = files.find((x) => x.id === el.dataset.face);
    if (f && thumbs[f.id]) el.querySelector('.pf-face').outerHTML = face(f, thumbs);
  });
}

/* ---------------- 文件分页 ---------------- */
export function renderFiles(box, ctx) {
  const { project, files, thumbs, canUpload, refresh } = ctx;
  const folder = files.find((f) => f.id === ctx.folderId && f.kind === 'folder') || null;
  const here = folder ? folder.id : '';
  const link = (id) => `#/projects/p/${project.id}?tab=files${id ? '&f=' + id : ''}`;
  const kids = files.filter((f) => f.parentId === here);
  const folders = kids.filter((f) => f.kind === 'folder').sort(byName);
  const rest = kids.filter((f) => f.kind !== 'folder').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const photos = rest.filter(isPhoto);
  const inside = (id) => files.filter((f) => f.parentId === id).length;
  const trail = [];
  for (let f = folder, i = 0; f && i < 30; f = files.find((x) => x.id === f.parentId), i++) trail.unshift(f);

  const tools = (f) => f.canEdit ? `<span class="pf-tools"><button type="button" class="icon-btn" data-ren="${f.id}" title="${t('改名 / 移动')}" aria-label="${t('改名 / 移动')}">${icon('edit', 14)}</button><button type="button" class="icon-btn danger-text" data-del="${f.id}" title="${t('删除')}" aria-label="${t('删除')}">${icon('trash', 14)}</button></span>` : '';
  const card = (f) => {
    const open = f.kind === 'folder' ? `<a class="pf-open" href="${link(f.id)}">` : f.kind === 'link' ? `<a class="pf-open" href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">` : `<button type="button" class="pf-open" data-get="${f.id}">`;
    const end = f.kind === 'file' ? '</button>' : '</a>';
    const sub = f.kind === 'folder' ? t('{n} 项', { n: inside(f.id) }) : f.kind === 'link' ? t('链接') + ' · ' + esc(userName(f.uploadedBy)) : `${fileSize(f.size)} · ${esc(userName(f.uploadedBy))} · ${ago(f.createdAt)}`;
    return `<div class="pf-card">${open}${face(f, thumbs)}<span class="pf-name" title="${esc(f.name)}">${esc(f.name)}</span><small class="muted">${sub}</small>${end}${tools(f)}</div>`;
  };

  box.innerHTML = `
    <div class="pf-bar">
      <nav class="crumbs" aria-label="${t('文件夹')}"><a href="${link('')}">${t('项目文件')}</a>${trail.map((f) => `<span>›</span><a href="${link(f.id)}">${esc(f.name)}</a>`).join('')}</nav>
      ${canUpload ? `<div class="head-actions">
        <button class="btn btn-ghost btn-sm" id="pf-mk">${icon('folderPlus', 15)} ${t('新文件夹')}</button>
        <button class="btn btn-ghost btn-sm" id="pf-link">${icon('link', 15)} ${t('贴链接')}</button>
        <button class="btn btn-ghost btn-sm" id="pf-dir">${icon('folder', 15)} ${t('上传文件夹')}</button>
        <button class="btn btn-primary btn-sm" id="pf-up">${icon('upload', 15)} ${t('上传照片 / 文件')}</button>
      </div>` : ''}
    </div>
    <div class="pf-zone" id="pf-zone">
      ${folders.length ? `<h5>${t('文件夹')}</h5><div class="pf-grid">${folders.map(card).join('')}</div>` : ''}
      ${rest.length ? `${folders.length ? `<h5>${t('照片和文件')}</h5>` : ''}<div class="pf-grid">${rest.map(card).join('')}</div>` : ''}
      ${!kids.length ? `<div class="pf-empty">${icon('upload', 30)}<b>${canUpload ? t('把照片、文件或整个文件夹拖到这里') : t('这里还没有文件')}</b>${canUpload ? `<span class="muted small">${t('或按右上角的「上传」。单个文件最大 {max} MB。', { max: state.app.maxUploadMb || 25 })}</span>` : ''}</div>`
        : canUpload ? `<p class="pf-hint muted small">${t('也可以把照片、文件或整个文件夹拖到这里。')}</p>` : ''}
    </div>
    <input type="file" id="pf-files" multiple hidden><input type="file" id="pf-dirs" webkitdirectory multiple hidden>`;

  const find = (id) => files.find((f) => f.id === id);
  box.querySelectorAll('[data-get]').forEach((b) => b.addEventListener('click', () => {
    const f = find(b.dataset.get);
    if (isPhoto(f)) return viewer(photos, photos.indexOf(f), thumbs, refresh);
    download(f, b);
  }));
  box.querySelectorAll('[data-ren]').forEach((b) => b.addEventListener('click', () => editForm(find(b.dataset.ren), files, refresh)));
  box.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => remove(find(b.dataset.del), refresh)));
  if (!canUpload) return;

  const send = (entries) => upload(project, here, entries, refresh);
  $('#pf-up', box).addEventListener('click', () => $('#pf-files', box).click());
  $('#pf-dir', box).addEventListener('click', () => $('#pf-dirs', box).click());
  $('#pf-files', box).addEventListener('change', (e) => { send([...e.target.files].map((file) => ({ file, dirs: [] }))); e.target.value = ''; });
  $('#pf-dirs', box).addEventListener('change', (e) => {
    // webkitRelativePath：'照片/第一天/a.jpg'（有些手机不支援，就当成一般文件）
    send([...e.target.files].map((file) => ({ file, dirs: (file.webkitRelativePath || '').split('/').slice(0, -1) })));
    e.target.value = '';
  });
  $('#pf-mk', box).addEventListener('click', () => modal({
    title: t('新文件夹'), submitText: t('建立'),
    body: `<label>${t('名称')}<input name="name" maxlength="100" required placeholder="${t('例如：活动照片')}"></label>`,
    async onSubmit(form) {
      if (!form.name.value.trim()) throw new Error(t('请填写名称'));
      await call('files.folder', { projectId: project.id, parentId: here, name: form.name.value });
      refresh();
    },
  }));
  $('#pf-link', box).addEventListener('click', () => modal({
    title: t('贴链接'), submitText: t('建立'),
    body: `<label>${t('标题')}<input name="name" maxlength="150" required></label>
      <label>${t('链接')}<input name="url" type="url" required placeholder="https://drive.google.com/…"></label>`,
    async onSubmit(form) {
      await call('files.link', { projectId: project.id, parentId: here, name: form.name.value, url: form.url.value });
      refresh();
    },
  }));

  /* 拖进来 */
  const zone = $('#pf-zone', box);
  let depth = 0;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  zone.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; zone.classList.add('over'); });
  zone.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  zone.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove('over'); });
  zone.addEventListener('drop', async (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    zone.classList.remove('over');
    send(await dropped(e.dataTransfer));
  });
}

/** 拖进来的东西（含文件夹）→ [{ file, dirs }] */
async function dropped(dt) {
  const roots = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean); // 要在第一个 await 之前拿完
  if (!roots.length) return [...dt.files].map((file) => ({ file, dirs: [] }));
  const out = [];
  const walk = async (entry, dirs) => {
    if (entry.isFile) {
      const file = await new Promise((ok) => entry.file(ok, () => ok(null)));
      if (file) out.push({ file, dirs });
      return;
    }
    const reader = entry.createReader();
    for (;;) { // 一次最多给 100 个，要一直读到没有为止
      const batch = await new Promise((ok) => reader.readEntries(ok, () => ok([])));
      if (!batch.length) break;
      for (const x of batch) await walk(x, [...dirs, entry.name]);
    }
  };
  for (const r of roots) await walk(r, []);
  return out;
}

// 没拖准的话，浏览器会直接打开那张照片、离开平台：在文件页挡下来
for (const ev of ['dragover', 'drop']) document.addEventListener(ev, (e) => { if (location.hash.includes('tab=files') && e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });

/* ---------------- 动作 ---------------- */
async function download(f, btn) {
  btn?.classList.add('busy');
  try {
    const d = await call('files.download', { id: f.id });
    downloadBase64(d.data, f.name, d.mimeType);
  } catch (e) { toast(e.message, 'error'); }
  btn?.classList.remove('busy');
}

async function remove(f, refresh) {
  const msg = f.kind === 'folder' ? t('删除文件夹「{name}」和里面的全部东西？', { name: f.name }) : t('删除「{name}」？', { name: f.name });
  if (!(await confirmBox(msg, t('删除')))) return false;
  try {
    await call('files.delete', { id: f.id });
    toast(t('已删除'));
    refresh();
    return true;
  } catch (e) { toast(e.message, 'error'); return false; }
}

/** 文件夹清单（缩排），不含自己和自己里面的 */
function folderOptions(files, self) {
  const out = [['', t('项目文件')]];
  const walk = (pid, depth) => files.filter((f) => f.kind === 'folder' && f.parentId === pid && f.id !== self.id).sort(byName).forEach((f) => {
    out.push([f.id, '　'.repeat(depth) + f.name]);
    if (depth < 30) walk(f.id, depth + 1);
  });
  walk('', 1);
  return out;
}

function editForm(f, files, refresh) {
  modal({
    title: t('改名 / 移动'),
    body: `<label>${t('名称')}<input name="name" maxlength="200" required value="${esc(f.name)}"></label>
      <label>${t('放在哪个文件夹')}<select name="parentId">${folderOptions(files, f).map(([id, label]) => `<option value="${esc(id)}" ${id === f.parentId ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>`,
    async onSubmit(form) {
      if (!form.name.value.trim()) throw new Error(t('请填写名称'));
      await call('files.update', { id: f.id, name: form.name.value, parentId: form.parentId.value });
      toast(t('已保存'));
      refresh();
    },
  });
}

/* ---------------- 看照片 ---------------- */
const blobs = new Map(); // 看过的照片留着，不用再下载一次

async function photoUrl(f) {
  if (blobs.has(f.id)) return blobs.get(f.id);
  const d = await call('files.download', { id: f.id });
  const bytes = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: f.mimeType }));
  blobs.set(f.id, url);
  if (blobs.size > 30) { const old = blobs.keys().next().value; URL.revokeObjectURL(blobs.get(old)); blobs.delete(old); }
  return url;
}

function viewer(list, index, thumbs, refresh) {
  const el = document.createElement('div');
  el.className = 'viewer';
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  document.body.appendChild(el);
  document.body.classList.add('no-scroll');
  let at = index;
  const close = () => { el.remove(); document.body.classList.remove('no-scroll'); document.removeEventListener('keydown', key); window.removeEventListener('hashchange', close); };
  const step = (n) => { if (list.length > 1) { at = (at + n + list.length) % list.length; show(); } };
  const key = (e) => {
    if (document.querySelector('.modal-backdrop')) return; // 正在确认删除
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  };
  document.addEventListener('keydown', key);
  window.addEventListener('hashchange', close);

  async function show() {
    const f = list[at];
    const small = thumbs?.[f.id];
    el.innerHTML = `
      <div class="viewer-top"><span class="grow"><b>${esc(f.name)}</b><small>${at + 1} / ${list.length} · ${fileSize(f.size)} · ${esc(userName(f.uploadedBy))} · ${ago(f.createdAt)}</small></span>
        <button type="button" data-v="dl" title="${t('下载')}" aria-label="${t('下载')}">${icon('download', 20)}</button>
        ${f.canEdit ? `<button type="button" data-v="del" title="${t('删除')}" aria-label="${t('删除')}">${icon('trash', 20)}</button>` : ''}
        <button type="button" data-v="x" title="${t('关闭')}" aria-label="${t('关闭')}">${icon('x', 22)}</button></div>
      <div class="viewer-stage">${small ? `<img class="blur" src="${esc(small)}" alt="">` : ''}<span class="viewer-wait"><span class="spinner"></span>${t('载入中…')}</span></div>
      ${list.length > 1 ? `<button type="button" class="viewer-nav prev" data-v="prev" aria-label="${t('上一张')}">‹</button><button type="button" class="viewer-nav next" data-v="next" aria-label="${t('下一张')}">›</button>` : ''}`;
    el.focus();
    const stage = $('.viewer-stage', el);
    const broken = (msg) => { if (stage.isConnected) stage.innerHTML = `<p>${esc(msg)}</p>`; };
    try {
      const url = await photoUrl(f);
      if (!stage.isConnected) return; // 已经翻到别张
      const img = new Image();
      img.alt = f.name;
      img.onload = () => { if (stage.isConnected) stage.replaceChildren(img); };
      img.onerror = () => broken(t('这种照片格式浏览器打不开，请按下载。'));
      img.src = url;
    } catch (e) { broken(e.message); }
  }
  el.addEventListener('click', async (e) => {
    const v = e.target.closest('[data-v]')?.dataset.v;
    if (v === 'prev') step(-1);
    else if (v === 'next') step(1);
    else if (v === 'dl') download(list[at], e.target.closest('button'));
    else if (v === 'del') { if (await remove(list[at], refresh)) close(); }
    else if (v === 'x' || e.target.classList.contains('viewer-stage')) close();
  });
  show();
}

/* ---------------- 上传（背景进行） ---------------- */
const JUNK = /^(\.ds_store|thumbs\.db|desktop\.ini|\._.*)$/i;

/** 照片 → 小缩图（data URL）；做不出来就不要缩图 */
async function makeThumb(file) {
  if (!/^image\//.test(file.type)) return '';
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 300 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.65, 0.45, 0.25]) {
      const out = c.toDataURL('image/jpeg', q);
      if (out.length <= 40000) return out;
    }
  } catch { /* HEIC 之类浏览器读不了的格式 */ }
  return '';
}

let chain = Promise.resolve();
let active = 0;
window.addEventListener('beforeunload', (e) => { if (active) e.preventDefault(); });

/** entries: [{ file, dirs:['照片','第一天'] }]。一批接一批，不会同时挤在一起 */
function upload(project, parentId, entries, refresh) {
  const max = (state.app.maxUploadMb || 25) * 1024 * 1024;
  const list = entries.filter((x) => x.file && !JUNK.test(x.file.name));
  if (!list.length) return;
  active++;
  chain = chain.then(() => run(project, parentId, list, max, refresh)).catch(() => {}).finally(() => { active--; });
}

async function run(project, parentId, list, max, refresh) {
  const failed = [];
  let done = 0;
  let ok = 0;
  let stop = false;
  const panel = document.createElement('div');
  panel.className = 'up-panel';
  panel.setAttribute('role', 'status');
  document.querySelectorAll('.up-panel').forEach((p) => p.remove());
  document.body.appendChild(panel);
  const draw = (end) => {
    panel.innerHTML = `
      <div class="up-head"><b>${end ? (failed.length ? t('上传完成 {ok} 个，{bad} 个失败', { ok, bad: failed.length }) : t('上传完成，共 {n} 个', { n: ok })) : t('上传中 {done} / {total}', { done, total: list.length })}</b>
        <button type="button" class="link-btn small" data-x>${end ? t('关闭') : t('停止')}</button></div>
      <div class="kc-progress big"><span style="width:${((done / list.length) * 100).toFixed(1)}%"></span></div>
      ${failed.length ? `<ul>${failed.slice(0, 8).map((f) => `<li>${esc(f.name)}<br><small class="danger-text">${esc(f.why)}</small></li>`).join('')}${failed.length > 8 ? `<li class="muted">${t('还有 {n} 个', { n: failed.length - 8 })}</li>` : ''}</ul>` : ''}`;
    panel.querySelector('[data-x]').addEventListener('click', () => { if (end) panel.remove(); else { stop = true; panel.querySelector('[data-x]').disabled = true; } });
  };
  draw();

  // 先把文件夹建好
  const folderId = { '': parentId };
  const paths = [...new Set(list.flatMap((x) => x.dirs.map((_, i) => x.dirs.slice(0, i + 1).join('/'))))].sort((a, b) => a.split('/').length - b.split('/').length);
  for (const path of paths) {
    const cut = path.lastIndexOf('/');
    const up = cut < 0 ? '' : path.slice(0, cut);
    if (folderId[up] === undefined || stop) continue;
    try { folderId[path] = (await call('files.folder', { projectId: project.id, parentId: folderId[up], name: path.slice(cut + 1) })).id; } catch { /* 里面的文件会记成失败 */ }
  }

  const one = async ({ file, dirs }) => {
    try {
      if (file.size > max) throw new Error(t('超过 {max} MB，请放到 Drive 再贴链接', { max: max / 1024 / 1024 }));
      if (!file.size) throw new Error(t('这是空的文件'));
      const to = folderId[dirs.join('/')];
      if (to === undefined) throw new Error(t('文件夹建不起来'));
      const [data, thumb] = [await fileToBase64(file), await makeThumb(file)];
      await call('files.upload', { projectId: project.id, parentId: to, fileName: file.name, mimeType: file.type, data, thumb });
      ok++;
    } catch (e) { failed.push({ name: file.name, why: e.message }); }
    done++;
    draw();
  };
  // 第一个先单独传（后台可能要建 Drive 文件夹），之后两个一起
  const queue = list.slice();
  await one(queue.shift());
  const worker = async () => { while (queue.length && !stop) await one(queue.shift()); };
  await Promise.all([worker(), worker()]);

  if (ok) call('files.announce', { projectId: project.id, count: ok }).catch(() => {});
  draw(true);
  if (!failed.length) setTimeout(() => panel.remove(), 5000);
  // 还停在这个项目才重画，不要把人从别的页面拉回来
  if (location.hash.startsWith('#/projects/p/' + project.id) && !document.querySelector('.modal-backdrop,.viewer')) refresh();
}
