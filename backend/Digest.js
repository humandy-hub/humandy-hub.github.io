/**
 * 提醒和每周摘要。原则：安静，不烦人。
 *   - 每日提醒：只在站内铃铛，每人每天最多一条（几件事合成一句），没事就不发。不寄 email。
 *   - 每周摘要：星期一早上 8 点一封，是平台唯一会寄的 email。只写跟那个人有关的事
 *     （他要参加的活动、他的任务、提到他的、他还没确认的公告），没有就不寄；可以在「编辑我的资料」关掉。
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
    try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
  }
}

/* ---------------- 每周摘要（email） ---------------- */

function wantsDigest_(u) {
  return u.digest !== 'off';
}

/**
 * 摘要内容（只放跟这个人有关的）。每封信都是中英双语，不看介面语言。
 * 回传 [{ title, lines:[{ text, sub, link }] }]：text 是标题（用户写的，原样放），sub 是下面那行灰色的中英说明。
 */
function digestFor_(user, today) {
  const week = addDays_(today, 6);
  const out = [];
  const push = function (title, lines, max) {
    if (!lines.length) return;
    const more = lines.length - max;
    out.push({ title: title, lines: more > 0 ? lines.slice(0, max).concat([{ sub: '还有 ' + more + ' 项 · ' + more + ' more' }]) : lines });
  };

  push('这个星期的会议和活动 · Meetings and events this week', eventsOf_(user, today, week).map(function (e) {
    const time = e.allDay === '1' ? '' : ' ' + Utilities.formatDate(new Date(toMs_(e.start)), APP.TZ, 'HH:mm');
    return { text: e.title + (e.location ? ' · ' + e.location : ''), sub: dayBoth_(ymd_(e.start), time), link: '/calendar' };
  }), 10);

  push('我的任务 · My tasks', openTasksOf_(user).filter(function (t) { return t.dueDate <= week; }).map(function (t) {
    return { text: t.title + ' · ' + t.project, sub: (t.dueDate < today ? '逾期 Overdue · ' : '') + dayBoth_(t.dueDate, ''), late: t.dueDate < today, link: '/projects/p/' + t.projectId };
  }), 10);

  push('还没确认的公告 · Announcements to confirm', unreadAnnouncements_(user).map(function (p) {
    return { text: p.title, link: '/post/' + p.id };
  }), 5);

  const since = Date.now() - 7 * 864e5;
  push('提到我，还没看 · Mentions you have not seen', Db.all('Notifications')
    .filter(function (n) { return n.userId === user.id && n.type === 'mention' && n.read !== '1' && toMs_(n.createdAt) > since; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; })
    .map(function (n) { return { text: n.text, sub: n.textEn && n.textEn !== n.text ? n.textEn : '', link: n.link }; }), 5);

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

/** 中英两种写法的日期：12月14日（一） · Mon 14/12 10:00 */
function dayBoth_(d, time) {
  return dayLabel_(d, false) + ' · ' + dayLabel_(d, true) + (time || '');
}

function digestHtml_(user, sections) {
  const rows = sections.map(function (s) {
    return '<h3 style="font-size:15px;margin:22px 0 6px;color:#111">' + escapeHtml_(s.title) + '</h3>' +
      s.lines.map(function (l) {
        const t = escapeHtml_(l.text || '');
        return '<div style="padding:8px 0;border-bottom:1px solid #eee">' +
          (t ? (l.link ? '<a href="' + escapeHtml_(siteLink_(l.link)) + '" style="color:#1d4ed8;text-decoration:none">' + t + '</a>' : t) : '') +
          (l.sub ? '<div style="color:' + (l.late ? '#b4232a' : '#777') + ';font-size:12.5px">' + escapeHtml_(l.sub) + '</div>' : '') + '</div>';
      }).join('');
  }).join('');
  const name = escapeHtml_(user.name || '');
  return '<div style="font-family:Arial,\'Microsoft YaHei\',\'PingFang SC\',sans-serif;font-size:14px;line-height:1.5;max-width:560px;color:#222">' +
    '<p style="margin-bottom:0">早安' + (name ? '，' + name : '') + '。这个星期跟你有关的事：</p>' +
    '<p style="margin-top:2px;color:#555">Good morning' + (name ? ', ' + name : '') + '. Here is what concerns you this week:</p>' + rows +
    '<p style="margin-top:24px"><a href="' + siteLink_('/discussion') + '">打开 Open ' + escapeHtml_(SETTINGS.APP_NAME) + '</a></p>' +
    '<p style="color:#888;font-size:12px">每个星期一一封，没有跟你有关的事就不寄。不想收：在平台「编辑我的资料」取消勾选「每周摘要 email」。<br>' +
    'Sent once a week on Monday, only when something concerns you. To turn it off: My profile → untick "Weekly summary email".</p></div>';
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
        subject: '[' + SETTINGS.APP_NAME + '] 本周摘要 Your week · ' + dayBoth_(today, ''),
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
