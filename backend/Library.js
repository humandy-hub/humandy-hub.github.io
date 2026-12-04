/**
 * 资料库：分类（例如 Handbooks、Meeting Minutes）+ 文件 / 链接。
 * 文件存在公司 Drive 的「Files」文件夹，不开公开链接，只能经平台下载。
 */
function pubFolder_(f, count) {
  return { id: f.id, name: f.name, description: f.description, sort: Number(f.sort || 0), memberUpload: f.memberUpload === '1', count: count || 0 };
}

function pubItem_(i) {
  return {
    id: i.id, folderId: i.folderId, title: i.title, description: i.description, fileName: i.fileName,
    mimeType: i.mimeType, size: Number(i.size || 0), url: i.url, isFile: !!i.driveFileId,
    uploadedBy: i.uploadedBy, createdAt: i.createdAt,
  };
}

function libraryFolders_(req, me) {
  const items = Db.live('LibraryItems');
  return Db.live('LibraryFolders')
    .sort(function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0) || (a.name < b.name ? -1 : 1); })
    .map(function (f) { return pubFolder_(f, items.filter(function (i) { return i.folderId === f.id; }).length); });
}

function libraryItems_(req, me) {
  return Db.live('LibraryItems')
    .filter(function (i) { return i.folderId === String(req.folderId); })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; })
    .map(pubItem_);
}

function librarySaveFolder_(req, me) {
  const name = required_(text_(req.name, 60), '分类名称');
  const data = { name: name, description: text_(req.description, 300), sort: Number(req.sort || 0), memberUpload: !!req.memberUpload };
  if (req.id) {
    const f = Db.byId('LibraryFolders', req.id);
    if (!f || f.deleted === '1') throw err_('找不到这个分类', 404);
    return pubFolder_(Db.update('LibraryFolders', f, data));
  }
  const f = Db.insert('LibraryFolders', Object.assign(data, { id: uid_(), createdBy: me.id, createdAt: now_(), deleted: '' }));
  audit_(me, 'library.saveFolder', name);
  return pubFolder_(f);
}

function libraryDeleteFolder_(req, me) {
  const f = Db.byId('LibraryFolders', req.id);
  if (!f) throw err_('找不到这个分类', 404);
  if (Db.live('LibraryItems').some(function (i) { return i.folderId === f.id; })) throw err_('分类里还有资料，请先删除或移走里面的资料');
  Db.update('LibraryFolders', f, { deleted: true });
  audit_(me, 'library.deleteFolder', f.name);
  return true;
}

function folderForWrite_(folderId, me) {
  const f = Db.byId('LibraryFolders', folderId);
  if (!f || f.deleted === '1') throw err_('找不到这个分类', 404);
  if (!canManage_(me) && f.memberUpload !== '1') throw err_('这个分类只有管理员和 Core 可以上传', 403);
  return f;
}

function announceItem_(f, item, me) {
  const ids = activeUsers_().map(function (u) { return u.id; });
  notify_(ids, me, 'library', bi_('📁 ' + (me.name || me.email) + ' 在「' + f.name + '」新增了：' + item.title, '📁 ' + (me.name || me.email) + ' added to "' + f.name + '": ' + item.title), '/library/' + f.id);
}

function libraryUpload_(req, me) {
  const f = folderForWrite_(req.folderId, me);
  const fileName = required_(text_(req.fileName, 200), '文件');
  if (!req.data) throw err_('没有收到文件内容');
  const bytes = Utilities.base64Decode(String(req.data));
  if (bytes.length > APP.MAX_UPLOAD_MB * 1024 * 1024) throw err_('文件超过 ' + APP.MAX_UPLOAD_MB + ' MB，请放到 Drive 后用「贴链接」');
  const folderId = prop_('FILES_FOLDER_ID');
  const blob = Utilities.newBlob(bytes, text_(req.mimeType, 120) || 'application/octet-stream', fileName);
  const file = DriveApp.getFolderById(folderId).createFile(blob);
  const item = Db.insert('LibraryItems', {
    id: uid_(), folderId: f.id, title: text_(req.title, 150) || fileName, description: text_(req.description, 1000),
    driveFileId: file.getId(), fileName: fileName, mimeType: blob.getContentType(), size: bytes.length, url: '',
    uploadedBy: me.id, createdAt: now_(), deleted: '',
  });
  announceItem_(f, item, me);
  audit_(me, 'library.upload', f.name + ' / ' + fileName);
  return pubItem_(item);
}

function libraryAddLink_(req, me) {
  const f = folderForWrite_(req.folderId, me);
  const url = required_(text_(req.url, 1000), '链接');
  if (!/^https?:\/\//i.test(url)) throw err_('链接要以 http:// 或 https:// 开头');
  const item = Db.insert('LibraryItems', {
    id: uid_(), folderId: f.id, title: required_(text_(req.title, 150), '标题'), description: text_(req.description, 1000),
    driveFileId: '', fileName: '', mimeType: '', size: 0, url: url, uploadedBy: me.id, createdAt: now_(), deleted: '',
  });
  announceItem_(f, item, me);
  return pubItem_(item);
}

function libraryDownload_(req, me) {
  const i = Db.byId('LibraryItems', req.id);
  if (!i || i.deleted === '1' || !i.driveFileId) throw err_('找不到这个文件', 404);
  const blob = DriveApp.getFileById(i.driveFileId).getBlob();
  return { fileName: i.fileName, mimeType: i.mimeType, data: Utilities.base64Encode(blob.getBytes()) };
}

function libraryDelete_(req, me) {
  const i = Db.byId('LibraryItems', req.id);
  if (!i || i.deleted === '1') throw err_('找不到这个资料', 404);
  if (i.uploadedBy !== me.id && !canManage_(me)) throw err_('只能删除自己上传的资料', 403);
  Db.update('LibraryItems', i, { deleted: true });
  audit_(me, 'library.delete', i.title);
  return true;
}
