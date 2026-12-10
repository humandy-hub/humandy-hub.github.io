/**
 * 演示模式：在浏览器里模拟后台，让大家在接上 Google 之前先看看界面。
 * 资料只存在这台电脑的浏览器（localStorage），不会连到任何服务器。
 */
import { todayStr, addDays, toIso, ymd } from './util.js';

const KEY = 'ht_demo_db_v1';
let db = null;

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const now = () => new Date().toISOString();
const fail = (error, code = 400) => ({ ok: false, error, code });

function seed() {
  const t = todayStr();
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const users = [
    { id: 'u1', email: 'admin@example.com', name: '管理员', role: 'admin', status: 'active', title: '平台负责人', expertise: '课程规划', avatar: '' },
    { id: 'u2', email: 'amy@example.com', name: 'Amy', role: 'core', status: 'active', title: '讲师主任', expertise: 'AI 行销、内容创作', avatar: '' },
    { id: 'u3', email: 'ben@example.com', name: 'Ben', role: 'member', status: 'active', title: '讲师', expertise: '公开演讲、领导力', avatar: '' },
    { id: 'u4', email: 'chloe@example.com', name: 'Chloe', role: 'member', status: 'active', title: '课程助理', expertise: '活动执行', avatar: '' },
    { id: 'u5', email: 'daniel@example.com', name: 'Daniel', role: 'member', status: 'active', title: '讲师', expertise: '财务管理', avatar: '' },
  ];
  const posts = [
    { id: 'p0', authorId: '', tag: 'announcement', title: '欢迎来到 Humandy Hub：东西该放哪里？', pinned: true, createdAt: ago(200), lastActivityAt: ago(200),
      body: '四句话记住就好：\n\n💬 需要别人回复的 → 讨论区（Q&A / Sharing / Announcement）\n📁 以后要找、要下载的 → 资料库（Handbooks、Meeting Minutes…）\n✅ 要有人负责、有阶段、有结论的 → 项目（第 2 版推出）\n📅 有日期的 → 日历\n\n在帖子或留言里打 @名字 可以提到同事，对方会收到通知。' },
    { id: 'p1', authorId: 'u3', tag: 'qa', title: '下个月的企业内训，投影机要自己带吗？', pinned: false, createdAt: ago(5), lastActivityAt: ago(2),
      body: '客户说场地有投影机，但不确定接口。@Amy 之前去过那里吗？' },
    { id: 'p2', authorId: 'u2', tag: 'sharing', title: '分享：用 AI 快速做课程大纲的提示词', pinned: false, createdAt: ago(26), lastActivityAt: ago(26),
      body: '我最近用这个方法，大纲 10 分钟就出来了：\n1. 先给学员背景\n2. 再给 3 个学习目标\n3. 让 AI 排 6 个单元\n\n有兴趣的可以试试看。' },
    { id: 'p3', authorId: 'u1', tag: 'announcement', title: '12 月起，周会改到星期一早上 10 点', pinned: false, createdAt: ago(50), lastActivityAt: ago(50),
      body: '大家的 Google 日历应该已经收到邀请了。请记得在「日历 → 填我的忙闲」登记出外上课的日子。' },
  ];
  const comments = [
    { id: 'c1', parentType: 'post', parentId: 'p1', authorId: 'u2', body: '有去过，是 HDMI，但线很短，建议带一条 5 米的。', createdAt: ago(2) },
  ];
  const folders = [
    { id: 'f1', name: 'Handbooks', description: '团队手册、SOP、规定', sort: 1, memberUpload: false },
    { id: 'f2', name: 'Meeting Minutes', description: '每周会议记录', sort: 2, memberUpload: true },
    { id: 'f3', name: '教材与模板', description: '课程教材、简报模板', sort: 3, memberUpload: true },
  ];
  const sample = btoa(unescape(encodeURIComponent('这是演示用的文件内容。\n正式版会从公司 Google Drive 下载真正的文件。')));
  const items = [
    { id: 'i1', folderId: 'f1', title: '员工手册 2026', description: '请假、报销、上课注意事项', fileName: '员工手册2026.pdf', mimeType: 'text/plain', size: 842000, url: '', data: sample, uploadedBy: 'u1', createdAt: ago(300) },
    { id: 'i2', folderId: 'f1', title: '讲师出外上课 SOP', description: '', fileName: '讲师SOP.docx', mimeType: 'text/plain', size: 120000, url: '', data: sample, uploadedBy: 'u2', createdAt: ago(150) },
    { id: 'i3', folderId: 'f2', title: '周会记录 · 上星期', description: '行动事项：Ben 跟进企业内训报价', fileName: '周会记录.docx', mimeType: 'text/plain', size: 56000, url: '', data: sample, uploadedBy: 'u4', createdAt: ago(70) },
    { id: 'i4', folderId: 'f3', title: '课程简报模板（Google Slides）', description: '', fileName: '', mimeType: '', size: 0, url: 'https://docs.google.com/presentation/', data: '', uploadedBy: 'u2', createdAt: ago(100) },
  ];
  const events = [
    { id: 'e1', type: 'meeting', title: '每周例会', description: '1. 上周进度\n2. 本周课程安排', location: '公司会议室', link: '', start: toIso(addDays(t, 1), '10:00'), end: toIso(addDays(t, 1), '11:00'), allDay: false, attendees: users.map((u) => u.id), pushToCalendar: true, createdBy: 'u1' },
    { id: 'e2', type: 'class', title: '企业内训：AI 行销入门', description: '', location: '客户公司（吉隆坡）', link: '', start: toIso(addDays(t, 4), '09:00'), end: toIso(addDays(t, 4), '17:00'), allDay: false, attendees: ['u2', 'u3'], pushToCalendar: true, createdBy: 'u2' },
    { id: 'e3', type: 'function', title: '年终聚餐', description: '', location: '待定', link: '', start: addDays(t, 12), end: addDays(t, 12), allDay: true, attendees: users.map((u) => u.id), pushToCalendar: true, createdBy: 'u1' },
    { id: 'e4', type: 'event', title: '公开讲座', description: '', location: '线上', link: 'https://meet.google.com/', start: toIso(addDays(t, 8), '20:00'), end: toIso(addDays(t, 8), '21:30'), allDay: false, attendees: ['u1', 'u2', 'u5'], pushToCalendar: false, createdBy: 'u2' },
  ];
  const availability = [
    { id: 'a1', userId: 'u3', status: 'teaching', part: 'full', note: '槟城上课', start: addDays(t, 2), end: addDays(t, 3) },
    { id: 'a2', userId: 'u4', status: 'off', part: 'full', note: '年假', start: addDays(t, 6), end: addDays(t, 9) },
    { id: 'a3', userId: 'u5', status: 'busy', part: 'pm', note: '下午见客户', start: addDays(t, 1), end: addDays(t, 1) },
  ];
  const notifications = [
    { id: 'n2', userId: 'u1', type: 'mention', text: 'Ben 在项目「ABC 公司 AI 行销内训」提到了你', link: '/projects/p/pr1', read: false, createdAt: ago(20) },
    { id: 'n3', userId: 'u1', type: 'reminder', text: '⏰ 明天有「每周例会」，2 个任务逾期', link: '/projects/mine', read: false, createdAt: ago(4) },
    { id: 'n1', userId: 'u2', type: 'mention', text: 'Ben 在帖子「下个月的企业内训，投影机要自己带吗？」提到了你', link: '/post/p1', read: false, createdAt: ago(5) },
  ];
  const st = (...n) => n.map(([id, name]) => ({ id, name }));
  const sections = [
    { id: 'sec1', name: '企业内训 2026', color: '#a87420', sort: 10, stages: st(['open', '开启'], ['discuss', '讨论'], ['active', '进行中'], ['closed', '结案']) },
    { id: 'sec2', name: '公开课', color: '#2f5d9e', sort: 20, stages: st(['open', '开启'], ['discuss', '讨论'], ['active', '进行中'], ['closed', '结案']) },
    { id: 'sec3', name: '课程开发', color: '#2e7d5b', sort: 30, stages: st(['idea', '构想'], ['draft', '撰写教材'], ['review', '内部试讲'], ['done', '上架']) },
  ];
  const projects = [
    { id: 'pr1', sectionId: 'sec1', title: 'ABC 公司 AI 行销内训', client: 'ABC Sdn Bhd', stage: 'active', ownerId: 'u2', members: ['u3', 'u4'], dueDate: addDays(t, 4), description: '两天课程，30 位学员。', conclusion: '' },
    { id: 'pr2', sectionId: 'sec1', title: 'XYZ 银行领导力工作坊', client: 'XYZ Bank', stage: 'discuss', ownerId: 'u3', members: ['u1'], dueDate: addDays(t, 20), description: '', conclusion: '' },
    { id: 'pr3', sectionId: 'sec1', title: '政府部门 HRDF 课程报价', client: 'Jabatan ABC', stage: 'open', ownerId: 'u1', members: [], dueDate: addDays(t, -2), description: '', conclusion: '' },
    { id: 'pr4', sectionId: 'sec1', title: 'DEF 集团团队建设', client: 'DEF Group', stage: 'closed', ownerId: 'u2', members: ['u5'], dueDate: addDays(t, -15), description: '', conclusion: '学员评分 4.8/5，客户想续约明年。' },
    { id: 'pr5', sectionId: 'sec2', title: '一月公开讲座：AI 工具入门', client: '', stage: 'active', ownerId: 'u2', members: ['u4', 'u5'], dueDate: addDays(t, 8), description: '', conclusion: '' },
    { id: 'pr6', sectionId: 'sec3', title: '新课程：财务报表看懂就好', client: '', stage: 'draft', ownerId: 'u5', members: ['u1'], dueDate: addDays(t, 30), description: '', conclusion: '' },
  ].map((p) => ({ createdBy: p.ownerId, createdAt: ago(240), updatedAt: ago(20), deleted: false, ...p }));
  const tk = (id, projectId, title, assigneeId, dueDate, status) => ({ id, projectId, title, assigneeId, dueDate, status, notes: '', createdBy: 'u1', createdAt: ago(100), updatedAt: ago(10), completedAt: status === 'done' ? ago(10) : '', deleted: false });
  const tasks = [
    tk('t1', 'pr1', '确认场地投影机接口', 'u4', addDays(t, 1), 'doing'), tk('t2', 'pr1', '印讲义 30 份', 'u4', addDays(t, 3), 'todo'),
    tk('t3', 'pr1', '课前问卷发给学员', 'u3', addDays(t, -1), 'todo'), tk('t4', 'pr1', '寄合约给客户', 'u2', addDays(t, -6), 'done'),
    tk('t5', 'pr2', '准备课程大纲给客户', 'u3', addDays(t, 6), 'todo'), tk('t6', 'pr3', '整理 HRDF 文件', 'u1', addDays(t, -2), 'todo'),
    tk('t7', 'pr3', '计算报价', 'u1', addDays(t, 2), 'todo'), tk('t8', 'pr5', '开报名表', 'u4', addDays(t, 0), 'doing'),
    tk('t9', 'pr5', 'FB 宣传帖', 'u5', '', 'todo'), tk('t10', 'pr6', '写第 1–3 单元', 'u5', addDays(t, 14), 'doing'),
  ];
  const pic = (c, text) => 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480"><rect width="640" height="480" fill="${c}"/><circle cx="500" cy="120" r="50" fill="#fff" opacity=".5"/><path d="M0 400l180-160 130 110 120-90 210 160v60H0z" fill="#fff" opacity=".35"/><text x="30" y="60" font-size="34" font-family="sans-serif" fill="#fff">${text}</text></svg>`);
  const pf = (id, parentId, kind, name, o = {}) => ({ id, projectId: 'pr1', parentId, kind, name, mimeType: '', size: 0, url: '', uploadedBy: 'u2', createdAt: ago(30), deleted: false, ...o });
  const photo = (id, parentId, name, c) => { const u = pic(c, name); return pf(id, parentId, 'file', name, { mimeType: 'image/svg+xml', size: 182000, data: u.split(',')[1], thumb: u, uploadedBy: 'u4', createdAt: ago(9) }); };
  const projectFiles = [
    pf('pf1', '', 'folder', '场地照片'), photo('pf2', 'pf1', 'hall-1.jpg', '#6b8e9e'), photo('pf3', 'pf1', 'hall-2.jpg', '#9e7f6b'), photo('pf4', '', 'poster.jpg', '#7a6b9e'),
    pf('pf5', '', 'file', '课程大纲.docx', { mimeType: 'text/plain', size: 48000, data: sample }), pf('pf6', '', 'file', '报价单.pdf', { mimeType: 'text/plain', size: 120000, data: sample, uploadedBy: 'u1' }),
    pf('pf7', '', 'link', '学员名单（Google Sheet）', { url: 'https://docs.google.com/spreadsheets/' }),
  ];
  const y = t.slice(0, 4);
  const sale = (id, date, project, client, amount, shares) => ({ id, date, project, client, amount, shares: shares.map(([userId, a]) => ({ userId, amount: a })), notes: '', createdAt: ago(50), deleted: false });
  const sales = [
    sale('s1', y + '-01-18', '一月公开讲座', '', 6800, [['u2', 3000], ['u5', 2000]]),
    sale('s2', y + '-03-09', 'DEF 集团团队建设', 'DEF Group', 18000, [['u2', 8000], ['u5', 6000], ['u1', 2000]]),
    sale('s3', y + '-05-22', 'GHI 公司销售培训', 'GHI Sdn Bhd', 12500, [['u3', 7000], ['u4', 2500]]),
    sale('s4', y + '-08-14', 'XYZ 银行领导力工作坊（第一期）', 'XYZ Bank', 24000, [['u3', 10000], ['u1', 8000], ['u2', 4000]]),
    sale('s5', y + '-11-05', 'ABC 公司 AI 行销内训（订金）', 'ABC Sdn Bhd', 9000, [['u2', 5000], ['u3', 2000], ['u4', 1000]]),
  ];
  return { users, posts: posts.map((p) => ({ updatedAt: p.createdAt, deleted: false, ...p })), comments, folders, items, events, availability, notifications, sections, projects, tasks, sales, projectFiles, access: [], bookmarks: [], postReads: [], sessions: {} };
}

