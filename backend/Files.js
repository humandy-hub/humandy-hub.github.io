/**
 * 项目文件：每个项目里可以放照片、文件、链接，也可以建文件夹（一层一层）。
 * - 看得到项目的人就看得到、可以下载；负责人 / 参与成员 / 分类「编辑」以上 / 有任务在这个项目的人可以上传。
 * - 实际文件存在公司 Drive「Files」里，每个项目一个文件夹；不开公开链接，只能经平台下载。
 * - 照片另存一张小缩图（ProjectThumbs），列表才不用一张一张从 Drive 拿。
 */
const THUMB_MAX = 45000; // 一格最多 50000 字

function projectFiles_(projectId) {
  return Db.live('ProjectFiles').filter(function (f) { return f.projectId === projectId; });
}

function hasTaskIn_(p, me) {
  return Db.live('Tasks').some(function (t) { return t.projectId === p.id && t.assigneeId === me.id; });
}

function canUploadTo_(p, me) {
  return canEditProject_(p, me) || hasTaskIn_(p, me);
}

function pubFile_(f, p, me) {
  return {
    id: f.id, projectId: f.projectId, parentId: f.parentId, kind: f.kind, name: f.name, mimeType: f.mimeType,
    size: Number(f.size || 0), url: f.url, uploadedBy: f.uploadedBy, createdAt: f.createdAt,
    canEdit: canEditProject_(p, me) || (f.uploadedBy === me.id && canUploadTo_(p, me)),
  };
}

function seeProject_(id, me) {
  const p = liveProject_(String(id || ''));
  if (!canSeeProject_(p, me)) throw err_('你没有权限看这个项目', 403);
  return p;
}

function uploadProject_(id, me) {
  const p = seeProject_(id, me);
  if (!canUploadTo_(p, me)) throw err_('你在这个项目没有上传的权限', 403);
  return p;
}

function liveFile_(id) {
  const f = Db.byId('ProjectFiles', String(id || ''));
  if (!f || f.deleted === '1') throw err_('找不到这个文件', 404);
  return f;
}

/** 文件夹编号：空白 = 最外层；不然要是同一个项目里还在的文件夹 */
function parentOf_(p, parentId) {
  const id = String(parentId || '');
  if (!id) return '';
  const f = liveFile_(id);
  if (f.kind !== 'folder' || f.projectId !== p.id) throw err_('找不到这个文件夹', 404);
  return id;
}

/** 档名：拿掉路径和控制字元 */
function fileName_(v, max) {
  return text_(String(v == null ? '' : v).replace(/[\\\/\u0000-\u001f]/g, ' '), max || 200);
}

function filesList_(req, me) {
  const p = seeProject_(req.projectId, me);
  const rows = projectFiles_(p.id);
  const live = {};
  rows.forEach(function (f) { live[f.id] = true; });
  const thumbs = {};
  if (rows.some(isPhoto_)) {
    Db.whereFirst('ProjectThumbs', p.id).forEach(function (t) { if (live[t.id]) thumbs[t.id] = t.data; });
  }
  return { files: rows.map(function (f) { return pubFile_(f, p, me); }), thumbs: thumbs, canUpload: canUploadTo_(p, me) };
}

function isPhoto_(f) {
  return f.kind === 'file' && /^image\//.test(f.mimeType);
}

/** 这个项目在 Drive 的文件夹（第一次上传时自动建） */
function driveFolderOf_(p) {
  if (p.driveFolderId) {
    try {
      const d = DriveApp.getFolderById(p.driveFolderId);
      if (!d.isTrashed()) return d;
    } catch (e) { /* 被删了：重建一个 */ }
  }
  const made = DriveApp.getFolderById(prop_('FILES_FOLDER_ID')).createFolder('项目 - ' + p.title);
  return withLock_(function () {
    Db.forget('Projects');
    const now = liveProject_(p.id);
    if (now.driveFolderId && now.driveFolderId !== p.driveFolderId) { // 别人刚好也建了
      made.setTrashed(true);
      return DriveApp.getFolderById(now.driveFolderId);
    }
    Db.update('Projects', now, { driveFolderId: made.getId() });
    return made;
  });
}

function filesUpload_(req, me) {
  const p = uploadProject_(req.projectId, me);
  const parentId = parentOf_(p, req.parentId);
  const name = required_(fileName_(req.fileName), '文件');
  if (!req.data) throw err_('没有收到文件内容');
  const bytes = Utilities.base64Decode(String(req.data));
  if (bytes.length > APP.MAX_UPLOAD_MB * 1024 * 1024) throw err_('文件超过 ' + APP.MAX_UPLOAD_MB + ' MB，请放到 Drive 后用「贴链接」');
  const blob = Utilities.newBlob(bytes, text_(req.mimeType, 120) || 'application/octet-stream', name);
  const file = driveFolderOf_(p).createFile(blob);
  const thumb = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+\/=]+$/.test(String(req.thumb || '')) && req.thumb.length <= THUMB_MAX ? req.thumb : '';
  return withLock_(function () {
    const row = Db.insert('ProjectFiles', {
      id: uid_(), projectId: p.id, parentId: parentId, kind: 'file', name: name, driveFileId: file.getId(),
      mimeType: blob.getContentType(), size: bytes.length, url: '', uploadedBy: me.id, createdAt: now_(), updatedAt: now_(), deleted: '',
    });
    if (thumb) Db.insert('ProjectThumbs', { projectId: p.id, id: row.id, data: thumb });
    audit_(me, 'files.upload', p.title + ' / ' + name);
    return pubFile_(row, p, me);
  });
}

