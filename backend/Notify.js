/** 站内通知（铃铛）。这里不寄 email：整个平台只有星期一的每周摘要会寄（见 Digest）。 */

/** 中英两种版本的文字：{ zh, en }。站内通知两种都显示，英文在前。 */
function bi_(zh, en) { return { zh: zh, en: en }; }
function zhOf_(t) { return t && typeof t === 'object' ? t.zh : String(t || ''); }
function enOf_(t) { return t && typeof t === 'object' ? t.en : String(t || ''); }

/** 系统通知双语显示：英文一行，中文一行 */
function bothText_(n) { return n.textEn && n.textEn !== n.text ? n.textEn + '\n' + n.text : n.text; }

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
  let s = String(body || '');
  const out = [];
  activeUsers_().filter(function (u) { return u.name; })
    .sort(function (a, b) { return b.name.length - a.name.length || (a.name < b.name ? -1 : 1); })
    .forEach(function (u, i, list) {
      if (s.indexOf('@' + u.name) < 0) return;
      out.push(u.id);
      // 比对完就拿掉；同名的人要等最后一个比对完
      if (!list[i + 1] || list[i + 1].name !== u.name) s = s.split('@' + u.name).join(' ');
    });
  return out;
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
      return { id: n.id, type: n.type, text: bothText_(n), link: n.link, read: n.read === '1', createdAt: n.createdAt };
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
