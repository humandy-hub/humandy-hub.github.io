/**
 * Drive 文件夹整理 + 「记录」表格。
 *
 *   Files/
 *     ├─ 项目 Projects / 分类 / 项目名 / 子文件夹 …
 *     ├─ 资料库 Library / 分类
 *     └─ 已删除 Deleted（平台上删掉的会移到这里，不会真的不见）
 *   记录 Records（Google Sheet）：项目清单、文件清单，每行都有 Drive 链接
 *
 * 上传时只管把文件存好；建文件夹、改名、搬位置都由 driveSync_ 在背景做（网页做完动作会叫一次，另外每小时自动一次）。
 * 每一列的 place 记着「上次放在哪个文件夹|叫什么名字」，跟现在一样就不用动。
 */
const REPORT_HEAD = {
  '项目 Projects': ['项目 Project', '分类 Section', '客户 Client', '阶段 Stage', '负责人 Owner', '截止日 Due', '文件数 Files', 'Drive 文件夹 Folder'],
  '文件 Files': ['日期 Date', '在哪里 Area', '分类 Section', '项目 Project', '文件夹 Folder', '文件名 File', '上传的人 Uploaded by', '打开文件 Open file', '打开文件夹 Open folder'],
};

/** 存一个文件进 Drive：放进第一个能用的文件夹，都没有就先放 Files，之后背景会搬好 */
function driveStore_(blob, folderIds) {
  for (let i = 0; i < folderIds.length; i++) {
    if (!folderIds[i]) continue;
    let d = null;
    try {
      d = DriveApp.getFolderById(folderIds[i]);
      if (d.isTrashed()) d = null;
    } catch (e) { d = null; }
    if (d) return { id: d.createFile(blob).getId(), place: folderIds[i] + '|' + blob.getName() };
  }
  return { id: DriveApp.getFolderById(prop_('FILES_FOLDER_ID')).createFile(blob).getId(), place: '' };
}

function driveBase_(key, name) {
  let id = prop_(key);
  if (!id) {
    id = DriveApp.getFolderById(prop_('FILES_FOLDER_ID')).createFolder(name).getId();
    PropertiesService.getScriptProperties().setProperty(key, id);
  }
  return id;
}

/** 每小时一次（补上网页没叫到的） */
function driveSyncHourly() {
  try { driveSync_(); } catch (e) { logError_('driveSync', e); }
}

function ensureSyncTrigger_() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'driveSyncHourly'; });
  if (!has) ScriptApp.newTrigger('driveSyncHourly').timeBased().everyHours(1).create();
}