function load() {
  if (db) return db;
  try { db = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { db = null; }
  if (!db) db = seed();
  // 旧的演示资料没有新功能的资料，补上
  const fresh = seed();
  for (const k of ['sections', 'projects', 'tasks', 'sales', 'access', 'bookmarks', 'postReads', 'projectFiles']) if (!db[k]) db[k] = fresh[k];
  return db;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* 空间不足或被封锁时只存在内存 */ }
}
export function resetDemo() {
  db = seed();
  save();
}
export function demoUsers() {
  return load().users.filter((u) => u.status === 'active');
}

const canManage = (u) => u.role === 'admin' || u.role === 'core';
/* 权限（和后台 Access.js 一样）：none / view / contribute / edit / manage */
const LEVELS = ['none', 'view', 'contribute', 'edit', 'manage'];
const rank = (l) => Math.max(0, LEVELS.indexOf(l));
const defaultLevel = (area, row) => (LEVELS.includes(row.defaultLevel) ? row.defaultLevel : area === 'folder' ? (row.memberUpload ? 'contribute' : 'view') : 'contribute');
function levelOf(me, area, row) {
  if (me.role === 'admin') return 'manage';
  const own = db.access.find((a) => a.userId === me.id && a.area === area && a.areaId === row.id);
  if (own) return own.level;
  const d = defaultLevel(area, row);
  return me.role === 'core' && rank(d) < rank('edit') ? 'edit' : d;
}
const atLeast = (me, area, row, level) => !!row && rank(levelOf(me, area, row)) >= rank(level);
const noLevel = () => fail('你在这个分类没有足够的权限', 403);
const pubPost = (p, full) => {
  const commentCount = db.comments.filter((c) => c.parentId === p.id && !c.deleted).length;
  return { ...p, body: full ? p.body : p.body.slice(0, 240), commentCount };
};
const active = () => db.users.filter((u) => u.status === 'active');
function notify(ids, actor, type, text, link) {
  [...new Set(ids)].filter((id) => id && id !== actor?.id).forEach((userId) => db.notifications.push({ id: uid(), userId, type, text, link, read: false, createdAt: now() }));
}
const mentions = (s) => active().filter((u) => s.includes('@' + u.name)).map((u) => u.id);
const toMs = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00+08:00') : Date.parse(s));
const evEnd = (e) => (e.allDay ? toMs(e.end) + 864e5 : toMs(e.end));

