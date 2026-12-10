/**
 * 日历（单向推送）：
 * - 平台绝不读取任何人的个人 Google 日历。
 * - 忙闲只存在平台上，给同事看。
 * - 管理员 / Core 建的活动只加到「选中的人」的日历；开了「同时放进 Google 日历」才会推送，
 *   而且不寄邀请 / 更新 / 取消 email（sendUpdates: 'none'），平台的 email 只有每周摘要。
 */
const GCAL_QUIET = { sendUpdates: 'none' };

function pubEvent_(e) {
  let attendees = [];
  try { attendees = JSON.parse(e.attendees || '[]'); } catch (x) { attendees = []; }
  return {
    id: e.id, type: e.type, title: e.title, description: e.description, location: e.location, link: e.link,
    start: e.start, end: e.end, allDay: e.allDay === '1', attendees: attendees,
    pushToCalendar: e.pushToCalendar === '1', createdBy: e.createdBy, createdAt: e.createdAt, updatedAt: e.updatedAt,
  };
}

function pubAvail_(a) {
  return { id: a.id, userId: a.userId, status: a.status, part: a.part, note: a.note, start: a.start, end: a.end };
}

function eventEndMs_(e) {
  return e.allDay === '1' ? toMs_(e.end) + 864e5 : toMs_(e.end);
}

function calendarData_(req, me) {
  const from = toMs_(required_(req.from, '开始日期'));
  const to = toMs_(required_(req.to, '结束日期'));
  const events = Db.live('Events')
    .filter(function (e) { return toMs_(e.start) < to && eventEndMs_(e) > from; })
    .map(pubEvent_);
  const availability = Db.live('Availability')
    .filter(function (a) { return toMs_(a.start) < to && toMs_(a.end) + 864e5 > from; })
    .map(pubAvail_);
  return { events: events, availability: availability };
}

/** 接下来的活动：只列跟自己有关的 */
function eventsUpcoming_(req, me) {
  const now = Date.now();
  return Db.live('Events')
    .filter(function (e) { return eventEndMs_(e) > now && jsonList_(e.attendees).indexOf(me.id) >= 0; })
    .sort(function (a, b) { return toMs_(a.start) - toMs_(b.start); })
    .slice(0, Math.min(Number(req.limit) || 5, 20))
    .map(pubEvent_);
}

/** 会议链接：少了 https:// 就自动补上（例如 zoom.us/j/123） */
function webLink_(v) {
  const s = text_(v, 1000);
  return !s || /^https?:\/\//i.test(s) ? s : 'https://' + s.replace(/^\/+/, '');
}

function cleanEventInput_(req) {
  const type = EVENT_TYPES[req.type] ? req.type : 'meeting';
  const allDay = req.allDay === true;
  const start = String(req.start || '');
  const end = String(req.end || '');
  if (allDay) {
    if (!isDate_(start) || !isDate_(end)) throw err_('请选择日期');
  } else if (isNaN(Date.parse(start)) || isNaN(Date.parse(end))) {
    throw err_('请选择开始和结束时间');
  }
  if (toMs_(end) < toMs_(start)) throw err_('结束时间不能早于开始时间');
  const valid = activeUsers_().map(function (u) { return u.id; });
  const attendees = req.attendees === 'all' ? valid : (Array.isArray(req.attendees) ? req.attendees.map(String).filter(function (id) { return valid.indexOf(id) >= 0; }) : []);
  if (!attendees.length) throw err_('请至少选一个人');
  return {
    type: type, title: required_(text_(req.title, 150), '标题'), description: text_(req.description, 5000),
    location: text_(req.location, 300), link: webLink_(req.link), start: start, end: end, allDay: allDay,
    attendees: attendees, pushToCalendar: req.pushToCalendar === true,
  };
}

function gcalResource_(ev, addMeet) {
  const emails = activeUsers_().filter(function (u) { return ev.attendees.indexOf(u.id) >= 0; }).map(function (u) { return { email: u.email }; });
  const extra = [ev.link ? '链接：' + ev.link : '', siteLink_('/calendar') ? '平台：' + siteLink_('/calendar') : ''].filter(String).join('\n');
  const r = {
    summary: '[' + EVENT_TYPES[ev.type] + '] ' + ev.title,
    description: [ev.description, extra].filter(String).join('\n\n'),
    location: ev.location || '',
    attendees: emails,
    guestsCanSeeOtherGuests: true,
  };
  if (ev.allDay) {
    r.start = { date: ev.start };
    r.end = { date: addDays_(ev.end, 1) }; // Google 的全天活动结束日是「不包含」的那天
  } else {
    r.start = { dateTime: new Date(ev.start).toISOString(), timeZone: APP.TZ };
    r.end = { dateTime: new Date(ev.end).toISOString(), timeZone: APP.TZ };
  }
  if (addMeet) r.conferenceData = { createRequest: { requestId: Utilities.getUuid(), conferenceSolutionKey: { type: 'hangoutsMeet' } } };
  return r;
}