function driveSync_() {
  const lock = LockService.getUserLock(); // 不跟一般的写入抢同一把锁
  if (!lock.tryLock(300)) return { busy: true };
  const started = Date.now();
  const jobs = {}; // { 分页: { id: 要改的栏位 } }
  let count = 0;
  try {
    Db.begin();
    const base = { projects: driveBase_('DRIVE_PROJECTS_ID', '项目 Projects'), library: driveBase_('DRIVE_LIBRARY_ID', '资料库 Library'), deleted: driveBase_('DRIVE_DELETED_ID', '已删除 Deleted') };
    const T = {};
    ['ProjectSections', 'Projects', 'ProjectFiles', 'LibraryFolders', 'LibraryItems', 'Users'].forEach(function (n) { T[n] = Db.all(n); });

    const save = function (name, row, patch) {
      Object.assign(row, patch);
      const j = jobs[name] = jobs[name] || {};
      j[row.id] = Object.assign(j[row.id] || {}, patch);
      count++;
    };
    const folders = {};
    const folder = function (id) {
      if (!folders[id]) {
        folders[id] = DriveApp.getFolderById(id);
        if (folders[id].isTrashed()) folders[id].setTrashed(false); // 不小心丢进垃圾桶的拿回来，不然里面的文件 30 天后会不见
      }
      return folders[id];
    };
    const put = function (name, row, col, isFolder, parentId, title) {
      const want = parentId + '|' + title;
      if (row[col] && (row.place === want || row.place === '!' + want)) return row[col];
      if (Date.now() - started > 200000) return row[col]; // 太久了，剩下的下一轮再做
      try {
        if (!row[col]) {
          if (!isFolder) return '';
          const patch = { place: want };
          patch[col] = folder(parentId).createFolder(title).getId();
          save(name, row, patch);
        } else {
          const it = isFolder ? DriveApp.getFolderById(row[col]) : DriveApp.getFileById(row[col]);
          if (it.getName() !== title) it.setName(title);
          it.moveTo(folder(parentId));
          save(name, row, { place: want });
        }
      } catch (e) {
        logError_('driveSync', e);
        if (row[col]) save(name, row, { place: '!' + want }); // 在 Drive 里已经没有了：记下来，不要每次都试
      }
      return row[col];
    };
    const drop = function (name, row, col, isFolder, alreadyInside) {
      if (!row[col] || row.place === 'deleted' || Date.now() - started > 200000) return;
      try {
        if (!alreadyInside) (isFolder ? DriveApp.getFolderById(row[col]) : DriveApp.getFileById(row[col])).moveTo(folder(base.deleted));
      } catch (e) { logError_('driveSync', e); }
      save(name, row, { place: 'deleted' });
    };

    // 项目
    const gone = function (r) { return r.deleted === '1'; };
    const secFolder = {};
    T.ProjectSections.forEach(function (s) { if (!gone(s)) secFolder[s.id] = put('ProjectSections', s, 'driveFolderId', true, base.projects, s.name); });
    const byProject = {};
    T.ProjectFiles.forEach(function (f) { (byProject[f.projectId] = byProject[f.projectId] || []).push(f); });
    T.Projects.forEach(function (p) {
      if (gone(p) || !(p.sectionId in secFolder)) return drop('Projects', p, 'driveFolderId', true);
      const home = secFolder[p.sectionId] && put('Projects', p, 'driveFolderId', true, secFolder[p.sectionId], p.title);
      if (!home) return;
      const rows = byProject[p.id] || [];
      const row = {};
      rows.forEach(function (f) { row[f.id] = f; });
      const walk = function (pid, parentDrive, depth) {
        if (depth > 30) return;
        rows.forEach(function (f) {
          if (gone(f) || f.parentId !== pid || f.kind === 'link') return;
          const id = put('ProjectFiles', f, 'driveFileId', f.kind === 'folder', parentDrive, f.name);
          if (f.kind === 'folder' && id) walk(f.id, id, depth + 1);
        });
      };
      walk('', home, 0);
      rows.forEach(function (f) {
        if (!gone(f)) return;
        const up = row[f.parentId];
        drop('ProjectFiles', f, 'driveFileId', f.kind === 'folder', !!(up && gone(up) && up.driveFileId));
      });
    });
    T.ProjectSections.forEach(function (s) { if (gone(s)) drop('ProjectSections', s, 'driveFolderId', true); });

    // 资料库
    const libFolder = {};
    T.LibraryFolders.forEach(function (f) { if (!gone(f)) libFolder[f.id] = put('LibraryFolders', f, 'driveFolderId', true, base.library, f.name); });
    T.LibraryItems.forEach(function (i) {
      if (gone(i) || !(i.folderId in libFolder)) return drop('LibraryItems', i, 'driveFileId', false);
      if (i.driveFileId && libFolder[i.folderId]) put('LibraryItems', i, 'driveFileId', false, libFolder[i.folderId], i.fileName || i.title);
    });
    T.LibraryFolders.forEach(function (f) { if (gone(f)) drop('LibraryFolders', f, 'driveFolderId', true); });

    driveSave_(jobs);
    Object.keys(jobs).forEach(function (k) { delete jobs[k]; });
    return { changed: count, report: refreshReport_(T) };
  } finally {
    try { driveSave_(jobs); } finally { lock.releaseLock(); } // 中途出错也要把已经建好的文件夹记下来，免得下次重复建
  }
}

function driveSave_(jobs) {
  if (!Object.keys(jobs).length) return;
  withLock_(function () {
    Object.keys(jobs).forEach(function (n) { Db.updateMany(n, jobs[n]); });
  });
}

/* ---------------- 「记录」表格 ---------------- */
function driveFolderUrl_(id) { return id ? 'https://drive.google.com/drive/folders/' + id : ''; }
function driveFileUrl_(id) { return id ? 'https://drive.google.com/file/d/' + id + '/view' : ''; }

/** 表格里的一格：文字一律当文字（别人取名「=…」也不会变成公式）；链接变成可以点的 */
function cell_(v) { return v === '' || v === undefined || v === null ? '' : "'" + v; }
function linkCell_(url, label) {
  return /^https?:\/\//i.test(url) ? '=HYPERLINK("' + String(url).replace(/"/g, '%22') + '","' + label + '")' : '';
}

