/**
 * 业绩报表。只有管理员可以新增 / 修改 / 删除。
 * 隐私规则（在后台执行，前台拿不到不该看的资料）：
 * - 管理员：看到全部记录、每个人的分配、备注。
 * - 其他成员：只看到自己有份的记录：日期、项目、客户、项目总额、自己那一份。看不到别人分到多少，也看不到备注。
 */

function money_(v) {
  const n = Math.round(Number(String(v == null ? '' : v).replace(/[, ]/g, '')) * 100) / 100;
  if (!isFinite(n) || n < 0) throw err_('金额不正确');
  if (n > 1e9) throw err_('金额太大');
  return n;
}

function salesShares_(r) {
  return jsonList_(r.shares).map(function (s) { return { userId: String(s.userId), amount: Number(s.amount) || 0 }; });
}

function salesList_(req, me) {
  const year = /^\d{4}$/.test(String(req.year || '')) ? String(req.year) : '';
  let list = Db.live('SalesRecords');
  if (year) list = list.filter(function (r) { return String(r.date).slice(0, 4) === year; });
  list.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : (a.createdAt < b.createdAt ? 1 : -1); });
  const years = {};
  Db.live('SalesRecords').forEach(function (r) { if (r.date) years[String(r.date).slice(0, 4)] = true; });
  const admin = me.role === 'admin';
  const records = [];
  list.forEach(function (r) {
    const shares = salesShares_(r);
    const mine = shares.filter(function (s) { return s.userId === me.id; });
    const base = { id: r.id, date: r.date, project: r.project, client: r.client, amount: Number(r.amount) || 0 };
    if (admin) {
      records.push(Object.assign(base, { shares: shares, notes: r.notes, myShare: mine.reduce(function (t, s) { return t + s.amount; }, 0), participants: shares.length }));
    } else if (mine.length) {
      records.push(Object.assign(base, { myShare: mine.reduce(function (t, s) { return t + s.amount; }, 0), participants: shares.length }));
    }
  });
  return { admin: admin, records: records, years: Object.keys(years).sort().reverse() };
}

function salesSave_(req, me) {
  const existing = req.id ? Db.byId('SalesRecords', req.id) : null;
  if (req.id && (!existing || existing.deleted === '1')) throw err_('找不到这笔记录', 404);
  if (!isDate_(req.date)) throw err_('请选择日期');
  const amount = money_(req.amount);
  const ok = {};
  Db.all('Users').forEach(function (u) { ok[u.id] = true; });
  const merged = {};
  (Array.isArray(req.shares) ? req.shares : []).forEach(function (s) {
    const id = String(s && s.userId || '');
    if (!ok[id]) return;
    merged[id] = Math.round(((merged[id] || 0) + money_(s.amount)) * 100) / 100;
  });
  const shares = Object.keys(merged).map(function (id) { return { userId: id, amount: merged[id] }; });
  if (!shares.length) throw err_('请至少选一位参与的成员');
  const total = shares.reduce(function (t, s) { return t + s.amount; }, 0);
  if (total - amount > 0.005) throw err_('分配的金额加起来超过项目总额');
  const data = {
    date: req.date, project: required_(text_(req.project, 150), '项目名称'), client: text_(req.client, 150),
    amount: amount, shares: shares, notes: text_(req.notes, 1000), updatedAt: now_(),
  };
  const saved = existing
    ? Db.update('SalesRecords', existing, data)
    : Db.insert('SalesRecords', Object.assign({ id: uid_(), createdBy: me.id, createdAt: now_(), deleted: '' }, data));
  if (!existing) {
    notify_(shares.map(function (s) { return s.userId; }), me, 'sales',
      bi_('💼 新增了一笔你的业绩：' + data.project, '💼 A new performance record was added for you: ' + data.project), '/sales');
  }
  audit_(me, existing ? 'sales.update' : 'sales.create', saved.id + ' ' + data.project + ' RM' + amount);
  return { id: saved.id };
}

function salesDelete_(req, me) {
  const r = Db.byId('SalesRecords', req.id);
  if (!r || r.deleted === '1') throw err_('找不到这笔记录', 404);
  Db.update('SalesRecords', r, { deleted: true, updatedAt: now_() });
  audit_(me, 'sales.delete', r.id + ' ' + r.project);
  return true;
}
