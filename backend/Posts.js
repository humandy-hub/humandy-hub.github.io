const TAG_LABEL = { qa: 'Q&A', sharing: 'Sharing', announcement: 'Announcement' };

function pubPost_(p, withBody) {
  return {
    id: p.id, authorId: p.authorId, tag: p.tag, title: p.title,
    body: withBody ? p.body : String(p.body).slice(0, 240),
    pinned: p.pinned === '1', createdAt: p.createdAt, updatedAt: p.updatedAt,
    lastActivityAt: p.lastActivityAt, commentCount: Number(p.commentCount || 0),
  };
}

function pubComment_(c) {
  return { id: c.id, parentType: c.parentType, parentId: c.parentId, authorId: c.authorId, body: c.body, createdAt: c.createdAt };
}

function postsList_(req, me) {
  let list = Db.live('Posts');
  if (req.tag && req.tag !== 'all') list = list.filter(function (p) { return p.tag === req.tag; });
  list.sort(function (a, b) {
    if (a.pinned !== b.pinned) return a.pinned === '1' ? -1 : 1;
    return a.lastActivityAt < b.lastActivityAt ? 1 : -1;
  });
  const needs = {};
  unreadAnnouncements_(me).forEach(function (p) { needs[p.id] = true; });
  return list.slice(0, 200).map(function (p) {
    const o = pubPost_(p, false);
    if (needs[p.id]) o.needsRead = true;
    return o;
  });
}

function postsGet_(req, me) {
  const p = Db.byId('Posts', req.id);
  if (!p || p.deleted === '1') throw err_('这篇帖子不存在或已删除', 404);
  const comments = Db.live('Comments')
    .filter(function (c) { return c.parentType === 'post' && c.parentId === p.id; })
    .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; })
    .map(pubComment_);
  const post = pubPost_(p, true);
  if (p.tag === 'announcement' && p.authorId) post.reads = postReads_(p, me);
  return { post: post, comments: comments };
}

function postsCreate_(req, me) {
  const tag = POST_TAGS.indexOf(req.tag) >= 0 ? req.tag : 'sharing';
  if (tag === 'announcement' && !canManage_(me)) throw err_('只有管理员和 Core 可以发公告', 403);
  const title = required_(text_(req.title, 150), '标题');
  const body = text_(req.body, APP.TEXT_MAX);
  const t = now_();
  const p = Db.insert('Posts', {
    id: uid_(), authorId: me.id, tag: tag, title: title, body: body, pinned: '',
    createdAt: t, updatedAt: t, lastActivityAt: t, commentCount: 0, deleted: '',
  });
  const link = '/post/' + p.id;
  const who = me.name || me.email;
  if (tag === 'announcement') {
    const all = activeUsers_().map(function (u) { return u.id; });
    const ids = notify_(all, me, 'announcement', bi_('📢 ' + who + ' 发了公告：' + title, '📢 ' + who + ' posted an announcement: ' + title), link);
    emailUsers_(ids, bi_('公告：' + title, 'Announcement: ' + title),
      bi_(who + ' 发了公告：\n\n' + title + '\n\n' + body.slice(0, 1500), who + ' posted an announcement:\n\n' + title + '\n\n' + body.slice(0, 1500)), link);
  } else {
    const ids = notify_(mentions_(title + ' ' + body), me, 'mention', bi_(who + ' 在帖子「' + title + '」提到了你', who + ' mentioned you in "' + title + '"'), link);
    emailUsers_(ids, bi_(who + ' 提到了你', who + ' mentioned you'),
      bi_(who + ' 在帖子「' + title + '」提到了你：\n\n' + body.slice(0, 1000), who + ' mentioned you in "' + title + '":\n\n' + body.slice(0, 1000)), link);
  }
  return pubPost_(p, true);
}

function postsUpdate_(req, me) {
  const p = Db.byId('Posts', req.id);
  if (!p || p.deleted === '1') throw err_('这篇帖子不存在', 404);
  if (p.authorId !== me.id && me.role !== 'admin') throw err_('只能编辑自己的帖子', 403);
  const patch = { updatedAt: now_() };
  if (req.title !== undefined) patch.title = required_(text_(req.title, 150), '标题');
  if (req.body !== undefined) patch.body = text_(req.body, APP.TEXT_MAX);
  if (req.tag !== undefined && POST_TAGS.indexOf(req.tag) >= 0) {
    if (req.tag === 'announcement' && !canManage_(me)) throw err_('只有管理员和 Core 可以发公告', 403);
    patch.tag = req.tag;
  }
  return pubPost_(Db.update('Posts', p, patch), true);
}

