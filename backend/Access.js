/**
 * 权限：每个人在每个「项目分类」和「资料库分类」各有一个等级。只有管理员可以改。
 *
 *   none        没有权限：看不到这个分类（但被列为负责人 / 参与成员的项目还是看得到）
 *   view        检视：看得到全部内容、可以下载、可以留言
 *   contribute  参与：可以新增；只能改自己负责 / 参与 / 上传的东西
 *   edit        编辑：可以改、删除这个分类里的任何东西
 *   manage      管理：编辑能做的一切，再加上改分类设定（名称、阶段、说明）
 *
 * 没有个别设定的人，用那个分类的「预设等级」。
 * 管理员（admin）永远是 manage。Core 在没有个别设定时至少是 edit（保留原本的权力）。
 */
const ACCESS_LEVELS = ['none', 'view', 'contribute', 'edit', 'manage'];
const ACCESS_AREAS = { section: 'ProjectSections', folder: 'LibraryFolders' };
let ACCESS_CACHE_ = null;

function rank_(level) {
  const i = ACCESS_LEVELS.indexOf(level);
  return i < 0 ? 0 : i;
}

function accessGrants_() {
  if (!ACCESS_CACHE_) {
    ACCESS_CACHE_ = {};
    Db.all('Access').forEach(function (a) {
      if (ACCESS_LEVELS.indexOf(a.level) >= 0) ACCESS_CACHE_[a.userId + '|' + a.area + '|' + a.areaId] = a.level;
    });
  }
  return ACCESS_CACHE_;
}

/** 分类的预设等级（旧资料没有这个栏位时：资料库按原本的「成员可上传」，项目分类为 contribute） */
function defaultLevel_(area, row) {
  if (ACCESS_LEVELS.indexOf(row.defaultLevel) >= 0) return row.defaultLevel;
  if (area === 'folder') return row.memberUpload === '1' || row.memberUpload === true ? 'contribute' : 'view';
  return 'contribute';
}

/** 某人在某分类的等级 */
function levelOf_(me, area, row) {
  if (me.role === 'admin') return 'manage';
  const own = accessGrants_()[me.id + '|' + area + '|' + row.id];
  if (own) return own;
  const d = defaultLevel_(area, row);
  if (me.role === 'core' && rank_(d) < rank_('edit')) return 'edit';
  return d;
}

function atLeast_(me, area, row, level) {
  return rank_(levelOf_(me, area, row)) >= rank_(level);
}

function requireLevel_(me, area, row, level) {
  if (!atLeast_(me, area, row, level)) throw err_('你在这个分类没有足够的权限', 403);
}

/* ---------------- 管理员：权限表 ---------------- */
function accessMatrix_(req, me) {
  const sort = function (a, b) { return Number(a.sort || 0) - Number(b.sort || 0) || (a.name < b.name ? -1 : 1); };
  return {
    levels: ACCESS_LEVELS,
    sections: Db.live('ProjectSections').sort(sort).map(function (s) {
      return { id: s.id, name: s.name, color: s.color || '', defaultLevel: defaultLevel_('section', s) };
    }),
    folders: Db.live('LibraryFolders').sort(sort).map(function (f) {
      return { id: f.id, name: f.name, defaultLevel: defaultLevel_('folder', f) };
    }),
    grants: Db.all('Access').filter(function (a) { return ACCESS_LEVELS.indexOf(a.level) >= 0; })
      .map(function (a) { return { userId: a.userId, area: a.area, areaId: a.areaId, level: a.level }; }),
  };
}

function accessRow_(area, areaId) {
  const sheet = ACCESS_AREAS[area];
  if (!sheet) throw err_('权限种类不正确');
  const row = Db.byId(sheet, areaId);
  if (!row || row.deleted === '1') throw err_(area === 'section' ? '找不到这个项目分类' : '找不到这个分类', 404);
  return row;
}

/** 设定某人在某分类的等级；level 留空 = 改回预设 */
function accessSet_(req, me) {
  const area = String(req.area || '');
  const row = accessRow_(area, String(req.areaId || ''));
  const u = Db.byId('Users', String(req.userId || ''));
  if (!u) throw err_('找不到这个成员', 404);
  const level = String(req.level || '');
  if (level && ACCESS_LEVELS.indexOf(level) < 0) throw err_('权限等级不正确');
  const old = Db.all('Access').filter(function (a) { return a.userId === u.id && a.area === area && a.areaId === row.id; });
  Db.removeRows('Access', old);
  if (level) {
    Db.insert('Access', { id: uid_(), userId: u.id, area: area, areaId: row.id, level: level, updatedBy: me.id, updatedAt: now_() });
  }
  ACCESS_CACHE_ = null;
  audit_(me, 'access.set', { user: u.email, area: area, name: row.name, level: level || 'default' });
  return true;
}

/** 设定某分类给所有人的预设等级 */
function accessSetDefault_(req, me) {
  const area = String(req.area || '');
  const row = accessRow_(area, String(req.areaId || ''));
  const level = String(req.level || '');
  if (ACCESS_LEVELS.indexOf(level) < 0) throw err_('权限等级不正确');
  const patch = { defaultLevel: level };
  if (area === 'folder') patch.memberUpload = rank_(level) >= rank_('contribute');
  Db.update(ACCESS_AREAS[area], row, patch);
  audit_(me, 'access.setDefault', { area: area, name: row.name, level: level });
  return true;
}