function refreshReport_(T) {
  const by = function (n) { const m = {}; T[n].forEach(function (r) { m[r.id] = r; }); return m; };
  const live = function (n) { return T[n].filter(function (r) { return r.deleted !== '1'; }); };
  const users = by('Users'), sections = by('ProjectSections'), projects = by('Projects'), pfiles = by('ProjectFiles'), folders = by('LibraryFolders');
  const who = function (id) { return users[id] ? users[id].name || users[id].email : ''; };
  const okProject = {};
  const n = {};
  live('ProjectFiles').forEach(function (f) { if (f.kind !== 'folder') n[f.projectId] = (n[f.projectId] || 0) + 1; });

  const pRows = live('Projects').filter(function (p) { return sections[p.sectionId] && sections[p.sectionId].deleted !== '1'; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; })
    .map(function (p) {
      okProject[p.id] = true;
      const st = stagesOf_(sections[p.sectionId]).filter(function (s) { return s.id === p.stage; })[0];
      return [cell_(p.title), cell_(sections[p.sectionId].name), cell_(p.client), cell_(st ? st.name : p.stage), cell_(who(p.ownerId)), cell_(p.dueDate), cell_(String(n[p.id] || 0)), linkCell_(driveFolderUrl_(p.driveFolderId), '打开 Open')];
    });

  const files = [];
  live('ProjectFiles').forEach(function (f) {
    if (f.kind === 'folder' || !okProject[f.projectId]) return;
    const p = projects[f.projectId];
    const trail = [];
    for (let up = pfiles[f.parentId], i = 0; up && i < 30; up = pfiles[up.parentId], i++) trail.unshift(up.name);
    const inside = f.parentId && pfiles[f.parentId] ? pfiles[f.parentId].driveFileId : p.driveFolderId;
    files.push({ at: f.createdAt, row: [cell_(ymd_(f.createdAt)), cell_('项目 Project'), cell_(sections[p.sectionId].name), cell_(p.title), cell_(trail.join(' / ')), cell_(f.name), cell_(who(f.uploadedBy)),
      linkCell_(f.kind === 'link' ? f.url : driveFileUrl_(f.driveFileId), '打开 Open'), linkCell_(driveFolderUrl_(inside), '文件夹 Folder')] });
  });
  live('LibraryItems').forEach(function (i) {
    const f = folders[i.folderId];
    if (!f || f.deleted === '1') return;
    files.push({ at: i.createdAt, row: [cell_(ymd_(i.createdAt)), cell_('资料库 Library'), cell_(f.name), '', '', cell_(i.title), cell_(who(i.uploadedBy)),
      linkCell_(i.driveFileId ? driveFileUrl_(i.driveFileId) : i.url, '打开 Open'), linkCell_(driveFolderUrl_(f.driveFolderId), '文件夹 Folder')] });
  });
  files.sort(function (a, b) { return a.at < b.at ? 1 : -1; });

  const out = { '项目 Projects': pRows, '文件 Files': files.map(function (x) { return x.row; }) };
  const props = PropertiesService.getScriptProperties();
  const mark = hash_(JSON.stringify([REPORT_HEAD, out]));
  if (props.getProperty('REPORT_ID') && props.getProperty('REPORT_HASH') === mark) return false;

  let ss = null;
  if (props.getProperty('REPORT_ID')) try { ss = SpreadsheetApp.openById(props.getProperty('REPORT_ID')); } catch (e) { ss = null; }
  if (!ss) {
    ss = SpreadsheetApp.create(SETTINGS.APP_NAME + ' 记录 Records');
    props.setProperty('REPORT_ID', ss.getId());
    ss.setSpreadsheetTimeZone(APP.TZ);
    DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')));
  }
  Object.keys(REPORT_HEAD).forEach(function (name, k) {
    let sh = ss.getSheetByName(name);
    if (!sh) {
      const first = ss.getSheets()[0];
      sh = k === 0 && first && !REPORT_HEAD[first.getName()] ? first.setName(name) : ss.insertSheet(name);
    }
    const rows = [REPORT_HEAD[name]].concat(out[name]);
    sh.clearContents();
    if (sh.getMaxRows() < rows.length) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows());
    sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
    sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold').setBackground('#f3ead9');
    sh.setFrozenRows(1);
    sh.setColumnWidths(1, rows[0].length, 150);
  });
  SpreadsheetApp.flush();
  props.setProperty('REPORT_HASH', mark);
  return true;
}