function postsDelete_(req, me) {
  const p = Db.byId('Posts', req.id);
  if (!p) throw err_('这篇帖子不存在', 404);
  if (p.authorId !== me.id && me.role !== 'admin') throw err_('只能删除自己的帖子', 403);
  Db.update('Posts', p, { deleted: true, updatedAt: now_() });
  audit_(me, 'posts.delete', p.id + ' ' + p.title);
  return true;
}

function postsPin_(req, me) {
  const p = Db.byId('Posts', req.id);
  if (!p || p.deleted === '1') throw err_('这篇帖子不存在', 404);
  return pubPost_(Db.update('Posts', p, { pinned: !!req.pinned }), true);
}

function commentsCreate_(req, me) {
  if (req.parentType === 'project') return projectCommentCreate_(req, me);
  if (req.parentType !== 'post') throw err_('不支持的留言位置');
  const p = Db.byId('Posts', req.parentId);
  if (!p || p.deleted === '1') throw err_('这篇帖子不存在或已删除', 404);
  const body = required_(text_(req.body, APP.TEXT_MAX), '留言内容');
  const t = now_();
  const c = Db.insert('Comments', { id: uid_(), parentType: 'post', parentId: p.id, authorId: me.id, body: body, createdAt: t, deleted: '' });
  Db.update('Posts', Db.byId('Posts', p.id), { lastActivityAt: t, commentCount: Number(p.commentCount || 0) + 1 });

  const who = me.name || me.email;
  const link = '/post/' + p.id;
  const mentioned = mentions_(body);
  const mailed = notify_(mentioned, me, 'mention', bi_(who + ' 在「' + p.title + '」的留言提到了你', who + ' mentioned you in a comment on "' + p.title + '"'), link);
  emailUsers_(mailed, bi_(who + ' 提到了你', who + ' mentioned you'),
    bi_(who + ' 在「' + p.title + '」留言提到了你：\n\n' + body.slice(0, 1000), who + ' mentioned you in a comment on "' + p.title + '":\n\n' + body.slice(0, 1000)), link);
  // 通知帖子作者和之前留过言的人（被 @ 的人已经通知过，不重复）
  const followers = [p.authorId].concat(Db.live('Comments')
    .filter(function (x) { return x.parentType === 'post' && x.parentId === p.id; })
    .map(function (x) { return x.authorId; }))
    .filter(function (id) { return mentioned.indexOf(id) < 0; });
  notify_(followers, me, 'comment', bi_(who + ' 回复了「' + p.title + '」', who + ' replied to "' + p.title + '"'), link);
  return pubComment_(c);
}

function commentsDelete_(req, me) {
  const c = Db.byId('Comments', req.id);
  if (!c || c.deleted === '1') throw err_('这则留言不存在', 404);
  if (c.authorId !== me.id && me.role !== 'admin') throw err_('只能删除自己的留言', 403);
  Db.update('Comments', c, { deleted: true });
  if (c.parentType !== 'post') return true;
  const p = Db.byId('Posts', c.parentId);
  if (p) Db.update('Posts', p, { commentCount: Math.max(0, Number(p.commentCount || 0) - 1) });
  audit_(me, 'comments.delete', c.id);
  return true;
}

/** 项目里的留言：通知被 @ 的人（加 email），以及项目负责人和参与成员 */
function projectCommentCreate_(req, me) {
  const p = liveProject_(req.parentId);
  if (!canSeeProject_(p, me)) throw err_('你没有权限看这个项目', 403);
  const body = required_(text_(req.body, APP.TEXT_MAX), '留言内容');
  const c = Db.insert('Comments', { id: uid_(), parentType: 'project', parentId: p.id, authorId: me.id, body: body, createdAt: now_(), deleted: '' });
  const who = me.name || me.email;
  const link = '/projects/p/' + p.id;
  const mentioned = mentions_(body);
  const mailed = notify_(mentioned, me, 'mention', bi_(who + ' 在项目「' + p.title + '」提到了你', who + ' mentioned you in the project "' + p.title + '"'), link);
  emailUsers_(mailed, bi_(who + ' 提到了你', who + ' mentioned you'),
    bi_(who + ' 在项目「' + p.title + '」提到了你：\n\n' + body.slice(0, 1000), who + ' mentioned you in the project "' + p.title + '":\n\n' + body.slice(0, 1000)), link);
  const followers = jsonList_(p.members).concat([p.ownerId]).filter(function (id) { return mentioned.indexOf(id) < 0; });
  notify_(followers, me, 'comment', bi_(who + ' 在项目「' + p.title + '」留言', who + ' commented on the project "' + p.title + '"'), link);
  return pubComment_(c);
}