function filesDownload_(req, me) {
  const f = liveFile_(req.id);
  seeProject_(f.projectId, me);
  if (f.kind !== 'file' || !f.driveFileId) throw err_('找不到这个文件', 404);
  const blob = DriveApp.getFileById(f.driveFileId).getBlob();
  return { fileName: f.name, mimeType: f.mimeType, data: Utilities.base64Encode(blob.getBytes()) };
}

/** 建文件夹。同一层已经有同名的就直接用那个（整个文件夹上传时会用到） */
function filesFolder_(req, me) {
  const p = uploadProject_(req.projectId, me);
  const parentId = parentOf_(p, req.parentId);
  const name = required_(fileName_(req.name, 100), '文件夹名称');
  const same = projectFiles_(p.id).filter(function (f) { return f.kind === 'folder' && f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase(); })[0];
  if (same) return pubFile_(same, p, me);
  const row = Db.insert('ProjectFiles', {
    id: uid_(), projectId: p.id, parentId: parentId, kind: 'folder', name: name, driveFileId: '', mimeType: '', size: 0, url: '',
    uploadedBy: me.id, createdAt: now_(), updatedAt: now_(), deleted: '',
  });
  return pubFile_(row, p, me);
}

function filesLink_(req, me) {
  const p = uploadProject_(req.projectId, me);
  const parentId = parentOf_(p, req.parentId);
  const url = required_(text_(req.url, 1000), '链接');
  if (!/^https?:\/\//i.test(url)) throw err_('链接要以 http:// 或 https:// 开头');
  const row = Db.insert('ProjectFiles', {
    id: uid_(), projectId: p.id, parentId: parentId, kind: 'link', name: required_(text_(req.name, 150), '标题'), driveFileId: '', mimeType: '', size: 0, url: url,
    uploadedBy: me.id, createdAt: now_(), updatedAt: now_(), deleted: '',
  });
  return pubFile_(row, p, me);
}

/** 这个文件夹下面的全部东西（不含自己） */
function under_(rows, id) {
  const out = [];
  const walk = function (pid, depth) {
    if (depth > 30) return;
    rows.forEach(function (f) { if (f.parentId === pid) { out.push(f); if (f.kind === 'folder') walk(f.id, depth + 1); } });
  };
  walk(id, 0);
  return out;
}

function editableFile_(id, me) {
  const f = liveFile_(id);
  const p = seeProject_(f.projectId, me);
  if (!pubFile_(f, p, me).canEdit) throw err_('只能改自己上传的文件', 403);
  return { f: f, p: p };
}

/** 改名 / 移到别的文件夹 */
function filesUpdate_(req, me) {
  const x = editableFile_(req.id, me);
  const patch = { updatedAt: now_() };
  if (req.name !== undefined) patch.name = required_(fileName_(req.name), '名称');
  if (req.parentId !== undefined) {
    const to = parentOf_(x.p, req.parentId);
    if (x.f.kind === 'folder' && (to === x.f.id || under_(projectFiles_(x.p.id), x.f.id).some(function (f) { return f.id === to; }))) throw err_('不能把文件夹移进它自己里面');
    patch.parentId = to;
  }
  return pubFile_(Db.update('ProjectFiles', x.f, patch), x.p, me);
}

/** 删除。文件夹会连里面的一起删（里面有别人的东西，要有编辑权限） */
function filesDelete_(req, me) {
  const x = editableFile_(req.id, me);
  const list = [x.f].concat(x.f.kind === 'folder' ? under_(projectFiles_(x.p.id), x.f.id) : []);
  if (!canEditProject_(x.p, me) && list.some(function (f) { return f.uploadedBy !== me.id; })) throw err_('文件夹里有别人上传的东西，请负责人来删', 403);
  list.forEach(function (f) { Db.update('ProjectFiles', f, { deleted: true, updatedAt: now_() }); });
  audit_(me, 'files.delete', x.p.title + ' / ' + x.f.name + (list.length > 1 ? '（' + list.length + '）' : ''));
  return { count: list.length };
}

/** 一批上传完才发一次通知（不会一个文件响一次） */
function filesAnnounce_(req, me) {
  const p = uploadProject_(req.projectId, me);
  const n = Math.max(1, Math.min(999, Number(req.count) || 1));
  const who = me.name || me.email;
  notify_(jsonList_(p.members).concat([p.ownerId]), me, 'project',
    bi_('📎 ' + who + ' 在项目「' + p.title + '」上传了 ' + n + ' 个文件', '📎 ' + who + ' added ' + n + (n === 1 ? ' file' : ' files') + ' to "' + p.title + '"'),
    '/projects/p/' + p.id + '?tab=files');
  return true;
}
