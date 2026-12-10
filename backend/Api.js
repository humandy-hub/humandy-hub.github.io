/**
 * 网页应用入口。前端用 POST（Content-Type: text/plain）送 JSON：{ action, token, ...参数 }
 * 回传：{ ok: true, data } 或 { ok: false, error, code }
 */
function doGet() {
  return json_({ ok: true, data: { app: SETTINGS.APP_NAME, status: 'running' } });
}

function doPost(e) {
  let req = {};
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return json_({ ok: true, data: route_(req) });
  } catch (err) {
    const code = err.code || 500;
    if (code >= 500) logError_(req.action, err);
    return json_({ ok: false, code: code, error: code >= 500 ? '系统出错了，请稍后再试（已记录）' : err.message });
  }
}

/**
 * 所有操作的清单。
 * public：不用登录；roles：只有这些角色可以；write：会改资料（要排队写入，避免两人同时写乱掉）
 */
function routes_() {
  const MANAGE = ['admin', 'core'];
  return {
    'auth.login': { public: true, write: true, fn: login_ },
    'auth.logout': { public: true, write: true, fn: logout_ },
    'auth.logoutAll': { write: true, fn: logoutAll_ },

    'bootstrap': { fn: bootstrap_ },
    'users.add': { roles: ['admin'], write: true, fn: usersAdd_ },
    'users.update': { roles: ['admin'], write: true, fn: usersUpdate_ },
    'profile.update': { write: true, fn: profileUpdate_ },

    'posts.list': { fn: postsList_ },
    'posts.get': { fn: postsGet_ },
    'posts.create': { write: true, fn: postsCreate_ },
    'posts.update': { write: true, fn: postsUpdate_ },
    'posts.delete': { write: true, fn: postsDelete_ },
    'posts.pin': { roles: MANAGE, write: true, fn: postsPin_ },
    'posts.confirm': { write: true, fn: postsConfirm_ },
    'comments.create': { write: true, fn: commentsCreate_ },
    'comments.delete': { write: true, fn: commentsDelete_ },

    'library.folders': { fn: libraryFolders_ },
    'library.items': { fn: libraryItems_ },
    'library.saveFolder': { write: true, fn: librarySaveFolder_ },
    'library.deleteFolder': { roles: MANAGE, write: true, fn: libraryDeleteFolder_ },
    'library.upload': { fn: libraryUpload_ }, // 自己处理排队
    'library.addLink': { write: true, fn: libraryAddLink_ },
    'library.download': { fn: libraryDownload_ },
    'library.delete': { write: true, fn: libraryDelete_ },

    'calendar.data': { fn: calendarData_ },
    'events.upcoming': { fn: eventsUpcoming_ },
    'events.save': { roles: MANAGE, write: true, fn: eventsSave_ },
    'events.delete': { roles: MANAGE, write: true, fn: eventsDelete_ },
    'availability.save': { write: true, fn: availabilitySave_ },
    'availability.delete': { write: true, fn: availabilityDelete_ },

    'projects.overview': { fn: projectsOverview_ },
    'projects.get': { fn: projectsGet_ },
    'projects.save': { write: true, fn: projectsSave_ },
    'projects.delete': { write: true, fn: projectsDelete_ },
    'files.list': { fn: filesList_ },
    'files.upload': { fn: filesUpload_ },     // 自己处理排队（存进 Drive 的那几秒不挡住别人）
    'files.download': { fn: filesDownload_ },
    'files.folder': { write: true, fn: filesFolder_ },
    'files.link': { write: true, fn: filesLink_ },
    'files.update': { write: true, fn: filesUpdate_ },
    'files.delete': { write: true, fn: filesDelete_ },
    'files.announce': { write: true, fn: filesAnnounce_ },
    'drive.sync': { fn: driveSync_ },         // 背景整理 Drive 文件夹和「记录」表格
    'tasks.save': { write: true, fn: tasksSave_ },
    'tasks.delete': { write: true, fn: tasksDelete_ },
    'sections.save': { write: true, fn: sectionsSave_ },
    'access.matrix': { roles: ['admin'], fn: accessMatrix_ },
    'access.set': { roles: ['admin'], write: true, fn: accessSet_ },
    'access.setDefault': { roles: ['admin'], write: true, fn: accessSetDefault_ },
    'sections.delete': { roles: ['admin'], write: true, fn: sectionsDelete_ },

    'sales.list': { fn: salesList_ },
    'sales.save': { roles: ['admin'], write: true, fn: salesSave_ },
    'sales.delete': { roles: ['admin'], write: true, fn: salesDelete_ },

    'search': { fn: search_ },
    'inbox.data': { fn: inboxData_ },
    'bookmarks.toggle': { write: true, fn: bookmarksToggle_ },

    'notifications.list': { fn: notificationsList_ },
    'notifications.read': { write: true, fn: notificationsRead_ },
  };
}

function route_(req) {
  const r = routes_()[req.action];
  if (!r) throw err_('未知的操作：' + req.action, 400);
  const run = function () {
    const me = r.public ? null : auth_(req.token);
    if (r.roles && r.roles.indexOf(me.role) < 0) throw err_('你没有权限做这件事', 403);
    return r.fn(req, me);
  };
  // 会改资料的：排到队才开始读资料，免得拿到的是别人改之前的旧资料
  return r.write ? withLock_(run) : run();
}

/** 排队写入：同一时间只有一个人在写 */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw err_('系统忙碌中，请几秒后再试', 503);
  try {
    Db.begin(); // 排到队才读资料，读到的一定是最新的
    return fn();
  } finally {
    try { SpreadsheetApp.flush(); Db.publish(); } finally { lock.releaseLock(); } // 真的写进资料表了，才轮到下一个人
  }
}
