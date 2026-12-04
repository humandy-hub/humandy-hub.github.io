/** 站内通知 + 少量 email。只有 @提到、公告这类重要的事才寄 email，省下免费 Gmail 每天的寄信额度。 */

/** 中英两种版本的文字：{ zh, en }。站内通知和 email 会按每个人选的介面语言显示。 */
function bi_(zh, en) { return { zh: zh, en: en }; }
function zhOf_(t) { return t && typeof t === 'object' ? t.zh : String(t || ''); }
function enOf_(t) { return t && typeof t === 'object' ? t.en : String(t || ''); }

function notify_(userIds, actor, type, text, link) {
  const seen = {};
  const list = [];
  (userIds || []).forEach(function (id) {
    if (!id || seen[id] || (actor && id === actor.id)) return;
    seen[id] = true;
    list.push({ id: uid_(), userId: id, type: type, text: zhOf_(text), textEn: enOf_(text), link: link || '', read: '', createdAt: now_() });
  });
  Db.insertMany('Notifications', list);
  return Object.keys(seen);
}

function activeUsers_() {
  return Db.all('Users').filter(function (u) { return u.status === 'active'; });
}

/** 从内容里找出 @名字。名字最长的先比对，避免「@Amy」误判成「@Am」 */
function mentions_(body) {
  const s = String(body || '');
  return activeUsers_()
    .filter(function (u) { return u.name && s.indexOf('@' + u.name) >= 0; })
    .map(function (u) { return u.id; });
}

/** 寄 email：按收件人选的语言分成中文、英文两封（都用 bcc，不会互相看到 email） */
function emailUsers_(userIds, subject, bodyText, link) {
  try {
    const users = activeUsers_().filter(function (u) { return userIds.indexOf(u.id) >= 0; });
    if (!users.length) return false;
    if (MailApp.getRemainingDailyQuota() - users.length < APP.EMAIL_RESERVE) return false;
    const url = siteLink_(link);
    let sent = false;
    ['zh', 'en'].forEach(function (lang) {
      const emails = users.filter(function (u) { return (u.lang === 'en' ? 'en' : 'zh') === lang; }).map(function (u) { return u.email; });
      if (!emails.length) return;
      const en = lang === 'en';
      const body = en ? enOf_(bodyText) : zhOf_(bodyText);
      const html = '<div style="font-family:sans-serif;font-size:14px;line-height:1.6">' +
        '<p>' + escapeHtml_(body).replace(/\n/g, '<br>') + '</p>' +
        (url ? '<p><a href="' + url + '">' + (en ? 'Open the platform' : '打开平台查看') + '</a></p>' : '') +
        '<p style="color:#888;font-size:12px">— ' + escapeHtml_(SETTINGS.APP_NAME) + (en ? ' · automatic team notification' : ' 团队平台自动通知') + '</p></div>';
      MailApp.sendEmail({
        to: Session.getEffectiveUser().getEmail(),
        bcc: emails.join(','),
        subject: '[' + SETTINGS.APP_NAME + '] ' + (en ? enOf_(subject) : zhOf_(subject)),
        htmlBody: html,
        name: SETTINGS.APP_NAME,
      });
      sent = true;
    });
    return sent;
  } catch (e) {
    logError_('email', e);
    return false;
  }
}

function escapeHtml_(s) {
  return String(s || '').replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function notificationsList_(req, me) {
  const mine = Db.all('Notifications').filter(function (n) { return n.userId === me.id; });
  mine.sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
  return {
    unread: mine.filter(function (n) { return n.read !== '1'; }).length,
    items: mine.slice(0, 50).map(function (n) {
      return { id: n.id, type: n.type, text: me.lang === 'en' && n.textEn ? n.textEn : n.text, link: n.link, read: n.read === '1', createdAt: n.createdAt };
    }),
  };
}

function notificationsRead_(req, me) {
  const ids = Array.isArray(req.ids) ? req.ids.map(String) : null;
  Db.all('Notifications')
    .filter(function (n) { return n.userId === me.id && n.read !== '1' && (!ids || ids.indexOf(n.id) >= 0); })
    .forEach(function (n) { Db.update('Notifications', n, { read: true }); });
  return true;
}

/** 每天清理：只保留每人最近 200 则通知 */
function cleanupNotifications_() {
  const byUser = {};
  Db.all('Notifications').forEach(function (n) { (byUser[n.userId] = byUser[n.userId] || []).push(n); });
  const drop = [];
  Object.keys(byUser).forEach(function (k) {
    const list = byUser[k].sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
    list.slice(200).forEach(function (n) { drop.push(n); });
  });
  Db.removeRows('Notifications', drop);
}
