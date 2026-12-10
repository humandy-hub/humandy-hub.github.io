/**
 * 第一次设定：在 Apps Script 编辑器选「setup」→ 执行。可以重复执行，已建好的东西会跳过。
 * 会建立：
 *   Drive 文件夹「<APP_NAME> Platform」（平台所有东西都在这一个文件夹）
 *     ├─ 这份后台程序（Apps Script）
 *     ├─ 数据库（Google Sheet，勿分享给同事）
 *     ├─ Files（上传的照片和文件：项目 / 资料库 / 已删除，见 DriveStore.js）
 *     ├─ 记录 Records（Google Sheet：项目清单、文件清单，每行有 Drive 链接）
 *     └─ Backups（每日备份）
 *   每天凌晨 3 点的自动工作（备份、清理过期登录）
 *   把 SETTINGS.ADMIN_EMAILS 加成管理员
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let root;
  if (props.getProperty('ROOT_FOLDER_ID')) {
    root = DriveApp.getFolderById(props.getProperty('ROOT_FOLDER_ID'));
  } else {
    root = DriveApp.createFolder(SETTINGS.APP_NAME + ' Platform');
    props.setProperty('ROOT_FOLDER_ID', root.getId());
  }
  // 把后台程序本身也收进这个文件夹（独立脚本的 ID 就是它在 Drive 的文件 ID）
  try {
    const self = DriveApp.getFileById(ScriptApp.getScriptId());
    if (!self.getParents().hasNext() || self.getParents().next().getId() !== root.getId()) self.moveTo(root);
  } catch (e) { Logger.log('后台程序没能移进文件夹，可以自己在 Drive 拖进去：' + e.message); }
  if (!props.getProperty('FILES_FOLDER_ID')) props.setProperty('FILES_FOLDER_ID', root.createFolder('Files').getId());
  if (!props.getProperty('BACKUP_FOLDER_ID')) props.setProperty('BACKUP_FOLDER_ID', root.createFolder('Backups').getId());

  let ss;
  if (props.getProperty('SHEET_ID')) {
    ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID'));
  } else {
    ss = SpreadsheetApp.create(SETTINGS.APP_NAME + ' 数据库（勿分享）');
    DriveApp.getFileById(ss.getId()).moveTo(root);
    props.setProperty('SHEET_ID', ss.getId());
  }
  ss.setSpreadsheetTimeZone(APP.TZ);

  Object.keys(SCHEMA).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const cols = SCHEMA[name];
    if (sh.getMaxColumns() < cols.length) sh.insertColumnsAfter(sh.getMaxColumns(), cols.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#eef0ff');
    sh.setFrozenRows(1);
  });
  ['Sheet1', '工作表1', '工作表 1'].forEach(function (n) {
    const s = ss.getSheetByName(n);
    if (s && ss.getSheets().length > 1) ss.deleteSheet(s);
  });

  // 管理员
  const existing = Db.all('Users').map(function (u) { return u.email.toLowerCase(); });
  adminEmails_().forEach(function (email) {
    if (existing.indexOf(email) >= 0) return;
    Db.insert('Users', { id: uid_(), email: email, name: '', role: 'admin', status: 'active', title: '', expertise: '', avatar: '', createdAt: now_(), updatedAt: now_() });
  });

  // 预设资料库分类
  if (!Db.all('LibraryFolders').length) {
    [['Handbooks', '团队手册、SOP、规定', 1, false], ['Meeting Minutes', '每周会议记录', 2, true], ['教材与模板', '课程教材、简报模板', 3, true]]
      .forEach(function (f) {
        Db.insert('LibraryFolders', { id: uid_(), name: f[0], description: f[1], sort: f[2], memberUpload: f[3], createdBy: '', createdAt: now_(), deleted: '' });
      });
  }

  // 欢迎帖
  if (!Db.all('Posts').length) {
    const t = now_();
    Db.insert('Posts', {
      id: uid_(), authorId: '', tag: 'announcement', title: '欢迎来到 Humandy Hub：东西该放哪里？', pinned: true,
      body: '四句话记住就好：\n\n' +
        '💬 需要别人回复的 → 讨论区（Q&A / Sharing / Announcement）\n' +
        '📁 以后要找、要下载的 → 资料库（Handbooks、Meeting Minutes…）\n' +
        '✅ 要有人负责、有阶段、有结论的 → 项目\n' +
        '📅 有日期的 → 日历\n\n' +
        '在帖子或留言里打 @名字 可以提到同事，对方会收到通知。\n' +
        '有空没空请到「日历 → 填我的忙闲」登记，大家都看得到。',
      createdAt: t, updatedAt: t, lastActivityAt: t, commentCount: 0, deleted: '',
    });
  }

  // 每日自动工作
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyJobs'; });
  if (!has) ScriptApp.newTrigger('dailyJobs').timeBased().everyDays(1).atHour(3).create();
  ensureDigestTrigger_();
  ensureSyncTrigger_();
  SpreadsheetApp.flush();
  Db.publish();

  const missing = [];
  if (!adminEmails_().length) missing.push('ADMIN_EMAILS（管理员 email，填在「项目设定 → 指令码属性」）');
  if (!SETTINGS.GOOGLE_CLIENT_ID) missing.push('GOOGLE_CLIENT_ID（Google 登录用户端 ID）');
  if (!SETTINGS.SITE_URL) missing.push('SITE_URL（平台网址）');
  Logger.log('✅ 设定完成。数据库：' + ss.getUrl());
  Logger.log('📁 Drive 文件夹：' + root.getUrl());
  Logger.log('📨 今天还能寄信：' + MailApp.getRemainingDailyQuota() + ' 封');
  if (missing.length) Logger.log('⚠️ Config.js 还没填：' + missing.join('、'));
}

/** 每天凌晨 3 点自动执行 */
function dailyJobs() {
  try { backup_(); } catch (e) { logError_('backup', e); }
  try { withLock_(cleanupSessions_); } catch (e) { logError_('cleanupSessions', e); }
  try { withLock_(cleanupNotifications_); } catch (e) { logError_('cleanupNotifications', e); }
  try { dailyReminders_(); } catch (e) { logError_('dailyReminders', e); }
  try { ensureSyncTrigger_(); driveSync_(); } catch (e) { logError_('driveSync', e); }
  try { ensureDigestTrigger_(); } catch (e) { logError_('ensureDigestTrigger', e); }
}

function backup_() {
  const folder = DriveApp.getFolderById(prop_('BACKUP_FOLDER_ID'));
  const stamp = Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd');
  DriveApp.getFileById(prop_('SHEET_ID')).makeCopy('备份 ' + stamp, folder);
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) files.push(it.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(APP.BACKUP_KEEP).forEach(function (f) { f.setTrashed(true); });
}

/** 想手动测试备份时可以执行这个 */
function runBackupNow() {
  backup_();
  Logger.log('✅ 已备份');
}
