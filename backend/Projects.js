/**
 * 项目管理：分类（Section，管理员增减）→ 项目（按阶段排在看板上）→ 任务（负责人、截止日、状态）。
 * 谁看得到 / 改得到哪个分类，由管理员在「权限」表设定（见 Access.js）。
 */

function stagesOf_(section) {
  try {
    const s = JSON.parse(section.stages || '[]');
    if (Array.isArray(s) && s.length) return s;
  } catch (e) { /* 用预设 */ }
  return DEFAULT_STAGES;
}

function jsonList_(v) {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

function pubSection_(s, me) {
  const out = { id: s.id, name: s.name, color: s.color || '', sort: Number(s.sort || 0), stages: stagesOf_(s) };
  if (me) out.myLevel = levelOf_(me, 'section', s);
  return out;
}

/** 被列为负责人 / 参与成员 / 建立者 */
function namedOn_(p, me) {
  return p.ownerId === me.id || p.createdBy === me.id || jsonList_(p.members).indexOf(me.id) >= 0;
}

function sectionRowOf_(p) {
  return Db.byId('ProjectSections', p.sectionId);
}

/** 看得到这个项目：分类至少「检视」，或被列在项目里，或有任务交给自己 */
let MY_TASK_PROJECTS_ = null;
function canSeeProject_(p, me) {
  if (atLeast_(me, 'section', sectionRowOf_(p), 'view') || namedOn_(p, me)) return true;
  if (!MY_TASK_PROJECTS_ || MY_TASK_PROJECTS_.uid !== me.id) {
    MY_TASK_PROJECTS_ = { uid: me.id, ids: {} };
    Db.live('Tasks').forEach(function (t) { if (t.assigneeId === me.id) MY_TASK_PROJECTS_.ids[t.projectId] = true; });
  }
  return !!MY_TASK_PROJECTS_.ids[p.id];
}

function pubProject_(p) {
  return {
    id: p.id, sectionId: p.sectionId, title: p.title, description: p.description, stage: p.stage,
    ownerId: p.ownerId, members: jsonList_(p.members), client: p.client, dueDate: p.dueDate,
    conclusion: p.conclusion, createdBy: p.createdBy, createdAt: p.createdAt, updatedAt: p.updatedAt,
  };
}

function pubTask_(t) {
  return {
    id: t.id, projectId: t.projectId, title: t.title, notes: t.notes, assigneeId: t.assigneeId,
    dueDate: t.dueDate, status: t.status || 'todo', createdBy: t.createdBy, createdAt: t.createdAt,
    updatedAt: t.updatedAt, completedAt: t.completedAt,
  };
}

/** 能改这个项目：分类「编辑」以上，或被列在项目里（负责人 / 参与成员 / 建立者） */
function canEditProject_(p, me) {
  return atLeast_(me, 'section', sectionRowOf_(p), 'edit') || namedOn_(p, me);
}

function liveSection_(id) {
  const s = Db.byId('ProjectSections', id);
  if (!s || s.deleted === '1') throw err_('找不到这个项目分类', 404);
  return s;
}

function liveProject_(id) {
  const p = Db.byId('Projects', id);
  if (!p || p.deleted === '1') throw err_('找不到这个项目', 404);
  const s = Db.byId('ProjectSections', p.sectionId);
  if (!s || s.deleted === '1') throw err_('找不到这个项目', 404);
  return p;
}

function activeIds_(ids) {
  const ok = {};
  activeUsers_().forEach(function (u) { ok[u.id] = true; });
  const out = [];
  (Array.isArray(ids) ? ids : []).forEach(function (id) { id = String(id); if (ok[id] && out.indexOf(id) < 0) out.push(id); });
  return out;
}

/** 一次拿到看板 / 仪表板需要的全部资料 */
function projectsOverview_(req, me) {
  const rows = {};
  Db.live('ProjectSections').forEach(function (s) { rows[s.id] = s; });
  const visible = Db.live('Projects').filter(function (p) { return rows[p.sectionId] && canSeeProject_(p, me); });
  const hasNamed = {};
  visible.forEach(function (p) { hasNamed[p.sectionId] = true; });
  // 分类：有「检视」以上，或里面有自己被列入的项目
  const sections = Object.keys(rows).map(function (id) { return pubSection_(rows[id], me); })
    .filter(function (s) { return rank_(s.myLevel) >= rank_('view') || hasNamed[s.id]; })
    .sort(function (a, b) { return a.sort - b.sort || (a.name < b.name ? -1 : 1); });
  const projects = visible.map(function (p) { const o = pubProject_(p); o.canEdit = canEditProject_(p, me); return o; });
  const okProject = {};
  projects.forEach(function (p) { okProject[p.id] = true; });
  const tasks = Db.live('Tasks').filter(function (t) { return okProject[t.projectId]; }).map(pubTask_);
  const comments = {};
  Db.live('Comments').forEach(function (c) { if (c.parentType === 'project') comments[c.parentId] = (comments[c.parentId] || 0) + 1; });
  const files = {};
  Db.live('ProjectFiles').forEach(function (f) { if (f.kind !== 'folder') files[f.projectId] = (files[f.projectId] || 0) + 1; });
  projects.forEach(function (p) { p.commentCount = comments[p.id] || 0; p.fileCount = files[p.id] || 0; });
  return { sections: sections, projects: projects, tasks: tasks };
}

function projectsGet_(req, me) {
  const p = liveProject_(req.id);
  if (!canSeeProject_(p, me)) throw err_('你没有权限看这个项目', 403);
  const out = pubProject_(p);
  out.canEdit = canEditProject_(p, me);
  out.canUpload = canUploadTo_(p, me);
  out.canDelete = atLeast_(me, 'section', sectionRowOf_(p), 'edit') || p.ownerId === me.id || p.createdBy === me.id;
  return {
    project: out,
    section: pubSection_(sectionRowOf_(p), me),
    tasks: Db.live('Tasks').filter(function (t) { return t.projectId === p.id; }).map(pubTask_),
    comments: Db.live('Comments').filter(function (c) { return c.parentType === 'project' && c.parentId === p.id; })
      .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; }).map(pubComment_),
    files: projectFiles_(p.id).map(function (f) { return pubFile_(f, p, me); }),
  };
}

