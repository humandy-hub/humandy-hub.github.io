/**
 * 登录：前端用 Google 登录拿到 ID token → 这里向 Google 核实 → 确认 email 在名单上 → 发平台自己的登录凭证。
 * 平台不存任何密码；登录凭证只存「加密后的指纹」，就算有人看到资料表也拿不到凭证本身。
 */
function verifyGoogleIdToken_(idToken) {
  if (!idToken) throw err_('缺少 Google 登录资料', 401);
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw err_('Google 登录验证失败，请再试一次', 401);
  const p = JSON.parse(res.getContentText());
  const clientId = SETTINGS.GOOGLE_CLIENT_ID || prop_('GOOGLE_CLIENT_ID');
  if (!clientId || p.aud !== clientId) throw err_('登录设定不正确（用户端 ID 不符），请联系管理员', 401);
  if (p.iss !== 'accounts.google.com' && p.iss !== 'https://accounts.google.com') throw err_('Google 登录验证失败', 401);
  if (String(p.email_verified) !== 'true') throw err_('这个 Google 账号的 email 还没验证', 401);
  if (Number(p.exp) * 1000 < Date.now()) throw err_('Google 登录已过期，请再点一次登录', 401);
  return { email: String(p.email).toLowerCase(), name: p.name || '', picture: p.picture || '' };
}

function hash_(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}

function newToken_() {
  return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
}

function login_(req) {
  const g = verifyGoogleIdToken_(req.idToken);
  let user = Db.all('Users').find(function (u) { return u.email.toLowerCase() === g.email; });
  // 管理员名单（指令码属性 / Local.js，只有平台拥有者能改）上的人，第一次登录时自动建立管理员账号
  if (!user && adminEmails_().indexOf(g.email) >= 0) {
    user = Db.insert('Users', { id: uid_(), email: g.email, name: g.name || '', role: 'admin', status: 'active', title: '', expertise: '', avatar: g.picture || '', createdAt: now_(), updatedAt: now_() });
    audit_(user, 'user.autoAdmin', g.email);
  }
  if (!user) throw err_('这个 Google 账号（' + g.email + '）不在团队名单上，请联系管理员加入。', 403);
  if (user.status !== 'active') throw err_('你的账号已停用，请联系管理员。', 403);

  const patch = {};
  if (!user.name && g.name) patch.name = g.name;
  if (g.picture && user.avatar !== g.picture) patch.avatar = g.picture;
  if (Object.keys(patch).length) user = Db.update('Users', user, Object.assign(patch, { updatedAt: now_() }));

  const remember = req.remember === true;
  const expires = Date.now() + (remember ? APP.SESSION_REMEMBER_DAYS * 864e5 : APP.SESSION_SHORT_HOURS * 36e5);
  const token = newToken_();
  Db.insert('Sessions', {
    tokenHash: hash_(token), userId: user.id, expiresAt: new Date(expires).toISOString(),
    createdAt: now_(), device: text_(req.device, 150),
  });
  audit_(user, 'login', remember ? 'remember 5 days' : 'short');
  return { token: token, expiresAt: new Date(expires).toISOString(), remember: remember };
}

/** 每个需要登录的请求都会经过这里 */
function auth_(token) {
  if (!token) throw err_('请先登录', 401);
  const h = hash_(String(token));
  const s = Db.all('Sessions').find(function (x) { return x.tokenHash === h; });
  if (!s || toMs_(s.expiresAt) < Date.now()) throw err_('登录已过期，请重新登录', 401);
  const u = Db.byId('Users', s.userId);
  if (!u || u.status !== 'active') throw err_('账号已停用', 401);
  return u;
}

function logout_(req) {
  if (!req.token) return true;
  const h = hash_(String(req.token));
  const rows = Db.all('Sessions').filter(function (x) { return x.tokenHash === h; });
  Db.removeRows('Sessions', rows);
  return true;
}

function logoutAll_(req, me) {
  killSessions_(me.id);
  audit_(me, 'logoutAll', '');
  return true;
}

function killSessions_(userId) {
  Db.removeRows('Sessions', Db.all('Sessions').filter(function (x) { return x.userId === userId; }));
}

function cleanupSessions_() {
  Db.removeRows('Sessions', Db.all('Sessions').filter(function (x) { return toMs_(x.expiresAt) < Date.now(); }));
}
