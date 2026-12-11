/**
 * Drive 文件夹整理 + 「记录」表格。
 *
 *   Files/
 *     ├─ 项目 Projects / 分类 / 项目名 / 子文件夹 …
 *     ├─ 资料库 Library / 分类
 *     └─ 已删除 Deleted（平台上删掉的会移到这里，不会真的不见）
 *   记录 Records（Google Sheet）：给人看的白话清单（项目、任务、文件、讨论…），标题都可以点
 *
 * 上传时只管把文件存好；建文件夹、改名、搬位置都由 driveSync_ 在背景做（网页做完动作会叫一次，另外每小时自动一次）。
 * 每一列的 place 记着「上次放在哪个文件夹|叫什么名字」，跟现在一样就不用动。
 */
const REPORT_HEAD = {
  '首页 Home': ['点这里打开 Click to open', '里面有什么 What is inside', '几笔 Count'],
  '项目 Projects': ['项目（点开看） Project', '分类 Section', '客户 Client', '阶段 Stage', '负责人 Owner', '成员 Members', '截止日 Due', '任务完成 Tasks done', '文件 Files', '文件夹 Folder'],
  '任务 Tasks': ['任务（点开看） Task', '项目 Project', '谁做 Assigned to', '状态 Status', '截止日 Due', '做完日期 Done on'],
  '文件 Files': ['文件（点开看） File', '类型 Type', '哪个项目 / 分类 Where', '文件夹 Folder', '谁上传 Uploaded by', '日期 Date'],
  '讨论 Posts': ['标题（点开看） Title', '类型 Type', '内容 Content', '谁发的 By', '日期 Date', '留言 Comments'],
  '日历 Calendar': ['活动（点开看） Event', '类型 Type', '开始 Start', '结束 End', '地点 Place', '谁参加 Who'],
  '请假忙闲 Availability': ['谁 Who', '状态 Status', '时段 Part', '从 From', '到 To', '备注 Note'],
  '业绩 Sales': ['项目（点开看） Project', '客户 Client', '日期 Date', '总额 Total (RM)', '每个人分多少 Shares', '备注 Notes'],
  '成员 Members': ['名字 Name', '职位 Title', '专长 Expertise', '权限 Role', '状态 Status', 'Email'],
};
const REPORT_WIDTH = {
  '首页 Home': [230, 420, 110], '项目 Projects': [270, 150, 140, 110, 120, 200, 110, 140, 90, 130], '任务 Tasks': [280, 230, 140, 130, 110, 130],
  '文件 Files': [290, 110, 240, 170, 140, 110], '讨论 Posts': [280, 150, 380, 130, 110, 120], '日历 Calendar': [260, 130, 150, 150, 180, 260],
  '请假忙闲 Availability': [140, 180, 130, 110, 110, 260], '业绩 Sales': [260, 160, 110, 130, 320, 220], '成员 Members': [140, 160, 260, 140, 130, 240],
};
const REPORT_ABOUT = {
  '项目 Projects': '所有项目：谁负责、到哪个阶段、文件在哪里', '任务 Tasks': '每个任务谁做、什么时候要、做完了没', '文件 Files': '上传的照片、文件、链接（点名字就打开）',
  '讨论 Posts': '讨论区的帖子和公告', '日历 Calendar': '会议、课程、活动', '请假忙闲 Availability': '谁请假、外出、忙碌', '业绩 Sales': '每笔业绩和每个人的份', '成员 Members': '团队名单',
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
    ['ProjectSections', 'Projects', 'ProjectFiles', 'LibraryFolders', 'LibraryItems', 'Users', 'Tasks', 'Posts', 'Events', 'Availability', 'SalesRecords'].forEach(function (n) { T[n] = Db.all(n); });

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

/** 表格里的一格：文字一律当文字（别人取名「=…」也不会变成公式） */
function cell_(v) { return v === '' || v === undefined || v === null ? '' : "'" + v; }

/** 可以点的字 */
function linkCell_(url, label) {
  const text = String(label || url || '').replace(/\s+/g, ' ').slice(0, 200);
  if (!/^(https?:\/\/|#gid=)/i.test(url)) return cell_(text);
  return '=HYPERLINK("' + String(url).replace(/"/g, '%22') + '","' + text.replace(/"/g, '""') + '")';
}
function pageCell_(path, label) { return linkCell_(SETTINGS.SITE_URL + '#' + path, label); }

function refreshReport_(T) {
  const by = function (n) { const m = {}; T[n].forEach(function (r) { m[r.id] = r; }); return m; };
  const live = function (n) { return T[n].filter(function (r) { return r.deleted !== '1'; }); };
  const newest = function (key) { return function (a, b) { return a[key] < b[key] ? 1 : a[key] > b[key] ? -1 : 0; }; };
  const users = by('Users'), sections = by('ProjectSections'), projects = by('Projects'), pfiles = by('ProjectFiles'), folders = by('LibraryFolders');
  const who = function (id) { return users[id] ? users[id].name || users[id].email : ''; };
  const names = function (list) { return jsonList_(list).map(who).filter(String).join('、'); };
  const ok = {}, nFiles = {}, nTask = {}, nDone = {};
  live('ProjectFiles').forEach(function (f) { if (f.kind !== 'folder') nFiles[f.projectId] = (nFiles[f.projectId] || 0) + 1; });
  live('Tasks').forEach(function (t) { nTask[t.projectId] = (nTask[t.projectId] || 0) + 1; if (t.status === 'done') nDone[t.projectId] = (nDone[t.projectId] || 0) + 1; });
  const out = {};

  out['项目 Projects'] = live('Projects').filter(function (p) { return sections[p.sectionId] && sections[p.sectionId].deleted !== '1'; })
    .sort(newest('createdAt'))
    .map(function (p) {
      ok[p.id] = true;
      const st = stagesOf_(sections[p.sectionId]).filter(function (s) { return s.id === p.stage; })[0];
      return [pageCell_('/projects/p/' + p.id, p.title), cell_(sections[p.sectionId].name), cell_(p.client), cell_(st ? st.name : p.stage), cell_(who(p.ownerId)), cell_(names(p.members)), cell_(p.dueDate),
        cell_(nTask[p.id] ? (nDone[p.id] || 0) + ' / ' + nTask[p.id] : ''), cell_(nFiles[p.id] || ''), linkCell_(driveFolderUrl_(p.driveFolderId), p.driveFolderId ? '打开 Open' : '')];
    });

  const status = { todo: '待办 To do', doing: '进行中 Doing', done: '完成 Done' };
  out['任务 Tasks'] = live('Tasks').filter(function (t) { return ok[t.projectId]; })
    .sort(function (a, b) { return (a.status === 'done') - (b.status === 'done') || ((a.dueDate || '9') < (b.dueDate || '9') ? -1 : 1); })
    .map(function (t) {
      return [pageCell_('/projects/p/' + t.projectId + '?tab=tasks', t.title), cell_(projects[t.projectId].title), cell_(who(t.assigneeId)), cell_(status[t.status] || status.todo), cell_(t.dueDate), cell_(t.completedAt ? ymd_(t.completedAt) : '')];
    });

  const kind = function (link, mime) { return link ? '链接 Link' : /^image\//.test(mime) ? '照片 Photo' : '文件 File'; };
  const files = [];
  live('ProjectFiles').forEach(function (f) {
    if (f.kind === 'folder' || !ok[f.projectId]) return;
    const p = projects[f.projectId];
    const trail = [];
    for (let up = pfiles[f.parentId], i = 0; up && i < 30; up = pfiles[up.parentId], i++) trail.unshift(up.name);
    const inside = f.parentId && pfiles[f.parentId] ? pfiles[f.parentId].driveFileId : p.driveFolderId;
    files.push({ at: f.createdAt, row: [linkCell_(f.kind === 'link' ? f.url : driveFileUrl_(f.driveFileId), f.name), cell_(kind(f.kind === 'link', f.mimeType)), pageCell_('/projects/p/' + p.id + '?tab=files', p.title),
      linkCell_(driveFolderUrl_(inside), trail.join(' / ') || (inside ? '打开文件夹 Open' : '')), cell_(who(f.uploadedBy)), cell_(ymd_(f.createdAt))] });
  });
  live('LibraryItems').forEach(function (i) {
    const f = folders[i.folderId];
    if (!f || f.deleted === '1') return;
    files.push({ at: i.createdAt, row: [linkCell_(i.driveFileId ? driveFileUrl_(i.driveFileId) : i.url, i.title), cell_(kind(!i.driveFileId, i.mimeType)), pageCell_('/library/' + f.id, '资料库 · ' + f.name),
      linkCell_(driveFolderUrl_(f.driveFolderId), f.driveFolderId ? '打开文件夹 Open' : ''), cell_(who(i.uploadedBy)), cell_(ymd_(i.createdAt))] });
  });
  out['文件 Files'] = files.sort(newest('at')).map(function (x) { return x.row; });

  const tag = { qa: '问答 Q&A', sharing: '分享 Sharing', announcement: '公告 Announcement' };
  out['讨论 Posts'] = live('Posts').sort(newest('createdAt')).map(function (p) {
    return [pageCell_('/post/' + p.id, p.title), cell_(tag[p.tag] || p.tag), cell_(p.body.replace(/\s+/g, ' ').slice(0, 150)), cell_(p.authorId ? who(p.authorId) : '系统 System'), cell_(ymd_(p.createdAt)), cell_(Number(p.commentCount) || '')];
  });

  const when = function (e, v) { return e.allDay === '1' || isDate_(v) ? ymd_(v) : Utilities.formatDate(new Date(toMs_(v)), APP.TZ, 'yyyy-MM-dd HH:mm'); };
  out['日历 Calendar'] = live('Events').sort(newest('start')).map(function (e) {
    return [pageCell_('/calendar?d=' + ymd_(e.start) + '&all=1', e.title), cell_((EVENT_TYPES[e.type] || e.type) + ' ' + (EVENT_TYPES_EN[e.type] || '')), cell_(when(e, e.start)), cell_(when(e, e.end)), cell_(e.location), cell_(names(e.attendees))];
  });

  const away = { off: '请假 On leave', teaching: '外出上课 Teaching', busy: '忙碌 Busy', wfh: '在家工作 Work from home' };
  const part = { full: '全天 All day', am: '上午 Morning', pm: '下午 Afternoon' };
  out['请假忙闲 Availability'] = live('Availability').sort(newest('start')).map(function (a) {
    return [cell_(who(a.userId)), cell_(away[a.status] || a.status), cell_(part[a.part] || a.part), cell_(a.start), cell_(a.end), cell_(a.note)];
  });

  const rm = function (n) { return Number(n || 0).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  out['业绩 Sales'] = live('SalesRecords').sort(newest('date')).map(function (r) {
    return [pageCell_('/sales', r.project), cell_(r.client), cell_(r.date), cell_(rm(r.amount)), cell_(jsonList_(r.shares).map(function (x) { return who(x.userId) + '  RM ' + rm(x.amount); }).join('\n')), cell_(r.notes)];
  });

  const role = { admin: '管理员 Admin', core: 'Core', member: '成员 Member' };
  out['成员 Members'] = T.Users.map(function (u) {
    return [cell_(u.name || u.email), cell_(u.title), cell_(u.expertise), cell_(role[u.role] || u.role), cell_(u.status === 'active' ? '使用中 Active' : '已停用 Off'), cell_(u.email)];
  });

  // 只重写有变的分页
  const props = PropertiesService.getScriptProperties();
  let marks = {};
  try { marks = JSON.parse(props.getProperty('REPORT_HASH')) || {}; } catch (e) { marks = {}; }
  const tabs = Object.keys(REPORT_HEAD);
  out['首页 Home'] = Object.keys(REPORT_ABOUT).map(function (n) { return [n, REPORT_ABOUT[n], out[n].length]; });
  const now = {};
  tabs.forEach(function (n) { now[n] = hash_(JSON.stringify([REPORT_HEAD[n], REPORT_WIDTH[n], out[n]])).slice(0, 16); });
  let ss = null;
  if (props.getProperty('REPORT_ID')) {
    if (tabs.every(function (n) { return marks[n] === now[n]; })) return false;
    try { ss = SpreadsheetApp.openById(props.getProperty('REPORT_ID')); } catch (e) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(SETTINGS.APP_NAME + ' 记录 Records');
    props.setProperty('REPORT_ID', ss.getId());
    ss.setSpreadsheetTimeZone(APP.TZ);
    DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(prop_('ROOT_FOLDER_ID')));
    marks = {};
  }
  const sheets = {};
  tabs.forEach(function (n, k) {
    sheets[n] = ss.getSheetByName(n);
    if (sheets[n]) return;
    const first = ss.getSheets()[0];
    sheets[n] = k === 0 && !REPORT_HEAD[first.getName()] ? first.setName(n) : ss.insertSheet(n, k);
    delete marks[n];
  });
  out['首页 Home'] = out['首页 Home'].map(function (r) { return [linkCell_('#gid=' + sheets[r[0]].getSheetId(), r[0]), cell_(r[1]), cell_(r[2])]; });
  tabs.forEach(function (n) { if (marks[n] !== now[n]) writeTab_(sheets[n], REPORT_HEAD[n], out[n], REPORT_WIDTH[n]); });
  tidyDatabase_(ss.getUrl());
  SpreadsheetApp.flush();
  props.setProperty('REPORT_HASH', JSON.stringify(now));
  return true;
}

function writeTab_(sh, head, list, widths) {
  const rows = [head].concat(list.length ? list : [head.map(function (x, i) { return i ? '' : '还没有资料 Nothing yet'; })]);
  sh.clear();
  if (sh.getMaxRows() < rows.length) sh.insertRowsAfter(sh.getMaxRows(), rows.length - sh.getMaxRows());
  sh.getRange(1, 1, rows.length, head.length).setValues(rows).setFontFamily('Arial').setFontSize(10).setVerticalAlignment('middle').setWrap(true);
  sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground('#f3ead9');
  sh.setFrozenRows(1);
  widths.forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
}

/** 数据库是程序自己用的：把看不懂的分页藏起来，只留一页说明，点一下就到「记录」表格 */
function tidyDatabase_(url) {
  const name = '👉 请看这里 Read me';
  const db = Db.book();
  let sh = db.getSheetByName(name);
  if (!sh) sh = db.insertSheet(name, 0);
  sh.clear();
  sh.getRange(1, 1, 3, 1).setValues([
    [linkCell_(url, '👉 按这里打开看得懂的「记录」表格 · Click to open the readable records')],
    [cell_('这个文件是平台自己用的资料，请不要改、不要删，不然平台会出错。')],
    [cell_('This file is used by the platform itself. Please do not edit or delete anything here.')],
  ]).setFontSize(13).setWrap(true);
  sh.setColumnWidth(1, 720);
  Object.keys(SCHEMA).forEach(function (n) { const x = db.getSheetByName(n); if (x && !x.isSheetHidden()) x.hideSheet(); });
}