function projectsSave_(req, me) {
  const existing = req.id ? liveProject_(req.id) : null;
  if (existing && !canEditProject_(existing, me)) throw err_('只有项目负责人、参与成员或管理员可以修改', 403);
  if (!existing && !req.sectionId) throw err_('请选择分类');
  const sectionId = req.sectionId ? String(req.sectionId) : existing.sectionId;
  const section = liveSection_(sectionId);
  // 新增项目、或搬到另一个分类：要在那个分类有「参与」以上
  if (!existing || sectionId !== existing.sectionId) requireLevel_(me, 'section', section, 'contribute');
  const stageIds = stagesOf_(section).map(function (s) { return s.id; });
  const patch = { sectionId: sectionId, updatedAt: now_() };
  if (req.title !== undefined || !existing) patch.title = required_(text_(req.title, 150), '项目名称');
  if (req.description !== undefined) patch.description = text_(req.description, APP.TEXT_MAX);
  if (req.client !== undefined) patch.client = text_(req.client, 150);
  if (req.dueDate !== undefined) {
    if (req.dueDate && !isDate_(req.dueDate)) throw err_('日期格式不对');
    patch.dueDate = req.dueDate || '';
  }
  if (req.conclusion !== undefined) patch.conclusion = text_(req.conclusion, 1000);
  if (req.stage !== undefined || !existing || patch.sectionId !== existing.sectionId) {
    const stage = req.stage !== undefined ? String(req.stage) : (existing && stageIds.indexOf(existing.stage) >= 0 ? existing.stage : stageIds[0]);
    if (stageIds.indexOf(stage) < 0) throw err_('阶段不正确');
    patch.stage = stage;
  }
  if (req.ownerId !== undefined || !existing) {
    const owner = activeIds_([req.ownerId || me.id])[0];
    if (!owner) throw err_('找不到这个成员');
    patch.ownerId = owner;
  }
  if (req.members !== undefined) patch.members = activeIds_(req.members);

  const who = me.name || me.email;
  let saved;
  if (existing) {
    saved = Db.update('Projects', existing, patch);
    const before = jsonList_(existing.members).concat([existing.ownerId]);
    const added = jsonList_(saved.members).concat([saved.ownerId]).filter(function (id) { return before.indexOf(id) < 0; });
    notify_(added, me, 'project', bi_('✅ ' + who + ' 把你加入了项目「' + saved.title + '」', '✅ ' + who + ' added you to the project "' + saved.title + '"'), '/projects/p/' + saved.id);
    if (patch.stage && patch.stage !== existing.stage) {
      const st = stagesOf_(section).filter(function (s) { return s.id === patch.stage; })[0];
      const name = st ? st.name : patch.stage;
      notify_(jsonList_(saved.members).concat([saved.ownerId]), me, 'project',
        bi_('✅ 项目「' + saved.title + '」进入「' + name + '」', '✅ Project "' + saved.title + '" moved to "' + name + '"'), '/projects/p/' + saved.id);
    }
  } else {
    saved = Db.insert('Projects', Object.assign({
      id: uid_(), description: '', client: '', dueDate: '', conclusion: '', members: [],
      createdBy: me.id, createdAt: now_(), deleted: '',
    }, patch));
    notify_(jsonList_(saved.members).concat([saved.ownerId]), me, 'project',
      bi_('✅ ' + who + ' 把你加入了项目「' + saved.title + '」', '✅ ' + who + ' added you to the project "' + saved.title + '"'), '/projects/p/' + saved.id);
  }
  audit_(me, existing ? 'projects.update' : 'projects.create', saved.id + ' ' + saved.title);
  return pubProject_(saved);
}