/* 公告已读 / 收藏 / 搜索（规则和后台 Inbox.js 一样） */
const hasRead = (p, u) => db.postReads.some((x) => x.postId === p.id && x.userId === u.id);
const unreadAnn = (u) => db.posts.filter((p) => !p.deleted && p.tag === 'announcement' && p.authorId && p.authorId !== u.id && !hasRead(p, u) && Date.parse(p.createdAt) > Date.now() - 30 * 864e5)
  .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
function readsOf(p, me) {
  const aud = active().filter((u) => u.id !== p.authorId);
  const out = { mine: p.authorId === me.id || hasRead(p, me), total: aud.length, count: aud.filter((u) => hasRead(p, u)).length };
  if (canManage(me) || p.authorId === me.id) out.unread = aud.filter((u) => !hasRead(p, u)).map((u) => u.id);
  return out;
}
function bookmarkTarget(kind, id, me) {
  if (kind === 'post') {
    const p = db.posts.find((x) => x.id === id && !x.deleted);
    return p && { title: p.title, link: '/post/' + p.id, sub: p.tag, at: p.createdAt, authorId: p.authorId };
  }
  if (kind === 'project') {
    const p = db.projects.find((x) => x.id === id && !x.deleted);
    return p && !secOf(p).deleted && canSeeP(p, me) ? { title: p.title, link: '/projects/p/' + p.id, sub: secOf(p).name, at: p.createdAt, authorId: p.ownerId } : null;
  }
  const i = db.items.find((x) => x.id === id && !x.deleted);
  const f = i && db.folders.find((x) => x.id === i.folderId && !x.deleted);
  return f && atLeast(me, 'folder', f, 'view') ? { title: i.title, link: `/library/${f.id}?item=${i.id}`, sub: f.name, at: i.createdAt, authorId: i.uploadedBy } : null;
}
function snippet(body, words) {
  const s = String(body || '').replace(/\s+/g, ' ').trim();
  const at = Math.min(...words.map((w) => s.toLowerCase().indexOf(w)).filter((i) => i >= 0));
  if (!Number.isFinite(at)) return s.slice(0, 120);
  const from = Math.max(0, at - 40);
  return (from ? '…' : '') + s.slice(from, from + 140) + (s.length > from + 140 ? '…' : '');
}

