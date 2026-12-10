/**
 * 提醒和每周摘要。原则：安静，不烦人。
 *   - 每日提醒：只在站内铃铛，每人每天最多一条（几件事合成一句），没事就不发。不寄 email。
 *   - 每周摘要：星期一早上 8 点一封 email，没内容就不寄；每个人可以在「编辑我的资料」关掉。
 */

function today_() {
  return Utilities.formatDate(new Date(), APP.TZ, 'yyyy-MM-dd');
}

/** 时间 → 马来西亚当天日期 */
function ymd_(v) {
  return isDate_(v) ? v : Utilities.formatDate(new Date(toMs_(v)), APP.TZ, 'yyyy-MM-dd');
}

/** 某人还没完成、有截止日的任务（项目和分类都还在） */
function openTasksOf_(user) {
  const secs = {};
  Db.live('ProjectSections').forEach(function (s) { secs[s.id] = true; });
  const projects = {};
  Db.live('Projects').forEach(function (p) { if (secs[p.sectionId]) projects[p.id] = p; });
  return Db.live('Tasks')
    .filter(function (t) { return t.assigneeId === user.id && t.status !== 'done' && isDate_(t.dueDate) && projects[t.projectId]; })
    .map(function (t) { return { title: t.title, dueDate: t.dueDate, projectId: t.projectId, project: projects[t.projectId].title }; })
    .sort(function (a, b) { return a.dueDate < b.dueDate ? -1 : 1; });
}

function eventsOf_(user, from, to) {
  return Db.live('Events')
    .filter(function (e) { const d = ymd_(e.start); return d >= from && d <= to && jsonList_(e.attendees).indexOf(user.id) >= 0; })
    .sort(function (a, b) { return toMs_(a.start) - toMs_(b.start); });
}

/* ---------------- 每日提醒（站内铃铛） ---------------- */

/**
 * 只有「有新状况」才发：明天到期、昨天刚逾期、明天有活动。
 * 已经逾期很多天的不会每天重复唠叨，只会在发的时候顺带写出总数，以及出现在每周摘要。
 */
function reminderFor_(user, today) {
  const tomorrow = addDays_(today, 1);
  const tasks = openTasksOf_(user);
  const due = tasks.filter(function (t) { return t.dueDate === tomorrow; });
  const late = tasks.filter(function (t) { return t.dueDate < today; });
  const justLate = late.filter(function (t) { return t.dueDate === addDays_(today, -1); });
  const events = eventsOf_(user, tomorrow, tomorrow);
  if (!due.length && !justLate.length && !events.length) return null;

  const zh = [];
  const en = [];
  if (events.length === 1) {
    zh.push('明天有「' + events[0].title + '」');
    en.push('"' + events[0].title + '" is tomorrow');
  } else if (events.length) {
    zh.push('明天有 ' + events.length + ' 个活动');
    en.push(events.length + ' events tomorrow');
  }
  if (due.length === 1) {
    zh.push('任务「' + due[0].title + '」明天到期');
    en.push('"' + due[0].title + '" is due tomorrow');
  } else if (due.length) {
    zh.push(due.length + ' 个任务明天到期');
    en.push(due.length + ' tasks due tomorrow');
  }
  if (late.length) {
    zh.push(late.length + ' 个任务逾期');
    en.push(late.length + (late.length === 1 ? ' task overdue' : ' tasks overdue'));
  }
  const taskful = due.length || justLate.length;
  return { text: bi_('⏰ ' + zh.join('，'), '⏰ ' + en.join(', ')), link: taskful ? '/projects/mine' : '/calendar' };
}

/** 每天一次（dailyJobs 呼叫）。旧的、还没读的提醒会先拿掉，铃铛里永远只有最新一条 */
function dailyReminders_() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    const today = today_();
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('REMINDER_LAST') === today) return; // 同一天不重复
    props.setProperty('REMINDER_LAST', today);
    Db.removeRows('Notifications', Db.all('Notifications').filter(function (n) { return n.type === 'reminder' && n.read !== '1'; }));
    activeUsers_().forEach(function (u) {
      const r = reminderFor_(u, today);
      if (r) notify_([u.id], null, 'reminder', r.text, r.link);
    });
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- 每周摘要（email） ---------------- */

function wantsDigest_(u) {
  return u.digest !== 'off';
}