function projectsDelete_(req, me) {
  const p = liveProject_(req.id);
  if (!atLeast_(me, 'section', sectionRowOf_(p), 'edit') && p.createdBy !== me.id && p.ownerId !== me.id) throw err_('只有项目负责人或管理员可以删除', 403);
  Db.update('Projects', p, { deleted: true, updatedAt: now_() });
  audit_(me, 'projects.delete', p.id + ' ' + p.title);
  return true;
}

function tasksSave_(req, me) {
  const existing = req.id ? Db.byId('Tasks', req.id) : null;
  if (req.id && (!existing || existing.deleted === '1')) throw err_('找不到这个任务', 404);
  const p = liveProject_(existing ? existing.projectId : req.projectId);
  if (!canEditProject_(p, me) && !(existing && existing.assigneeId === me.id)) throw err_('只有项目负责人、参与成员或管理员可以修改', 403);
  const patch = { updatedAt: now_() };
  if (req.title !== undefined || !existing) patch.title = required_(text_(req.title, 200), '任务名称');
  if (req.notes !== undefined) patch.notes = text_(req.notes, 2000);
  if (req.dueDate !== undefined) {
    if (req.dueDate && !isDate_(req.dueDate)) throw err_('日期格式不对');
    patch.dueDate = req.dueDate || '';
  }
  if (req.assigneeId !== undefined) patch.assigneeId = req.assigneeId ? (activeIds_([req.assigneeId])[0] || '') : '';
  if (req.status !== undefined || !existing) {
    const st = req.status === undefined ? 'todo' : String(req.status);
    if (TASK_STATUS.indexOf(st) < 0) throw err_('状态不正确');
    patch.status = st;
    patch.completedAt = st === 'done' ? (existing && existing.status === 'done' ? existing.completedAt : now_()) : '';
  }
  const saved = existing
    ? Db.update('Tasks', existing, patch)
    : Db.insert('Tasks', Object.assign({ id: uid_(), projectId: p.id, notes: '', dueDate: '', assigneeId: '', createdBy: me.id, createdAt: now_(), deleted: '' }, patch));
  if (saved.assigneeId && (!existing || existing.assigneeId !== saved.assigneeId)) {
    const who = me.name || me.email;
    notify_([saved.assigneeId], me, 'task',
      bi_('📌 ' + who + ' 把任务「' + saved.title + '」交给你（' + p.title + '）', '📌 ' + who + ' assigned you "' + saved.title + '" (' + p.title + ')'), '/projects/p/' + p.id);
  }
  return pubTask_(saved);
}