const handlers = {
  'auth.login': (r) => {
    const u = db.users.find((x) => x.id === r.demoUserId && x.status === 'active');
    if (!u) return fail('这个演示身份不存在', 403);
    const token = 'demo-' + uid();
    const expiresAt = new Date(Date.now() + (r.remember ? 5 * 864e5 : 12 * 3600e3)).toISOString();
    db.sessions[token] = { userId: u.id, expiresAt };
    return { token, expiresAt, remember: !!r.remember };
  },
  'auth.logout': (r) => { delete db.sessions[r.token]; return true; },
  'auth.logoutAll': (r, me) => { Object.keys(db.sessions).forEach((k) => db.sessions[k].userId === me.id && delete db.sessions[k]); return true; },
  bootstrap: (r, me) => ({ me, users: db.users, bookmarks: db.bookmarks.filter((b) => b.userId === me.id).map((b) => b.kind + ':' + b.refId), unread: db.notifications.filter((n) => n.userId === me.id && !n.read).length, app: { name: 'Demo', maxUploadMb: 2 } }),
  'users.add': (r, me) => {
    if (me.role !== 'admin') return fail('你没有权限做这件事', 403);
    const email = String(r.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('email 格式不对');
    if (!String(r.name || '').trim()) return fail('请填写名字');
    if (db.users.some((u) => u.email === email)) return fail('这个 email 已经在名单上');
    const u = { id: uid(), email, name: r.name || email.split('@')[0], role: r.role || 'member', status: 'active', title: r.title || '', expertise: '', avatar: '' };
    db.users.push(u);
    return u;
  },
  'users.update': (r, me) => {
    if (me.role !== 'admin') return fail('你没有权限做这件事', 403);
    const u = db.users.find((x) => x.id === r.id);
    if (!u) return fail('找不到这个成员', 404);
    if (u.id === me.id && (r.role && r.role !== 'admin' || r.status === 'inactive')) return fail('不能降级或停用自己');
    if (r.name !== undefined && !String(r.name).trim()) return fail('请填写名字');
    Object.assign(u, r.role ? { role: r.role } : {}, r.status ? { status: r.status } : {}, r.name !== undefined ? { name: String(r.name).trim() } : {});
    if (r.status === 'inactive') Object.keys(db.sessions).forEach((k) => db.sessions[k].userId === u.id && delete db.sessions[k]);
    return u;
  },
  'profile.update': (r, me) => {
    if (r.name === undefined) return Object.assign(db.users.find((u) => u.id === me.id), r.lang ? { lang: r.lang } : {});
    if (!String(r.name || '').trim()) return fail('请填写名字');
    Object.assign(db.users.find((u) => u.id === me.id), { name: r.name.trim(), title: r.title, expertise: r.expertise }, r.digest !== undefined ? { digest: r.digest } : {});
    return db.users.find((u) => u.id === me.id);
  },

  'posts.list': (r, me) => db.posts.filter((p) => !p.deleted && (!r.tag || r.tag === 'all' || p.tag === r.tag))
    .sort((a, b) => (a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : a.lastActivityAt < b.lastActivityAt ? 1 : -1)).map((p) => ({ ...pubPost(p, false), needsRead: unreadAnn(me).some((x) => x.id === p.id) })),
  'posts.get': (r, me) => {
    const p = db.posts.find((x) => x.id === r.id && !x.deleted);
    if (!p) return fail('这篇帖子不存在或已删除', 404);
    return { post: { ...pubPost(p, true), ...(p.tag === 'announcement' && p.authorId ? { reads: readsOf(p, me) } : {}) }, comments: db.comments.filter((c) => c.parentId === p.id && !c.deleted).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)) };
  },
  'posts.create': (r, me) => {
    if (r.tag === 'announcement' && !canManage(me)) return fail('只有管理员和 Core 可以发公告', 403);
    if (!String(r.title || '').trim()) return fail('请填写标题');
    const t = now();
    const p = { id: uid(), authorId: me.id, tag: r.tag, title: r.title.trim(), body: r.body || '', pinned: false, createdAt: t, updatedAt: t, lastActivityAt: t, deleted: false };
    db.posts.push(p);
    if (p.tag === 'announcement') notify(active().map((u) => u.id), me, 'announcement', `📢 ${me.name} 发了公告：${p.title}`, '/post/' + p.id);
    else notify(mentions(p.title + ' ' + p.body), me, 'mention', `${me.name} 在帖子「${p.title}」提到了你`, '/post/' + p.id);
    return pubPost(p, true);
  },
  'posts.update': (r, me) => {
    const p = db.posts.find((x) => x.id === r.id);
    if (p.authorId !== me.id && me.role !== 'admin') return fail('只能编辑自己的帖子', 403);
    Object.assign(p, { title: r.title, body: r.body, tag: r.tag, updatedAt: now() });
    return pubPost(p, true);
  },
  'posts.delete': (r, me) => {
    const p = db.posts.find((x) => x.id === r.id);
    if (p.authorId !== me.id && me.role !== 'admin') return fail('只能删除自己的帖子', 403);
    p.deleted = true;
    return true;
  },
  'posts.pin': (r, me) => {
    if (!canManage(me)) return fail('你没有权限做这件事', 403);
    db.posts.find((x) => x.id === r.id).pinned = !!r.pinned;
    return true;
  },
  'posts.confirm': (r, me) => {
    const p = db.posts.find((x) => x.id === r.id && !x.deleted);
    if (!p) return fail('这篇帖子不存在或已删除', 404);
    if (!hasRead(p, me)) db.postReads.push({ id: uid(), postId: p.id, userId: me.id, createdAt: now() });
    return true;
  },
  'comments.create': (r, me) => {
    if (r.parentType === 'project') {
      const pr = db.projects.find((x) => x.id === r.parentId && !x.deleted);
      if (!pr) return fail('找不到这个项目', 404);
      if (!canSeeP(pr, me)) return fail('你没有权限看这个项目', 403);
      if (!String(r.body || '').trim()) return fail('请填写留言内容');
      const c = { id: uid(), parentType: 'project', parentId: pr.id, authorId: me.id, body: r.body.trim(), createdAt: now() };
      db.comments.push(c);
      notify(mentions(c.body), me, 'mention', `${me.name} 在项目「${pr.title}」提到了你`, '/projects/p/' + pr.id);
      return c;
    }
    const p = db.posts.find((x) => x.id === r.parentId && !x.deleted);
    if (!p) return fail('这篇帖子不存在', 404);
    if (!String(r.body || '').trim()) return fail('请填写留言内容');
    const c = { id: uid(), parentType: 'post', parentId: p.id, authorId: me.id, body: r.body.trim(), createdAt: now() };
    db.comments.push(c);
    p.lastActivityAt = c.createdAt;
    const m = mentions(c.body);
    notify(m, me, 'mention', `${me.name} 在「${p.title}」的留言提到了你`, '/post/' + p.id);
    notify([p.authorId, ...db.comments.filter((x) => x.parentId === p.id).map((x) => x.authorId)].filter((id) => !m.includes(id)), me, 'comment', `${me.name} 回复了「${p.title}」`, '/post/' + p.id);
    return c;
  },
  'comments.delete': (r, me) => {
    const c = db.comments.find((x) => x.id === r.id);
    if (c.authorId !== me.id && me.role !== 'admin') return fail('只能删除自己的留言', 403);
    c.deleted = true;
    return true;
  },

  'library.folders': (r, me) => db.folders.filter((f) => !f.deleted && atLeast(me, 'folder', f, 'view')).sort((a, b) => a.sort - b.sort)
    .map((f) => ({ ...f, defaultLevel: defaultLevel('folder', f), myLevel: levelOf(me, 'folder', f), count: db.items.filter((i) => i.folderId === f.id && !i.deleted).length })),
  'library.items': (r, me) => !atLeast(me, 'folder', db.folders.find((f) => f.id === r.folderId), 'view') ? noLevel() : db.items.filter((i) => i.folderId === r.folderId && !i.deleted).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .map(({ data, ...i }) => ({ ...i, isFile: !!i.fileName })),
  'library.saveFolder': (r, me) => {
    let f = db.folders.find((x) => x.id === r.id && !x.deleted);
    if (r.id && !f) return fail('找不到这个分类', 404);
    if (f ? !atLeast(me, 'folder', f, 'manage') : !canManage(me)) return fail('你没有权限做这件事', 403);
    if (!String(r.name || '').trim()) return fail('请填写分类名称');
    if (!f) db.folders.push((f = { id: uid(), defaultLevel: LEVELS.includes(r.defaultLevel) ? r.defaultLevel : 'view' }));
    else if (me.role === 'admin' && LEVELS.includes(r.defaultLevel)) f.defaultLevel = r.defaultLevel;
    Object.assign(f, { name: r.name.trim(), description: r.description, sort: Number(r.sort || 0) });
    f.memberUpload = rank(defaultLevel('folder', f)) >= rank('contribute');
    return f;
  },
  'library.deleteFolder': (r, me) => {
    if (!canManage(me)) return fail('只有管理员和 Core 可以删除分类', 403);
    if (db.items.some((i) => i.folderId === r.id && !i.deleted)) return fail('分类里还有资料，请先删除或移走里面的资料');
    db.folders.find((x) => x.id === r.id).deleted = true;
    return true;
  },
  'library.upload': (r, me) => {
    const f = db.folders.find((x) => x.id === r.folderId);
    if (!atLeast(me, 'folder', f, 'contribute')) return fail('你在这个分类没有上传的权限', 403);
    const i = { id: uid(), folderId: f.id, title: r.title || r.fileName, description: r.description, fileName: r.fileName, mimeType: r.mimeType, size: Math.round(r.data.length * 0.75), url: '', data: r.data, uploadedBy: me.id, createdAt: now() };
    db.items.push(i);
    notify(active().filter((u) => atLeast(u, 'folder', f, 'view')).map((u) => u.id), me, 'library', `📁 ${me.name} 在「${f.name}」新增了：${i.title}`, '/library/' + f.id);
    return i;
  },
  'library.addLink': (r, me) => {
    const f = db.folders.find((x) => x.id === r.folderId);
    if (!atLeast(me, 'folder', f, 'contribute')) return fail('你在这个分类没有上传的权限', 403);
    if (!/^https?:\/\//i.test(r.url || '')) return fail('链接要以 http:// 或 https:// 开头');
    if (!String(r.title || '').trim()) return fail('请填写标题');
    const i = { id: uid(), folderId: f.id, title: r.title, description: r.description, fileName: '', mimeType: '', size: 0, url: r.url, uploadedBy: me.id, createdAt: now() };
    db.items.push(i);
    return i;
  },
  'library.download': (r, me) => {
    const i = db.items.find((x) => x.id === r.id);
    if (!atLeast(me, 'folder', db.folders.find((f) => f.id === i.folderId), 'view')) return noLevel();
    return { fileName: i.fileName, mimeType: i.mimeType, data: i.data };
  },
  'library.delete': (r, me) => {
    const i = db.items.find((x) => x.id === r.id);
    const f = db.folders.find((x) => x.id === i.folderId);
    const ok = (i.uploadedBy === me.id && atLeast(me, 'folder', f, 'contribute')) || atLeast(me, 'folder', f, 'edit');
    if (!ok) return fail('只能删除自己上传的资料', 403);
    i.deleted = true;
    return true;
  },

  'calendar.data': (r) => {
    const from = toMs(r.from); const to = toMs(r.to);
    return {
      events: db.events.filter((e) => !e.deleted && toMs(e.start) < to && evEnd(e) > from),
      availability: db.availability.filter((a) => !a.deleted && toMs(a.start) < to && toMs(a.end) + 864e5 > from),
    };
  },
  'events.upcoming': (r, me) => db.events.filter((e) => !e.deleted && evEnd(e) > Date.now() && e.attendees.includes(me.id)).sort((a, b) => toMs(a.start) - toMs(b.start)).slice(0, r.limit || 5),
  'events.save': (r, me) => {
    if (!canManage(me)) return fail('你没有权限做这件事', 403);
    if (!String(r.title || '').trim()) return fail('请填写标题');
    const attendees = r.attendees === 'all' ? active().map((u) => u.id) : r.attendees;
    if (!attendees?.length) return fail('请至少选一个人');
    let e = db.events.find((x) => x.id === r.id);
    const isNew = !e;
    if (!e) db.events.push((e = { id: uid(), createdBy: me.id }));
    Object.assign(e, { type: r.type, title: r.title.trim(), description: r.description, location: r.location, link: r.link || (r.addMeet ? 'https://meet.google.com/demo-link' : ''), start: r.start, end: r.end, allDay: !!r.allDay, attendees, pushToCalendar: !!r.pushToCalendar });
    notify(attendees, me, 'event', `📅 ${me.name} ${isNew ? '邀请你参加' : '更新了'}「${e.title}」`, '/calendar?d=' + String(e.start).slice(0, 10));
    return e;
  },
  'events.delete': (r, me) => {
    const e = db.events.find((x) => x.id === r.id);
    e.deleted = true;
    notify(e.attendees, me, 'event', `📅「${e.title}」已取消`, '/calendar');
    return true;
  },
  'availability.save': (r, me) => {
    if (!r.start || !r.end) return fail('请选择日期');
    if (r.end < r.start) return fail('结束日期不能早于开始日期');
    const a = { id: uid(), userId: me.id, status: r.status, part: r.part, note: r.note, start: r.start, end: r.end };
    db.availability.push(a);
    return a;
  },
  'availability.delete': (r, me) => {
    const a = db.availability.find((x) => x.id === r.id);
    if (a.userId !== me.id && me.role !== 'admin') return fail('只能删除自己的忙闲', 403);
    a.deleted = true;
    return true;
  },

  'notifications.list': (r, me) => {
    const mine = db.notifications.filter((n) => n.userId === me.id).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    return { unread: mine.filter((n) => !n.read).length, items: mine.slice(0, 50) };
  },
  'notifications.read': (r, me) => {
    db.notifications.filter((n) => n.userId === me.id && (!r.ids || r.ids.includes(n.id))).forEach((n) => (n.read = true));
    return true;
  },
};