/** 摘要内容：[{ title, lines:[{text, link}] }]，没内容回传空阵列 */
function digestFor_(user, today) {
  const en = user.lang === 'en';
  const L = function (zh, e) { return en ? e : zh; };
  const week = addDays_(today, 6);
  const out = [];
  const push = function (title, lines, max) {
    if (!lines.length) return;
    const more = lines.length - max;
    out.push({ title: title, lines: more > 0 ? lines.slice(0, max).concat([{ text: L('还有 ' + more + ' 项…', more + ' more…') }]) : lines });
  };

  push(L('这个星期的会议和活动', 'Meetings and events this week'), eventsOf_(user, today, week).map(function (e) {
    const d = ymd_(e.start);
    const when = dayLabel_(d, en) + (e.allDay === '1' ? '' : ' ' + Utilities.formatDate(new Date(toMs_(e.start)), APP.TZ, 'HH:mm'));
    return { text: when + '  ' + e.title + (e.location ? ' · ' + e.location : ''), link: '/calendar' };
  }), 10);

  push(L('我的任务', 'My tasks'), openTasksOf_(user).filter(function (t) { return t.dueDate <= week; }).map(function (t) {
    const when = t.dueDate < today ? L('逾期（' + dayLabel_(t.dueDate, en) + '）', 'Overdue (' + dayLabel_(t.dueDate, en) + ')') : dayLabel_(t.dueDate, en);
    return { text: when + '  ' + t.title + ' · ' + t.project, link: '/projects/p/' + t.projectId };
  }), 10);

  push(L('还没确认的公告', 'Announcements to confirm'), unreadAnnouncements_(user).map(function (p) {
    return { text: p.title, link: '/post/' + p.id };
  }), 5);

  const since = Date.now() - 7 * 864e5;
  const folders = {};
  Db.live('LibraryFolders').forEach(function (f) { if (atLeast_(user, 'folder', f, 'view')) folders[f.id] = f; });
  push(L('资料库新增', 'New in the library'), Db.live('LibraryItems')
    .filter(function (i) { return folders[i.folderId] && i.uploadedBy !== user.id && toMs_(i.createdAt) > since; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; })
    .map(function (i) { return { text: i.title + ' · ' + folders[i.folderId].name, link: '/library/' + i.folderId + '?item=' + i.id }; }), 8);

  return out;
}

function dayLabel_(d, en) {
  const wk = new Date(d + 'T00:00:00Z').getUTCDay();
  const m = Number(d.slice(5, 7));
  const day = Number(d.slice(8, 10));
  return en
    ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wk] + ' ' + day + '/' + m
    : m + '月' + day + '日（' + '日一二三四五六'.charAt(wk) + '）';
}

function digestHtml_(user, sections) {
  const en = user.lang === 'en';
  const rows = sections.map(function (s) {
    return '<h3 style="font-size:15px;margin:22px 0 8px;color:#111">' + escapeHtml_(s.title) + '</h3>' +
      s.lines.map(function (l) {
        const t = escapeHtml_(l.text);
        return '<div style="padding:7px 0;border-bottom:1px solid #eee">' + (l.link ? '<a href="' + escapeHtml_(siteLink_(l.link)) + '" style="color:#1d4ed8;text-decoration:none">' + t + '</a>' : '<span style="color:#888">' + t + '</span>') + '</div>';
      }).join('');
  }).join('');
  return '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;max-width:560px;color:#222">' +
    '<p>' + (en ? 'Good morning' : '早安') + (user.name ? (en ? ', ' : '，') + escapeHtml_(user.name) : '') + (en ? '. Here is your week:' : '。这个星期的重点：') + '</p>' + rows +
    '<p style="margin-top:24px"><a href="' + siteLink_('/discussion') + '">' + (en ? 'Open ' : '打开 ') + escapeHtml_(SETTINGS.APP_NAME) + '</a></p>' +
    '<p style="color:#888;font-size:12px">' + (en
      ? 'You get this once a week, on Monday. To turn it off: My profile → untick "Weekly summary email".'
      : '每个星期一一封。不想收：在平台「编辑我的资料」取消勾选「每周摘要 email」。') + '</p></div>';
}

/** 星期一早上 8 点自动执行 */
function weeklyDigest() {
  const today = today_();
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('DIGEST_LAST') === today) return; // 同一天不重复寄
  props.setProperty('DIGEST_LAST', today);
  activeUsers_().filter(wantsDigest_).forEach(function (u) {
    try {
      const sections = digestFor_(u, today);
      if (!sections.length) return;
      if (MailApp.getRemainingDailyQuota() - 1 < APP.EMAIL_RESERVE) return;
      MailApp.sendEmail({
        to: u.email,
        subject: '[' + SETTINGS.APP_NAME + '] ' + (u.lang === 'en' ? 'Your week · ' : '本周摘要 · ') + dayLabel_(today, u.lang === 'en'),
        htmlBody: digestHtml_(u, sections),
        name: SETTINGS.APP_NAME,
      });
    } catch (e) {
      logError_('weeklyDigest', e);
    }
  });
}

/** 没有「星期一摘要」排程的话自动建立（dailyJobs 每天检查，不用人手设定） */
function ensureDigestTrigger_() {
  const has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'weeklyDigest'; });
  if (!has) ScriptApp.newTrigger('weeklyDigest').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).inTimezone(APP.TZ).create();
}
