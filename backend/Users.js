function pubUser_(u) {
  return {
    id: u.id, email: u.email, name: u.name || u.email.split('@')[0], role: u.role, status: u.status,
    title: u.title, expertise: u.expertise, avatar: u.avatar, lang: u.lang || '', digest: u.digest !== 'off',
  };
}

function bootstrap_(req, me) {
  const unread = Db.all('Notifications').filter(function (n) { return n.userId === me.id && n.read !== '1'; }).length;
  return {
    me: pubUser_(me),
    users: Db.all('Users').map(pubUser_),
    unread: unread,
    bookmarks: bookmarkKeys_(me),
    app: { name: SETTINGS.APP_NAME, maxUploadMb: APP.MAX_UPLOAD_MB },
  };
}

function usersAdd_(req, me) {
  const email = text_(req.email, 200).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw err_('email 格式不对');
  if (Db.all('Users').some(function (u) { return u.email.toLowerCase() === email; })) throw err_('这个 email 已经在名单上');
  const role = ROLES.indexOf(req.role) >= 0 ? req.role : 'member';
  const u = Db.insert('Users', {
    id: uid_(), email: email, name: required_(text_(req.name, 60), '名字'), role: role, status: 'active',
    title: text_(req.title, 80), expertise: '', avatar: '', createdAt: now_(), updatedAt: now_(),
  });
  audit_(me, 'users.add', email + ' as ' + role);
  return pubUser_(u);
}

function usersUpdate_(req, me) {
  const u = Db.byId('Users', req.id);
  if (!u) throw err_('找不到这个成员', 404);
  const patch = { updatedAt: now_() };
  if (req.role !== undefined) {
    if (ROLES.indexOf(req.role) < 0) throw err_('角色不正确');
    if (u.id === me.id && req.role !== 'admin') throw err_('不能把自己降级，请让另一位管理员操作');
    patch.role = req.role;
  }
  if (req.status !== undefined) {
    if (['active', 'inactive'].indexOf(req.status) < 0) throw err_('状态不正确');
    if (u.id === me.id && req.status !== 'active') throw err_('不能停用自己');
    patch.status = req.status;
  }
  if (req.name !== undefined) patch.name = required_(text_(req.name, 60), '名字');
  if (req.title !== undefined) patch.title = text_(req.title, 80);
  const out = Db.update('Users', u, patch);
  if (patch.status === 'inactive') killSessions_(u.id);
  audit_(me, 'users.update', { id: u.id, email: u.email, patch: patch });
  return pubUser_(out);
}

function profileUpdate_(req, me) {
  const patch = { updatedAt: now_() };
  if (req.name !== undefined) patch.name = required_(text_(req.name, 60), '名字');
  if (req.title !== undefined) patch.title = text_(req.title, 80);
  if (req.expertise !== undefined) patch.expertise = text_(req.expertise, 300);
  if (req.lang === 'zh' || req.lang === 'en') patch.lang = req.lang;
  if (req.digest !== undefined) patch.digest = req.digest === false ? 'off' : '';
  return pubUser_(Db.update('Users', me, patch));
}