function tasksDelete_(req, me) {
  const t = Db.byId('Tasks', req.id);
  if (!t || t.deleted === '1') throw err_('找不到这个任务', 404);
  const p = liveProject_(t.projectId);
  if (!canEditProject_(p, me)) throw err_('只有项目负责人、参与成员或管理员可以修改', 403);
  Db.update('Tasks', t, { deleted: true, updatedAt: now_() });
  return true;
}

/** 新增分类：管理员；修改分类（名称、颜色、排序、阶段）：管理员或这个分类的「管理」等级 */
function sectionsSave_(req, me) {
  const existing = req.id ? liveSection_(req.id) : null;
  if (!existing && me.role !== 'admin') throw err_('只有管理员可以新增分类', 403);
  if (existing) requireLevel_(me, 'section', existing, 'manage');
  const patch = { updatedAt: now_() };
  if (req.name !== undefined || !existing) patch.name = required_(text_(req.name, 60), '项目分类名称');
  if (req.color !== undefined) patch.color = /^#[0-9a-fA-F]{6}$/.test(String(req.color)) ? req.color : '';
  if (req.sort !== undefined) patch.sort = Number(req.sort) || 0;
  if (req.stages !== undefined || !existing) {
    const seen = {};
    const stages = (Array.isArray(req.stages) ? req.stages : DEFAULT_STAGES).map(function (s) {
      const name = text_(s && s.name, 40);
      let id = text_(s && s.id, 20).replace(/[^\w-]/g, '') || ('s' + uid_().slice(0, 6));
      while (seen[id]) id = 's' + uid_().slice(0, 6);
      seen[id] = true;
      return { id: id, name: name };
    }).filter(function (s) { return s.name; });
    if (!stages.length) throw err_('至少要有一个阶段');
    if (stages.length > 12) throw err_('阶段最多 12 个');
    if (existing) {
      // 被拿掉的阶段里如果还有项目，不能拿掉
      const keep = stages.map(function (s) { return s.id; });
      const stuck = Db.live('Projects').some(function (p) { return p.sectionId === existing.id && keep.indexOf(p.stage) < 0; });
      if (stuck) throw err_('要拿掉的阶段里还有项目，请先把项目移到其他阶段');
    }
    patch.stages = stages;
  }
  const saved = existing
    ? Db.update('ProjectSections', existing, patch)
    : Db.insert('ProjectSections', Object.assign({ id: uid_(), color: '', sort: 10, createdBy: me.id, createdAt: now_(), deleted: '' }, patch));
  audit_(me, existing ? 'sections.update' : 'sections.create', saved.name);
  return pubSection_(saved, me);
}

function sectionsDelete_(req, me) {
  if (me.role !== 'admin') throw err_('只有管理员可以删除分类', 403);
  const s = liveSection_(req.id);
  if (Db.live('Projects').some(function (p) { return p.sectionId === s.id; })) throw err_('分类里还有项目，请先删除或移走里面的项目');
  Db.update('ProjectSections', s, { deleted: true, updatedAt: now_() });
  audit_(me, 'sections.delete', s.name);
  return true;
}