function eventsSave_(req, me) {
  const ev = cleanEventInput_(req);
  const addMeet = req.addMeet === true && !ev.link;
  const existing = req.id ? Db.byId('Events', req.id) : null;
  if (req.id && (!existing || existing.deleted === '1')) throw err_('找不到这个活动', 404);

  let gcalId = existing ? existing.gcalEventId : '';
  let pushNote = '';
  try {
    if (ev.pushToCalendar) {
      const res = gcalResource_(ev, addMeet);
      if (gcalId) { // 全天 ↔ 有时间互换时，要把旧的那种清掉，不然 Google 会拒绝
        [res.start, res.end].forEach(function (x) { if (x.date) { x.dateTime = null; x.timeZone = null; } else x.date = null; });
      }
      const opts = Object.assign({ conferenceDataVersion: addMeet ? 1 : 0 }, GCAL_QUIET);
      const g = gcalId ? Calendar.Events.patch(res, 'primary', gcalId, opts) : Calendar.Events.insert(res, 'primary', opts);
      gcalId = g.id;
      if (addMeet && g.hangoutLink) ev.link = g.hangoutLink;
    } else if (gcalId) {
      // 关掉推送：把之前推送的活动从大家的日历取消
      Calendar.Events.remove('primary', gcalId, GCAL_QUIET);
      gcalId = '';
    }
  } catch (e) {
    logError_('gcal', e);
    pushNote = (req.lang === 'en' ? 'The event is saved on the platform, but sending it to Google Calendar failed: ' : '活动已存在平台，但推送到 Google 日历失败：') + e.message;
  }

  const data = Object.assign({}, ev, { gcalEventId: gcalId, updatedAt: now_() });
  let saved;
  const who = me.name || me.email;
  const label = EVENT_TYPES[ev.type] + '「' + ev.title + '」';
  const labelEn = EVENT_TYPES_EN[ev.type] + ' "' + ev.title + '"';
  if (existing) {
    const before = pubEvent_(existing).attendees;
    saved = Db.update('Events', existing, data);
    notify_(ev.attendees, me, 'event', bi_('📅 ' + who + ' 更新了' + label, '📅 ' + who + ' updated ' + labelEn), '/calendar?d=' + ymd_(ev.start));
    const removed = before.filter(function (id) { return ev.attendees.indexOf(id) < 0; });
    notify_(removed, me, 'event', bi_('📅 你已不在' + label + '的参加名单', '📅 You were removed from ' + labelEn), '/calendar');
  } else {
    saved = Db.insert('Events', Object.assign(data, { id: uid_(), createdBy: me.id, createdAt: now_(), deleted: '' }));
    notify_(ev.attendees, me, 'event', bi_('📅 ' + who + ' 邀请你参加' + label, '📅 ' + who + ' invited you to ' + labelEn), '/calendar?d=' + ymd_(ev.start));
  }
  audit_(me, existing ? 'events.update' : 'events.create', label);
  const out = pubEvent_(saved);
  out.warning = pushNote;
  return out;
}

function eventsDelete_(req, me) {
  const e = Db.byId('Events', req.id);
  if (!e || e.deleted === '1') throw err_('找不到这个活动', 404);
  if (e.gcalEventId) {
    try { Calendar.Events.remove('primary', e.gcalEventId, GCAL_QUIET); } catch (x) { logError_('gcal.remove', x); }
  }
  Db.update('Events', e, { deleted: true, updatedAt: now_() });
  const ev = pubEvent_(e);
  notify_(ev.attendees, me, 'event', bi_('📅 ' + EVENT_TYPES[ev.type] + '「' + ev.title + '」已取消', '📅 ' + EVENT_TYPES_EN[ev.type] + ' "' + ev.title + '" was cancelled'), '/calendar');
  audit_(me, 'events.delete', ev.title);
  return true;
}

function availabilitySave_(req, me) {
  const status = AVAIL_STATUS[req.status] ? req.status : 'busy';
  const start = String(req.start || '');
  const end = String(req.end || start);
  if (!isDate_(start) || !isDate_(end)) throw err_('请选择日期');
  if (end < start) throw err_('结束日期不能早于开始日期');
  if ((toMs_(end) - toMs_(start)) / 864e5 > 90) throw err_('一次最多填 90 天');
  const part = ['full', 'am', 'pm'].indexOf(req.part) >= 0 ? req.part : 'full';
  const data = { status: status, part: part, note: text_(req.note, 200), start: start, end: end };
  if (req.id) {
    const a = Db.byId('Availability', req.id);
    if (!a || a.deleted === '1') throw err_('找不到这笔记录', 404);
    if (a.userId !== me.id) throw err_('只能修改自己的忙闲', 403);
    return pubAvail_(Db.update('Availability', a, data));
  }
  return pubAvail_(Db.insert('Availability', Object.assign(data, { id: uid_(), userId: me.id, createdAt: now_(), deleted: '' })));
}

function availabilityDelete_(req, me) {
  const a = Db.byId('Availability', req.id);
  if (!a || a.deleted === '1') throw err_('找不到这笔记录', 404);
  if (a.userId !== me.id && me.role !== 'admin') throw err_('只能删除自己的忙闲', 403);
  Db.update('Availability', a, { deleted: true });
  return true;
}