Object.assign(handlers, {
  'bookmarks.toggle': (r, me) => {
    const i = db.bookmarks.findIndex((b) => b.userId === me.id && b.kind === r.kind && b.refId === r.refId);
    if (i >= 0) { db.bookmarks.splice(i, 1); return { saved: false }; }
    if (!bookmarkTarget(r.kind, r.refId, me)) return fail('找不到要收藏的内容', 404);
    db.bookmarks.push({ id: uid(), userId: me.id, kind: r.kind, refId: r.refId, createdAt: now() });
    return { saved: true };
  },
  'inbox.data': (r, me) => {
    const byNew = (a, b) => (a.createdAt < b.createdAt ? 1 : -1);
    return {
      mentions: db.notifications.filter((n) => n.userId === me.id && n.type === 'mention').sort(byNew),
      bookmarks: db.bookmarks.filter((b) => b.userId === me.id).sort(byNew).map((b) => {
        const x = bookmarkTarget(b.kind, b.refId, me);
        return x && { kind: b.kind, refId: b.refId, savedAt: b.createdAt, ...x };
      }).filter(Boolean),
      confirm: unreadAnn(me).map((p) => pubPost(p, false)),
    };
  },
  search: (r, me) => {
    const words = String(r.q || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return fail('请输入要找的字');
    const found = { post: [], project: [], task: [], item: [], event: [] };
    const add = (kind, title, body, o) => {
      const tl = title.toLowerCase();
      if (!words.every((w) => (tl + '\n' + (body || '').toLowerCase()).includes(w))) return;
      found[kind].push({ kind, title, snippet: snippet(body, words), s: words.every((w) => tl.includes(w)) ? 2 : 1, ...o });
    };
    const cm = (type, id) => db.comments.filter((c) => c.parentType === type && c.parentId === id && !c.deleted).map((c) => c.body).join('\n');
    db.posts.filter((p) => !p.deleted).forEach((p) => add('post', p.title, p.body + '\n' + cm('post', p.id), { id: p.id, link: '/post/' + p.id, sub: p.tag, by: p.authorId, at: p.lastActivityAt }));
    const vis = db.projects.filter((p) => !p.deleted && !secOf(p)?.deleted && canSeeP(p, me));
    vis.forEach((p) => add('project', p.title, [p.client, p.description, p.conclusion, cm('project', p.id)].filter(Boolean).join('\n'), { id: p.id, link: '/projects/p/' + p.id, sub: secOf(p).name, by: p.ownerId, at: p.updatedAt }));
    db.tasks.filter((x) => !x.deleted).forEach((x) => {
      const p = vis.find((y) => y.id === x.projectId);
      if (p) add('task', x.title, x.notes, { id: x.id, link: '/projects/p/' + p.id, sub: p.title, by: x.assigneeId, at: x.updatedAt, done: x.status === 'done', dueDate: x.dueDate });
    });
    db.items.filter((i) => !i.deleted).forEach((i) => {
      const f = db.folders.find((x) => x.id === i.folderId && !x.deleted);
      if (f && atLeast(me, 'folder', f, 'view')) add('item', i.title, i.fileName + ' ' + (i.description || ''), { id: i.id, link: `/library/${f.id}?item=${i.id}`, sub: f.name, by: i.uploadedBy, at: i.createdAt });
    });
    vis.forEach((p) => liveFiles(p.id).forEach((f) => add('item', f.name, '', { id: f.id, link: `/projects/p/${p.id}?tab=files&f=${f.kind === 'folder' ? f.id : f.parentId}`, sub: p.title, by: f.uploadedBy, at: f.createdAt })));
    db.events.filter((e) => !e.deleted).forEach((e) => add('event', e.title, e.location + ' ' + e.description, { id: e.id, link: '/calendar?d=' + ymd(e.start) + '&all=1', sub: e.type, by: e.createdBy, at: e.start }));
    for (const k of Object.keys(found)) found[k].sort((a, b) => b.s - a.s || (a.at < b.at ? 1 : -1)).splice(15);
    return found;
  },
});

/* ---------- 项目 ---------- */
const liveSecs = () => db.sections.filter((x) => !x.deleted);
const named = (p, me) => p.ownerId === me.id || p.createdBy === me.id || p.members.includes(me.id);
const secOf = (p) => db.sections.find((x) => x.id === p.sectionId);
const assigned = (p, me) => db.tasks.some((x) => x.projectId === p.id && !x.deleted && x.assigneeId === me.id);
const canSeeP = (p, me) => atLeast(me, 'section', secOf(p), 'view') || named(p, me) || assigned(p, me);
const canEditP = (p, me) => atLeast(me, 'section', secOf(p), 'edit') || named(p, me);
const canUploadP = (p, me) => canEditP(p, me) || assigned(p, me);
const liveFiles = (pid) => db.projectFiles.filter((f) => f.projectId === pid && !f.deleted);
const pubFile = ({ data, thumb, ...f }, p, me) => ({ ...f, canEdit: canEditP(p, me) || (f.uploadedBy === me.id && canUploadP(p, me)) });
const fileProject = (id) => db.projects.find((x) => x.id === id && !x.deleted);
const filesUnder = (f) => liveFiles(f.projectId).filter((x) => x.parentId === f.id).flatMap((x) => [x, ...filesUnder(x)]);
/** 看得到 / 可以上传才往下做 */
const withFile = (need, fn) => (r, me) => {
  const f = r.id && db.projectFiles.find((x) => x.id === r.id && !x.deleted);
  const p = fileProject(f ? f.projectId : r.projectId);
  if (!p || (r.id && !f)) return fail('找不到这个文件', 404);
  if (!canSeeP(p, me)) return fail('你没有权限看这个项目', 403);
  if (need === 'upload' && !canUploadP(p, me)) return fail('你在这个项目没有上传的权限', 403);
  if (need === 'edit' && !pubFile(f, p, me).canEdit) return fail('只能改自己上传的文件', 403);
  return fn(r, me, p, f);
};
const newFile = (p, me, o) => {
  const f = { id: uid(), projectId: p.id, parentId: '', kind: 'file', name: '', mimeType: '', size: 0, url: '', uploadedBy: me.id, createdAt: now(), deleted: false, ...o };
  db.projectFiles.push(f);
  return pubFile(f, p, me);
};
const canDeleteP = (p, me) => atLeast(me, 'section', secOf(p), 'edit') || p.ownerId === me.id || p.createdBy === me.id;
const pubSec = (s, me) => ({ ...s, defaultLevel: defaultLevel('section', s), myLevel: levelOf(me, 'section', s) });
Object.assign(handlers, {
  'projects.overview': (r, me) => {
    const all = liveSecs().sort((a, b) => a.sort - b.sort);
    const ok = new Set(all.map((x) => x.id));
    const vis = db.projects.filter((p) => !p.deleted && ok.has(p.sectionId) && canSeeP(p, me));
    const withP = new Set(vis.map((p) => p.sectionId));
    const secs = all.filter((s) => atLeast(me, 'section', s, 'view') || withP.has(s.id)).map((s) => pubSec(s, me));
    const projects = vis.map((p) => ({ ...p, canEdit: canEditP(p, me), commentCount: db.comments.filter((c) => c.parentType === 'project' && c.parentId === p.id && !c.deleted).length, fileCount: liveFiles(p.id).filter((f) => f.kind !== 'folder').length }));
    const okP = new Set(projects.map((p) => p.id));
    return { sections: secs, projects, tasks: db.tasks.filter((x) => !x.deleted && okP.has(x.projectId)) };
  },
  'projects.get': (r, me) => {
    const p = db.projects.find((x) => x.id === r.id && !x.deleted);
    if (!p) return fail('找不到这个项目', 404);
    if (!canSeeP(p, me)) return fail('你没有权限看这个项目', 403);
    return {
      project: { ...p, canEdit: canEditP(p, me), canDelete: canDeleteP(p, me), canUpload: canUploadP(p, me) }, section: pubSec(secOf(p), me),
      tasks: db.tasks.filter((x) => x.projectId === p.id && !x.deleted),
      comments: db.comments.filter((c) => c.parentType === 'project' && c.parentId === p.id && !c.deleted),
      files: liveFiles(p.id).map((f) => pubFile(f, p, me)),
    };
  },
  'files.list': withFile('', (r, me, p) => ({ files: liveFiles(p.id).map((f) => pubFile(f, p, me)), thumbs: Object.fromEntries(liveFiles(p.id).filter((f) => f.thumb).map((f) => [f.id, f.thumb])), canUpload: canUploadP(p, me) })),
  'files.upload': withFile('upload', (r, me, p) => newFile(p, me, { parentId: r.parentId || '', name: r.fileName, mimeType: r.mimeType, size: Math.round(r.data.length * 0.75), data: r.data, thumb: r.thumb || '' })),
  'files.download': withFile('', (r, me, p, f) => ({ fileName: f.name, mimeType: f.mimeType, data: f.data })),
  'files.folder': withFile('upload', (r, me, p) => {
    const name = String(r.name || '').trim();
    const same = liveFiles(p.id).find((f) => f.kind === 'folder' && f.parentId === (r.parentId || '') && f.name.toLowerCase() === name.toLowerCase());
    return same ? pubFile(same, p, me) : newFile(p, me, { kind: 'folder', parentId: r.parentId || '', name });
  }),
  'files.link': withFile('upload', (r, me, p) => (/^https?:\/\//i.test(r.url || '') ? newFile(p, me, { kind: 'link', parentId: r.parentId || '', name: r.name, url: r.url }) : fail('链接要以 http:// 或 https:// 开头'))),
  'files.update': withFile('edit', (r, me, p, f) => {
    if (r.parentId && f.kind === 'folder' && (r.parentId === f.id || filesUnder(f).some((x) => x.id === r.parentId))) return fail('不能把文件夹移进它自己里面');
    if (r.name !== undefined) f.name = r.name;
    if (r.parentId !== undefined) f.parentId = r.parentId;
    return pubFile(f, p, me);
  }),
  'files.delete': withFile('edit', (r, me, p, f) => { const list = [f, ...filesUnder(f)]; list.forEach((x) => { x.deleted = true; }); return { count: list.length }; }),
  'files.announce': withFile('upload', (r, me, p) => { notify([p.ownerId, ...p.members], me, 'project', `📎 ${me.name} 在项目「${p.title}」上传了 ${r.count} 个文件`, `/projects/p/${p.id}?tab=files`); return true; }),
  'projects.save': (r, me) => {
    const ex = r.id && db.projects.find((x) => x.id === r.id && !x.deleted);
    if (r.id && !ex) return fail('找不到这个项目', 404);
    if (ex && !canEditP(ex, me)) return fail('只有项目负责人、参与成员或管理员可以修改', 403);
    const sec = db.sections.find((x) => x.id === (r.sectionId || ex?.sectionId) && !x.deleted);
    if (!sec) return fail('请选择分类');
    if ((!ex || sec.id !== ex.sectionId) && !atLeast(me, 'section', sec, 'contribute')) return noLevel();
    if (!ex && !String(r.title || '').trim()) return fail('请填写项目名称');
    const p = ex || { id: uid(), createdBy: me.id, createdAt: now(), members: [], ownerId: me.id, stage: sec.stages[0].id, deleted: false };
    for (const k of ['sectionId', 'stage', 'title', 'client', 'dueDate', 'ownerId', 'members', 'description', 'conclusion']) if (r[k] !== undefined) p[k] = r[k];
    if (!sec.stages.some((x) => x.id === p.stage)) p.stage = sec.stages[0].id;
    p.updatedAt = now();
    if (!ex) db.projects.push(p);
    return p;
  },
  'projects.delete': (r, me) => {
    const p = db.projects.find((x) => x.id === r.id);
    if (!canDeleteP(p, me)) return fail('你没有权限做这件事', 403);
    p.deleted = true;
    return true;
  },
  'tasks.save': (r, me) => {
    const ex = r.id && db.tasks.find((x) => x.id === r.id && !x.deleted);
    if (!ex && !String(r.title || '').trim()) return fail('请填写任务名称');
    const x = ex || { id: uid(), projectId: r.projectId, createdBy: me.id, createdAt: now(), status: 'todo', notes: '', dueDate: '', assigneeId: '', deleted: false };
    for (const k of ['title', 'notes', 'assigneeId', 'dueDate', 'status']) if (r[k] !== undefined) x[k] = r[k];
    x.completedAt = x.status === 'done' ? (x.completedAt || now()) : '';
    x.updatedAt = now();
    if (!ex) db.tasks.push(x);
    if (x.assigneeId && (!ex || r.assigneeId !== undefined)) notify([x.assigneeId], me, 'task', `📌 ${me.name} 把任务「${x.title}」交给你`, '/projects/p/' + x.projectId);
    return x;
  },
  'tasks.delete': (r) => { db.tasks.find((x) => x.id === r.id).deleted = true; return true; },
  'sections.save': (r, me) => {
    const ex = r.id && db.sections.find((x) => x.id === r.id);
    if (ex ? !atLeast(me, 'section', ex, 'manage') : me.role !== 'admin') return fail(ex ? '你没有权限做这件事' : '只有管理员可以新增分类', 403);
    const s = ex || { id: uid(), deleted: false };
    s.name = r.name; s.color = r.color; s.sort = r.sort;
    s.stages = r.stages.map((x) => ({ id: x.id || 's' + uid().slice(0, 5), name: x.name }));
    if (!ex) db.sections.push(s);
    return s;
  },
  'sections.delete': (r, me) => {
    if (me.role !== 'admin') return fail('只有管理员可以删除分类', 403);
    if (db.projects.some((p) => p.sectionId === r.id && !p.deleted)) return fail('分类里还有项目，请先删除或移走里面的项目');
    db.sections.find((x) => x.id === r.id).deleted = true;
    return true;
  },
  /* ---------- 权限表（只有管理员） ---------- */
  'access.matrix': (r, me) => {
    if (me.role !== 'admin') return fail('你没有权限做这件事', 403);
    const sort = (a, b) => a.sort - b.sort;
    return {
      levels: LEVELS,
      sections: liveSecs().sort(sort).map((s) => ({ id: s.id, name: s.name, color: s.color, defaultLevel: defaultLevel('section', s) })),
      folders: db.folders.filter((f) => !f.deleted).sort(sort).map((f) => ({ id: f.id, name: f.name, defaultLevel: defaultLevel('folder', f) })),
      grants: db.access.map(({ userId, area, areaId, level }) => ({ userId, area, areaId, level })),
    };
  },
  'access.set': (r, me) => {
    if (me.role !== 'admin') return fail('你没有权限做这件事', 403);
    if (!['section', 'folder'].includes(r.area)) return fail('权限种类不正确');
    if (r.level && !LEVELS.includes(r.level)) return fail('权限等级不正确');
    db.access = db.access.filter((a) => !(a.userId === r.userId && a.area === r.area && a.areaId === r.areaId));
    if (r.level) db.access.push({ id: uid(), userId: r.userId, area: r.area, areaId: r.areaId, level: r.level, updatedBy: me.id, updatedAt: now() });
    return true;
  },
  'access.setDefault': (r, me) => {
    if (me.role !== 'admin') return fail('你没有权限做这件事', 403);
    if (!LEVELS.includes(r.level)) return fail('权限等级不正确');
    const row = (r.area === 'section' ? db.sections : db.folders).find((x) => x.id === r.areaId && !x.deleted);
    if (!row) return fail('找不到这个分类', 404);
    row.defaultLevel = r.level;
    if (r.area === 'folder') row.memberUpload = rank(r.level) >= rank('contribute');
    return true;
  },
  /* ---------- 业绩（和后台一样的隐私规则） ---------- */
  'sales.list': (r, me) => {
    const admin = me.role === 'admin';
    const live = db.sales.filter((x) => !x.deleted);
    const years = [...new Set(live.map((x) => x.date.slice(0, 4)))].sort().reverse();
    const records = live.filter((x) => !r.year || x.date.startsWith(r.year)).sort((a, b) => (a.date < b.date ? 1 : -1)).flatMap((x) => {
      const mine = x.shares.filter((s) => s.userId === me.id).reduce((a, s) => a + s.amount, 0);
      const base = { id: x.id, date: x.date, project: x.project, client: x.client, amount: x.amount, myShare: mine, participants: x.shares.length };
      if (admin) return [{ ...base, shares: x.shares, notes: x.notes }];
      return x.shares.some((s) => s.userId === me.id) ? [base] : [];
    });
    return { admin, records, years };
  },
  'sales.save': (r, me) => {
    if (me.role !== 'admin') return fail('你没有权限做这件事', 403);
    const amount = Number(r.amount);
    if (!(amount >= 0)) return fail('金额不正确');
    const total = r.shares.reduce((a, s) => a + s.amount, 0);
    if (total - amount > 0.005) return fail('分配的金额加起来超过项目总额');
    const ex = r.id && db.sales.find((x) => x.id === r.id);
    const x = ex || { id: uid(), createdAt: now(), deleted: false };
    Object.assign(x, { date: r.date, project: r.project, client: r.client, amount, shares: r.shares, notes: r.notes });
    if (!ex) db.sales.push(x);
    return { id: x.id };
  },
  'sales.delete': (r, me) => { db.sales.find((x) => x.id === r.id).deleted = true; return true; },
});

export async function mockCall(body) {
  load();
  await new Promise((r) => setTimeout(r, 120)); // 模拟网络
  const h = handlers[body.action];
  if (!h) return fail('未知的操作：' + body.action);
  let me = null;
  if (!['auth.login', 'auth.logout'].includes(body.action)) {
    const s = db.sessions[body.token];
    if (!s || Date.parse(s.expiresAt) < Date.now()) return fail('登录已过期，请重新登录', 401);
    me = db.users.find((u) => u.id === s.userId && u.status === 'active');
    if (!me) return fail('账号已停用', 401);
  }
  try {
    const out = h(body, me);
    save();
    return out && out.ok === false ? out : { ok: true, data: out };
  } catch (e) {
    return fail('演示模式出错：' + e.message, 500);
  }
}
