/**
 * 收件匣：提到我的、我的收藏、公告「我已读」确认；以及全站搜索。
 * 所有结果都照权限过滤：看不到的项目、资料库分类不会出现。
 */

const CONFIRM_DAYS = 30; // 超过这么多天的公告不再要求确认

/* ---------------- 公告已读 ---------------- */

/** 还要这个人确认的公告（新的在前） */
function unreadAnnouncements_(user) {
  const done = {};
  Db.all('PostReads').forEach(function (r) { if (r.userId === user.id) done[r.postId] = true; });
  const since = Date.now() - CONFIRM_DAYS * 864e5;
  return Db.live('Posts')
    .filter(function (p) { return p.tag === 'announcement' && p.authorId && p.authorId !== user.id && !done[p.id] && toMs_(p.createdAt) > since; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
}

/** 帖子页面用：我读了没；管理员 / Core 还看得到谁读了、谁没读 */
function postReads_(p, me) {
  const read = {};
  Db.all('PostReads').forEach(function (r) { if (r.postId === p.id) read[r.userId] = true; });
  const audience = activeUsers_().filter(function (u) { return u.id !== p.authorId; }).map(function (u) { return u.id; });
  const out = {
    mine: p.authorId === me.id || !!read[me.id],
    total: audience.length,
    count: audience.filter(function (id) { return read[id]; }).length,
  };
  if (canManage_(me) || p.authorId === me.id) out.unread = audience.filter(function (id) { return !read[id]; });
  return out;
}

function postsConfirm_(req, me) {
  const p = Db.byId('Posts', req.id);
  if (!p || p.deleted === '1') throw err_('这篇帖子不存在或已删除', 404);
  if (p.tag !== 'announcement') throw err_('只有公告需要确认已读');
  const already = Db.all('PostReads').some(function (r) { return r.postId === p.id && r.userId === me.id; });
  if (!already) Db.insert('PostReads', { id: uid_(), postId: p.id, userId: me.id, createdAt: now_() });
  return true;
}

/* ---------------- 收藏（只有自己看得到） ---------------- */
const BOOKMARK_KINDS = ['post', 'project', 'item'];

function bookmarkKeys_(me) {
  return Db.all('Bookmarks').filter(function (b) { return b.userId === me.id; }).map(function (b) { return b.kind + ':' + b.refId; });
}

/** 收藏的东西现在还在、而且看得到吗？回传显示用的资料，没有就回传 null */
function bookmarkTarget_(kind, refId, me) {
  if (kind === 'post') {
    const p = Db.byId('Posts', refId);
    return p && p.deleted !== '1' ? { title: p.title, link: '/post/' + p.id, sub: p.tag, at: p.createdAt, authorId: p.authorId } : null;
  }
  if (kind === 'project') {
    const p = Db.byId('Projects', refId);
    const s = p && sectionRowOf_(p);
    if (!p || p.deleted === '1' || !s || s.deleted === '1' || !canSeeProject_(p, me)) return null;
    return { title: p.title, link: '/projects/p/' + p.id, sub: s.name, at: p.createdAt, authorId: p.ownerId };
  }
  const i = Db.byId('LibraryItems', refId);
  const f = i && Db.byId('LibraryFolders', i.folderId);
  if (!i || i.deleted === '1' || !f || f.deleted === '1' || !atLeast_(me, 'folder', f, 'view')) return null;
  return { title: i.title, link: '/library/' + f.id + '?item=' + i.id, sub: f.name, at: i.createdAt, authorId: i.uploadedBy };
}

function bookmarksToggle_(req, me) {
  const kind = String(req.kind || '');
  const refId = String(req.refId || '');
  if (BOOKMARK_KINDS.indexOf(kind) < 0) throw err_('这种内容不能收藏');
  const mine = Db.all('Bookmarks').filter(function (b) { return b.userId === me.id && b.kind === kind && b.refId === refId; });
  if (mine.length) {
    Db.removeRows('Bookmarks', mine);
    return { saved: false };
  }
  if (!bookmarkTarget_(kind, refId, me)) throw err_('找不到要收藏的内容', 404);
  Db.insert('Bookmarks', { id: uid_(), userId: me.id, kind: kind, refId: refId, createdAt: now_() });
  return { saved: true };
}

/* ---------------- 收件匣 ---------------- */
function inboxData_(req, me) {
  const byNew = function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; };
  return {
    mentions: Db.all('Notifications')
      .filter(function (n) { return n.userId === me.id && n.type === 'mention'; }).sort(byNew).slice(0, 100)
      .map(function (n) { return { id: n.id, text: me.lang === 'en' && n.textEn ? n.textEn : n.text, link: n.link, read: n.read === '1', createdAt: n.createdAt }; }),
    bookmarks: Db.all('Bookmarks').filter(function (b) { return b.userId === me.id; }).sort(byNew)
      .map(function (b) {
        const x = bookmarkTarget_(b.kind, b.refId, me);
        return x ? Object.assign({ kind: b.kind, refId: b.refId, savedAt: b.createdAt }, x) : null;
      }).filter(Boolean),
    confirm: unreadAnnouncements_(me).map(function (p) { return pubPost_(p, false); }),
  };
}

/* ---------------- 全站搜索 ---------------- */
const SEARCH_MAX = 15; // 每一类最多几笔

function search_(req, me) {
  const q = text_(req.q, 80).toLowerCase();
  const words = q.split(/\s+/).filter(String);
  if (!words.length) throw err_('请输入要找的字');
  const found = { post: [], project: [], task: [], item: [], event: [] };

  /** 每个字都要出现（标题或内文）；标题就有的排前面 */
  const hit = function (title, body) {
    const t = String(title || '').toLowerCase();
    const all = t + '\n' + String(body || '').toLowerCase();
    if (!words.every(function (w) { return all.indexOf(w) >= 0; })) return 0;
    return words.every(function (w) { return t.indexOf(w) >= 0; }) ? 2 : 1;
  };
  const add = function (kind, score, o) { o.kind = kind; o.score = score; found[kind].push(o); };

  // 留言归到它所属的帖子 / 项目
  const comments = {};
  Db.live('Comments').forEach(function (c) {
    const k = c.parentType + ':' + c.parentId;
    (comments[k] = comments[k] || []).push(c.body);
  });

  Db.live('Posts').forEach(function (p) {
    const extra = (comments['post:' + p.id] || []).join('\n');
    const s = hit(p.title, p.body + '\n' + extra);
    if (s) add('post', s, { id: p.id, title: p.title, snippet: snippet_(p.body + '\n' + extra, words), link: '/post/' + p.id, sub: p.tag, by: p.authorId, at: p.lastActivityAt || p.createdAt });
  });

  const secs = {};
  Db.live('ProjectSections').forEach(function (s) { secs[s.id] = s; });
  const projects = {};
  Db.live('Projects').forEach(function (p) {
    if (!secs[p.sectionId] || !canSeeProject_(p, me)) return;
    projects[p.id] = p;
    const extra = [p.client, p.description, p.conclusion].concat(comments['project:' + p.id] || []).filter(String).join('\n');
    const s = hit(p.title, extra);
    if (s) add('project', s, { id: p.id, title: p.title, snippet: snippet_(extra, words), link: '/projects/p/' + p.id, sub: secs[p.sectionId].name, by: p.ownerId, at: p.updatedAt || p.createdAt });
  });
  Db.live('Tasks').forEach(function (t) {
    const p = projects[t.projectId];
    if (!p) return;
    const s = hit(t.title, t.notes);
    if (s) add('task', s, { id: t.id, title: t.title, snippet: snippet_(t.notes, words), link: '/projects/p/' + p.id, sub: p.title, by: t.assigneeId, at: t.updatedAt || t.createdAt, done: t.status === 'done', dueDate: t.dueDate });
  });

  const folders = {};
  Db.live('LibraryFolders').forEach(function (f) { if (atLeast_(me, 'folder', f, 'view')) folders[f.id] = f; });
  Db.live('LibraryItems').forEach(function (i) {
    const f = folders[i.folderId];
    if (!f) return;
    const s = hit(i.title, i.fileName + '\n' + i.description);
    if (s) add('item', s, { id: i.id, title: i.title, snippet: snippet_(i.description, words), link: '/library/' + f.id + '?item=' + i.id, sub: f.name, by: i.uploadedBy, at: i.createdAt });
  });

  // 项目里的文件：跟项目一样的权限
  Db.live('ProjectFiles').forEach(function (f) {
    const p = projects[f.projectId];
    if (!p) return;
    const s = hit(f.name, '');
    if (s) add('item', s, { id: f.id, title: f.name, snippet: '', link: '/projects/p/' + p.id + '?tab=files&f=' + (f.kind === 'folder' ? f.id : f.parentId), sub: p.title, by: f.uploadedBy, at: f.createdAt });
  });

  Db.live('Events').forEach(function (e) {
    const s = hit(e.title, e.location + '\n' + e.description);
    if (s) add('event', s, { id: e.id, title: e.title, snippet: snippet_(e.description, words), link: '/calendar?d=' + ymd_(e.start) + '&all=1', sub: e.type, by: e.createdBy, at: e.start });
  });

  const out = {};
  Object.keys(found).forEach(function (k) {
    out[k] = found[k].sort(function (a, b) { return b.score - a.score || (a.at < b.at ? 1 : -1); }).slice(0, SEARCH_MAX)
      .map(function (o) { delete o.score; return o; });
  });
  return out;
}

/** 内文里第一个找到的字前后各取一段 */
function snippet_(body, words) {
  const s = String(body || '').replace(/\s+/g, ' ').trim();
  const low = s.toLowerCase();
  let at = -1;
  words.forEach(function (w) { const i = low.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; });
  if (at < 0) return s.slice(0, 120);
  const from = Math.max(0, at - 40);
  return (from ? '…' : '') + s.slice(from, from + 140) + (s.length > from + 140 ? '…' : '');
}
