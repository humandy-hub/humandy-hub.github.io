import { call } from '../api.js';
import { state, user, userName, activeUsers, isAdmin } from '../store.js';
import { $, esc, avatar, fmt, ymd, todayStr, addDays, weekdayIdx, renderBody, modal, confirmBox, toast, attachMentions, ago } from '../util.js';
import { tSys, t, LOCALE } from '../i18n.js';
import { icon } from '../icons.js';
import { rank } from './access.js';
import { saveBtn, bindSaveBtns } from '../bookmarks.js';
import { donut, hbars, columns, bindTips } from '../charts.js';
import { renderFiles, recentFiles, fillThumbs } from './project-files.js';

/* 项目管理：概览 / 我的任务 / 全部任务 / 各分类看板 / 项目详情 / 管理分类 */

const STATUS = () => ({ todo: t('待办'), doing: t('进行中'), done: t('完成') });
const COLORS = ['#a87420', '#2f5d9e', '#2e7d5b', '#8a3b5c', '#5b4a9e', '#b4532a', '#3f6f78', '#6b6f76'];
let D = null; // projects.overview 的结果

let P = null; // 正在看的项目 { id, at, d, thumbs }：切换分页不用重新下载

async function load() {
  P = null;
  D = await call('projects.overview');
  return D;
}
const sectionOf = (id) => D.sections.find((s) => s.id === id);
const projectOf = (id) => D.projects.find((p) => p.id === id);
const stageName = (sec, id) => tSys(sec?.stages.find((s) => s.id === id)?.name || id || '');
const isClosed = (p) => { const s = sectionOf(p.sectionId); return s && s.stages.length > 1 && p.stage === s.stages[s.stages.length - 1].id; };
const tasksOf = (pid) => D.tasks.filter((x) => x.projectId === pid);
const overdue = (d, done) => d && !done && d < todayStr();
/* 权限（后台给的 myLevel）：none / view / contribute / edit / manage */
const can = (s, level) => !!s && rank(s.myLevel || 'none') >= rank(level);
const creatable = () => D.sections.filter((s) => can(s, 'contribute'));
const canTask = (x) => projectOf(x.projectId)?.canEdit || x.assigneeId === state.me.id;

function dueText(d, done) {
  if (!d) return '';
  return `<span class="due ${overdue(d, done) ? 'late' : ''}">${icon('clock', 13)} ${esc(fmt.short(d))}</span>`;
}

function progress(pid) {
  const ts = tasksOf(pid);
  const done = ts.filter((x) => x.status === 'done').length;
  return { done, total: ts.length, pct: ts.length ? Math.round((done / ts.length) * 100) : 0 };
}

/* ---------------- 外框（左边选单） ---------------- */
function shell(active, inner) {
  const counts = {};
  D.projects.forEach((p) => { counts[p.sectionId] = (counts[p.sectionId] || 0) + 1; });
  const mine = D.tasks.filter((x) => x.assigneeId === state.me.id && x.status !== 'done').length;
  const link = (key, href, ic, label, extra = '') => `<a class="pm-link ${active === key ? 'active' : ''}" href="${href}">${icon(ic, 16)}<span>${label}</span>${extra}</a>`;
  return `
    <div class="pm">
      <aside class="pm-side">
        ${creatable().length || isAdmin() ? `<button class="btn btn-primary btn-block" id="pm-new">${icon('plus', 16)} ${t('新项目')}</button>` : ''}
        <nav>
          ${link('dash', '#/projects', 'grid', t('概览'))}
          ${link('mine', '#/projects/mine', 'user', t('我的任务'), mine ? `<em>${mine}</em>` : '')}
          ${link('all', '#/projects/all', 'folder', t('所有项目'))}
          ${link('tasks', '#/projects/tasks', 'list', t('全部任务'))}
        </nav>
        <div class="pm-label">${t('分类')}</div>
        <nav>
          ${D.sections.map((s) => `<a class="pm-link ${active === 's:' + s.id ? 'active' : ''}" href="#/projects/s/${s.id}"><i class="sw" style="background:${esc(s.color || '#6b6f76')}"></i><span>${esc(s.name)}</span><small>${counts[s.id] || 0}</small></a>`).join('') || `<p class="muted small pm-empty">${t('还没有分类')}</p>`}
        </nav>
        ${isAdmin() ? `<div class="pm-label">${t('管理员')}</div><nav>${link('sections', '#/projects/sections', 'settings', t('管理分类'))}</nav>` : ''}
      </aside>
      <section class="pm-main">${inner}</section>
    </div>`;
}

function bindShell(sectionId) {
  $('#pm-new')?.addEventListener('click', () => {
    if (!creatable().length) return toast(isAdmin() ? t('请先建立一个分类') : t('还没有分类，请联系管理员建立'), 'error');
    projectForm(null, can(sectionOf(sectionId), 'contribute') ? sectionId : undefined);
  });
}

/* ---------------- 概览（仪表板） ---------------- */
/** 项目健康度：自动算的，不用人填 */
function health(p) {
  if (isClosed(p)) return { key: 'done', label: t('已结案'), ic: 'check', why: '' };
  const today = todayStr();
  const ts = tasksOf(p.id);
  const open = ts.filter((x) => x.status !== 'done');
  const late = open.filter((x) => overdue(x.dueDate)).length;
  if (p.dueDate && p.dueDate < today) return { key: 'late', label: t('逾期'), ic: 'alert', why: t('过了截止日 {d}', { d: fmt.short(p.dueDate) }) };
  if (late) return { key: 'risk', label: t('要注意'), ic: 'flag', why: t('{n} 个任务逾期', { n: late }) };
  if (p.dueDate && p.dueDate <= addDays(today, 3) && open.length) return { key: 'risk', label: t('要注意'), ic: 'flag', why: t('快到截止日，还有 {n} 个任务', { n: open.length }) };
  return { key: 'ok', label: t('正常'), ic: 'check', why: '' };
}
const HEALTH_RANK = { late: 0, risk: 1, ok: 2, done: 3 };
const healthPill = (h) => `<span class="hp hp-${h.key}" title="${esc(h.why)}">${icon(h.ic, 13)} ${h.label}</span>`;

/** 项目清单（健康度、进度、负责人），整列可以点 */
function portfolio(list) {
  return `<table class="tbl portfolio"><thead><tr><th>${t('项目')}</th><th>${t('状况')}</th><th>${t('进度')}</th><th>${t('阶段')}</th><th>${t('负责人')}</th><th>${t('截止日')}</th></tr></thead><tbody>
    ${list.map((p) => { const sec = sectionOf(p.sectionId); const pr = progress(p.id); const h = health(p); return `<tr class="row-link" data-href="#/projects/p/${p.id}">
      <td><a href="#/projects/p/${p.id}"><i class="sw" style="background:${esc(sec?.color || '#6b6f76')}"></i> <b>${esc(p.title)}</b></a><div class="small muted">${esc([p.client, sec?.name].filter(Boolean).join(' · '))}${p.fileCount ? ` · ${icon('clip', 12)} ${p.fileCount}` : ''}${p.commentCount ? ` · ${icon('comment', 12)} ${p.commentCount}` : ''}</div></td>
      <td>${healthPill(h)}${h.why ? `<div class="small muted">${esc(h.why)}</div>` : ''}</td>
      <td>${pr.total ? `<span class="pg"><span class="kc-progress"><span style="width:${pr.pct}%"></span></span><small>${pr.done}/${pr.total}</small></span>` : '<span class="muted">—</span>'}</td>
      <td><span class="pill">${esc(stageName(sec, p.stage))}</span></td>
      <td class="nowrap"><span class="person">${avatar(user(p.ownerId), 22)} ${esc(userName(p.ownerId))}</span></td>
      <td>${dueText(p.dueDate, isClosed(p)) || '<span class="muted">—</span>'}</td></tr>`; }).join('') || `<tr><td colspan="6" class="empty small">${t('没有项目')}</td></tr>`}
  </tbody></table>`;
}
function bindRowLinks(root) {
  root.querySelectorAll('tr[data-href]').forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('a,button')) location.hash = tr.dataset.href; }));
}

/** 任务状态圆环 */
function statusDonut(tasks, href) {
  const S = STATUS();
  const n = (st) => tasks.filter((x) => x.status === st).length;
  const done = n('done');
  return donut([
    { label: S.done, n: done, cls: 'c-done', href: href('done') },
    { label: S.doing, n: n('doing'), cls: 'c-doing', href: href('doing') },
    { label: S.todo, n: n('todo'), cls: 'c-todo', href: href('todo') },
  ], tasks.length ? Math.round((done / tasks.length) * 100) + '%' : '—', t('已完成'));
}

/** 每个人手上还没完成的任务（没逾期 / 逾期） */
function workload(tasks, href) {
  const open = tasks.filter((x) => x.status !== 'done');
  const ids = [...new Set(open.map((x) => x.assigneeId || 'none'))];
  const rows = ids.map((id) => {
    const mine = open.filter((x) => (x.assigneeId || 'none') === id);
    const late = mine.filter((x) => overdue(x.dueDate)).length;
    const u = user(id);
    const name = id === 'none' ? t('未指派') : userName(id);
    return { n: mine.length, label: name, href: href(id), head: `${u ? avatar(u, 22) : `<span class="avatar-empty">${icon('user', 12)}</span>`}<span>${esc(name)}</span>`, parts: [{ n: mine.length - late, cls: 'c-doing', label: t('还没到期') }, { n: late, cls: 'c-late', label: t('逾期') }] };
  }).sort((x, y) => y.n - x.n).slice(0, 10);
  if (!rows.length) return `<p class="muted small">${t('没有未完成的任务')}</p>`;
  return `${hbars(rows)}<div class="legend chart-legend"><span><i class="c-doing"></i>${t('还没到期')}</span><span><i class="c-late"></i>${t('逾期')}</span></div>`;
}

const doneDay = (x) => (x.status === 'done' && x.completedAt ? ymd(x.completedAt) : '');

export async function dashboard() {
  await load();
  const me = state.me.id;
  const today = todayStr();
  const week = addDays(today, 7);
  const openProjects = D.projects.filter((p) => !isClosed(p));
  const live = new Set(openProjects.map((p) => p.id));
  const tasks = D.tasks.filter((x) => live.has(x.projectId)); // 已结案的项目不算进图表
  const myOpen = D.tasks.filter((x) => x.assigneeId === me && x.status !== 'done');
  const late = D.tasks.filter((x) => overdue(x.dueDate, x.status === 'done'));
  const soon = D.tasks.filter((x) => x.status !== 'done' && x.dueDate && x.dueDate >= today && x.dueDate <= week);
  const stat = (n, label, sub, href, cls = '') => `<a class="stat stat-link ${cls}" href="${href}"><div class="stat-n">${n}</div><div class="stat-l">${label}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}<span class="stat-go">${t('查看')} →</span></a>`;
  const myList = myOpen.sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1).slice(0, 6);
  const ranked = openProjects.slice().sort((a, b) => HEALTH_RANK[health(a).key] - HEALTH_RANK[health(b).key] || ((a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1));
  // 最近 8 个星期完成的任务（星期一开始）
  const monday = addDays(today, -weekdayIdx(today));
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const from = addDays(monday, (i - 7) * 7);
    const to = addDays(from, 6);
    return { label: i === 7 ? t('本周') : `${Number(from.slice(8))}/${Number(from.slice(5, 7))}`, tip: `${fmt.short(from)} – ${fmt.short(to)}`, n: D.tasks.filter((x) => { const d = doneDay(x); return d >= from && d <= to; }).length, href: `#/projects/tasks?view=list&dw=${from}` };
  });
  $('#view').innerHTML = shell('dash', `
    <div class="page-head"><div><div class="eyebrow">${t('项目')}</div><h1>${t('概览')}</h1></div></div>
    <div class="stats">
      ${stat(openProjects.length, t('进行中的项目'), t('共 {n} 个项目', { n: D.projects.length }), '#/projects/all')}
      ${stat(myOpen.length, t('我的待办任务'), '', '#/projects/mine')}
      ${stat(late.length, t('逾期任务'), '', '#/projects/tasks?due=late&view=list', late.length ? 'warn' : '')}
      ${stat(soon.length, t('7 天内到期'), '', '#/projects/tasks?due=week&view=list')}
    </div>
    <div class="card table-wrap">
      <div class="card-head pad-head"><h3>${t('项目状况')}</h3><a href="#/projects/all" class="link-btn small">${t('全部')} →</a></div>
      ${portfolio(ranked.slice(0, 8))}
    </div>
    <div class="dash-grid">
      <div class="card pad">
        <div class="card-head"><h3>${t('任务状态')}</h3><small class="muted">${t('进行中的项目')}</small></div>
        ${tasks.length ? statusDonut(tasks, (st) => `#/projects/tasks?view=list&st=${st}&op=1`) : `<p class="muted small">${t('还没有任务')}</p>`}
      </div>
      <div class="card pad">
        <div class="card-head"><h3>${t('成员工作量')}</h3><small class="muted">${t('未完成的任务')}</small></div>
        ${workload(tasks, (id) => `#/projects/tasks?view=list&st=open&op=1&who=${id}`)}
      </div>
      <div class="card pad">
        <div class="card-head"><h3>${t('每周完成的任务')}</h3><small class="muted">${t('最近 8 个星期')}</small></div>
        ${columns(weeks)}
      </div>
      <div class="card pad">
        <div class="card-head"><h3>${t('我的待办')}</h3><a href="#/projects/mine" class="link-btn small">${t('全部')} →</a></div>
        ${myList.length ? `<div class="task-rows">${myList.map((x) => taskRow(x, true)).join('')}</div>` : `<p class="muted small">${t('没有待办任务，做得好！')}</p>`}
      </div>
    </div>
    <h3 class="section-title">${t('各分类状态')}</h3>
    <div class="sec-status">
      ${D.sections.map((s) => {
        const ps = D.projects.filter((p) => p.sectionId === s.id);
        return `<a class="card pad sec-card" href="#/projects/s/${s.id}">
          <div class="sec-card-head"><i class="sw" style="background:${esc(s.color || '#6b6f76')}"></i><b>${esc(s.name)}</b><small class="muted">${t('{n} 个项目', { n: ps.length })}</small></div>
          <div class="stage-bar">${s.stages.map((st) => { const n = ps.filter((p) => p.stage === st.id).length; return n ? `<span style="flex:${n};background:${esc(s.color || '#6b6f76')}" title="${esc(tSys(st.name))}: ${n}"></span>` : ''; }).join('') || '<span class="empty-bar"></span>'}</div>
          <div class="stage-list">${s.stages.map((st) => `<span>${esc(tSys(st.name))} <b>${ps.filter((p) => p.stage === st.id).length}</b></span>`).join('')}</div>
        </a>`;
      }).join('') || `<div class="card pad muted">${isAdmin() ? t('先到「管理分类」建立第一个分类。') : t('还没有分类，请联系管理员建立')}</div>`}
    </div>`);
  bindShell();
  bindTaskRows($('#view'), dashboard);
  bindRowLinks($('#view'));
  bindTips($('#view'));
}

/* ---------------- 任务列（我的任务、概览、项目详情共用） ---------------- */
function taskRow(x, showProject) {
  const p = projectOf(x.projectId);
  const done = x.status === 'done';
  const u = user(x.assigneeId);
  return `
    <div class="task-row ${done ? 'done' : ''}" data-task="${x.id}">
      <button class="tick ${done ? 'on' : ''}" data-tick="${x.id}" aria-label="${t('完成')}">${done ? icon('check', 14) : ''}</button>
      <div class="grow">
        <a class="task-title" href="#" data-open="${x.id}">${esc(x.title)}</a>
        ${showProject && p ? `<div class="small muted"><a href="#/projects/p/${p.id}">${esc(p.title)}</a></div>` : ''}
      </div>
      <span class="st st-${x.status}" data-cycle="${x.id}" title="${t('点一下切换状态')}">${STATUS()[x.status]}</span>
      ${dueText(x.dueDate, done)}
      <span class="who-mini" title="${esc(u ? u.name : t('未指派'))}">${u ? avatar(u, 24) : `<span class="avatar-empty">${icon('user', 13)}</span>`}</span>
    </div>`;
}

function bindTaskRows(root, rerender) {
  const find = (id) => D.tasks.find((x) => x.id === id);
  const save = async (x, patch) => {
    try { await call('tasks.save', { id: x.id, ...patch }); rerender(); } catch (e) { toast(e.message, 'error'); }
  };
  root.querySelectorAll('[data-tick]').forEach((b) => b.addEventListener('click', () => { const x = find(b.dataset.tick); save(x, { status: x.status === 'done' ? 'todo' : 'done' }); }));
  root.querySelectorAll('[data-cycle]').forEach((b) => b.addEventListener('click', () => { const x = find(b.dataset.cycle); save(x, { status: { todo: 'doing', doing: 'done', done: 'todo' }[x.status] }); }));
  root.querySelectorAll('[data-open]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); taskForm(find(a.dataset.open), null, rerender); }));
}

/* ---------------- 我的任务 ---------------- */
export async function mine(query) {
  await load();
  const tab = query.get('tab') === 'done' ? 'done' : 'open';
  const today = todayStr();
  const week = addDays(today, 7);
  const all = D.tasks.filter((x) => x.assigneeId === state.me.id);
  const open = all.filter((x) => x.status !== 'done');
  const done = all.filter((x) => x.status === 'done').sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1));
  const groups = [
    [t('逾期'), open.filter((x) => x.dueDate && x.dueDate < today)],
    [t('今天'), open.filter((x) => x.dueDate === today)],
    [t('未来 7 天'), open.filter((x) => x.dueDate > today && x.dueDate <= week)],
    [t('之后'), open.filter((x) => x.dueDate > week)],
    [t('没有截止日'), open.filter((x) => !x.dueDate)],
  ].map(([l, list]) => [l, list.sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))]);
  $('#view').innerHTML = shell('mine', `
    <div class="page-head"><div><div class="eyebrow">${t('项目')}</div><h1>${t('我的任务')}</h1></div></div>
    <div class="seg">
      <a class="${tab === 'open' ? 'active' : ''}" href="#/projects/mine">${t('待办')} <small>${open.length}</small></a>
      <a class="${tab === 'done' ? 'active' : ''}" href="#/projects/mine?tab=done">${t('已完成')} <small>${done.length}</small></a>
    </div>
    ${tab === 'open'
      ? (open.length ? groups.filter(([, l]) => l.length).map(([l, list]) => `<h5 class="group-label">${l} · ${list.length}</h5><div class="card task-rows">${list.map((x) => taskRow(x, true)).join('')}</div>`).join('') : `<div class="card empty">${t('没有待办任务，做得好！')}</div>`)
      : (done.length ? `<div class="card task-rows">${done.map((x) => taskRow(x, true)).join('')}</div>` : `<div class="card empty">${t('还没有完成的任务')}</div>`)}`);
  bindShell();
  bindTaskRows($('#view'), () => mine(query));
}

/* ---------------- 所有项目（进行中 / 已结案） ---------------- */
export async function allProjects(query) {
  await load();
  const tab = query.get('tab') === 'closed' ? 'closed' : 'open';
  const open = D.projects.filter((p) => !isClosed(p));
  const closed = D.projects.filter((p) => isClosed(p));
  const list = (tab === 'open' ? open : closed).slice().sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1);
  $('#view').innerHTML = shell('all', `
    <div class="page-head"><div><div class="eyebrow">${t('项目')}</div><h1>${t('所有项目')}</h1></div>
      <div class="head-actions"><button class="btn btn-ghost btn-sm" id="export">${icon('download', 15)} ${t('导出 CSV')}</button></div></div>
    <div class="seg">
      <a class="${tab === 'open' ? 'active' : ''}" href="#/projects/all">${t('进行中')} <small>${open.length}</small></a>
      <a class="${tab === 'closed' ? 'active' : ''}" href="#/projects/all?tab=closed">${t('已结案')} <small>${closed.length}</small></a>
    </div>
    <div class="card table-wrap">${portfolio(list)}</div>`);
  bindShell();
  bindRowLinks($('#view'));
  $('#export').addEventListener('click', () => csv('projects.csv', [[t('项目'), t('客户'), t('分类'), t('状况'), t('阶段'), t('负责人'), t('任务进度'), t('截止日')],
    ...list.map((p) => { const s = sectionOf(p.sectionId); const pr = progress(p.id); return [p.title, p.client, s?.name, health(p).label, stageName(s, p.stage), userName(p.ownerId), `${pr.done}/${pr.total}`, p.dueDate]; })]));
}

/* ---------------- 全部任务 ---------------- */
export async function allTasks(query) {
  await load();
  const view = query.get('view') === 'list' ? 'list' : 'board';
  const f = { who: query.get('who') || '', sec: query.get('sec') || '', q: (query.get('q') || '').toLowerCase(), due: query.get('due') || '', st: query.get('st') || '', dw: query.get('dw') || '', op: query.get('op') || '' };
  const today = todayStr();
  const week = addDays(today, 7);
  let list = D.tasks.filter((x) => {
    const p = projectOf(x.projectId);
    if (f.due === 'late' && !overdue(x.dueDate, x.status === 'done')) return false;
    if (f.due === 'week' && !(x.status !== 'done' && x.dueDate && x.dueDate >= today && x.dueDate <= week)) return false;
    if (f.st === 'open' ? x.status === 'done' : f.st && x.status !== f.st) return false;
    if (f.op && p && isClosed(p)) return false; // 只看进行中的项目
    if (f.dw) { const day = doneDay(x); if (!day || day < f.dw || day > addDays(f.dw, 6)) return false; }
    if (f.who === 'none' ? x.assigneeId : f.who && x.assigneeId !== f.who) return false;
    if (f.sec && p?.sectionId !== f.sec) return false;
    if (f.q && !(x.title + ' ' + (p?.title || '')).toLowerCase().includes(f.q)) return false;
    return true;
  });
  list.sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1);
  const qs = (patch) => '#/projects/tasks?' + new URLSearchParams({ ...{ view, who: f.who, sec: f.sec, due: f.due, st: f.st, dw: f.dw, op: f.op, q: query.get('q') || '' }, ...patch }).toString();
  const S = STATUS();
  const chips = [
    f.due && [{ late: t('逾期任务'), week: t('7 天内到期') }[f.due], { due: '' }],
    f.dw && [t('{d} 那周完成', { d: fmt.short(f.dw) }), { dw: '' }],
    f.op && [t('进行中的项目'), { op: '' }],
  ].filter((x) => x && x[0]);
  $('#view').innerHTML = shell('tasks', `
    <div class="page-head"><div><div class="eyebrow">${t('项目')}</div><h1>${t('全部任务')}</h1><p class="muted small">${t('{n} 个任务', { n: list.length })}${chips.map(([l, patch]) => ` <span class="filter-chip">${esc(l)} <a href="${qs(patch)}" title="${t('清除筛选')}" aria-label="${t('清除筛选')}">${icon('x', 12)}</a></span>`).join('')}</p></div>
      <div class="head-actions">
        <button class="btn btn-ghost btn-sm" id="export">${icon('download', 15)} ${t('导出 CSV')}</button>
        <div class="toggle"><a class="${view === 'board' ? 'active' : ''}" href="${qs({ view: 'board' })}">${icon('board', 15)} ${t('看板')}</a><a class="${view === 'list' ? 'active' : ''}" href="${qs({ view: 'list' })}">${icon('list', 15)} ${t('列表')}</a></div>
      </div></div>
    <div class="filters">
      <label class="search">${icon('search', 15)}<input id="q" placeholder="${t('搜寻任务或项目')}" value="${esc(query.get('q') || '')}"></label>
      <select id="who"><option value="">${t('所有负责人')}</option><option value="none" ${f.who === 'none' ? 'selected' : ''}>${t('未指派')}</option>${activeUsers().map((u) => `<option value="${u.id}" ${f.who === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
      <select id="st"><option value="">${t('所有状态')}</option><option value="open" ${f.st === 'open' ? 'selected' : ''}>${t('未完成')}</option>${Object.entries(S).map(([k, l]) => `<option value="${k}" ${f.st === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="sec"><option value="">${t('所有分类')}</option>${D.sections.map((s) => `<option value="${s.id}" ${f.sec === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
    </div>
    ${view === 'board' ? `
      <div class="board">${Object.keys(S).map((st) => {
        const col = list.filter((x) => x.status === st);
        return `<div class="col" data-drop="${st}"><div class="col-head"><i class="st-dot st-${st}"></i>${S[st]}<small>${col.length}</small></div>
          <div class="col-body">${col.map((x) => { const p = projectOf(x.projectId); const u = user(x.assigneeId); return `
            <div class="kcard ${canTask(x) ? '' : 'locked'}" draggable="${canTask(x) ? 'true' : 'false'}" data-drag="${x.id}">
              <div class="kc-top">${esc(p?.title || '')}</div>
              <a href="#" class="kc-title" data-open="${x.id}">${esc(x.title)}</a>
              <div class="kc-foot">${dueText(x.dueDate, st === 'done')}<span class="grow"></span>${u ? avatar(u, 22) : ''}</div>
            </div>`; }).join('') || `<div class="drop-hint">${t('拖到这里')}</div>`}</div></div>`;
      }).join('')}</div>`
    : `<div class="card table-wrap"><table class="tbl"><thead><tr><th>${t('任务')}</th><th>${t('项目')}</th><th>${t('负责人')}</th><th>${t('状态')}</th><th>${t('截止日')}</th></tr></thead><tbody>
        ${list.map((x) => { const p = projectOf(x.projectId); return `<tr>
          <td><a href="#" data-open="${x.id}"><b>${esc(x.title)}</b></a></td>
          <td><a href="#/projects/p/${p?.id}">${esc(p?.title || '')}</a></td>
          <td>${x.assigneeId ? esc(userName(x.assigneeId)) : `<span class="muted">${t('未指派')}</span>`}</td>
          <td><span class="st st-${x.status}" data-cycle="${x.id}">${S[x.status]}</span></td>
          <td>${dueText(x.dueDate, x.status === 'done') || '<span class="muted">—</span>'}</td></tr>`; }).join('') || `<tr><td colspan="5" class="empty small">${t('没有符合的任务')}</td></tr>`}
      </tbody></table></div>`}`);
  bindShell();
  const v = $('#view');
  $('#q').addEventListener('change', (e) => (location.hash = qs({ q: e.target.value })));
  $('#who').addEventListener('change', (e) => (location.hash = qs({ who: e.target.value })));
  $('#sec').addEventListener('change', (e) => (location.hash = qs({ sec: e.target.value })));
  $('#st').addEventListener('change', (e) => (location.hash = qs({ st: e.target.value })));
  $('#export').addEventListener('click', () => csv('tasks.csv', [[t('任务'), t('项目'), t('分类'), t('负责人'), t('状态'), t('截止日')],
    ...list.map((x) => { const p = projectOf(x.projectId); return [x.title, p?.title, sectionOf(p?.sectionId)?.name, x.assigneeId ? userName(x.assigneeId) : '', S[x.status], x.dueDate]; })]));
  bindTaskRows(v, () => allTasks(query));
  dragDrop(v, async (id, st) => {
    try { await call('tasks.save', { id, status: st }); } catch (e) { toast(e.message, 'error'); }
    allTasks(query);
  });
}

/* ---------------- 分类看板 / 表格 ---------------- */
export async function section(id, query) {
  await load();
  const s = sectionOf(id);
  if (!s) { location.hash = '/projects'; return; }
  const view = query.get('view') === 'table' ? 'table' : 'board';
  const f = { who: query.get('who') || '', q: (query.get('q') || '').toLowerCase() };
  const list = D.projects.filter((p) => p.sectionId === id
    && (!f.who || p.ownerId === f.who || p.members.includes(f.who))
    && (!f.q || (p.title + ' ' + (p.client || '')).toLowerCase().includes(f.q)))
    .sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1);
  const qs = (patch) => `#/projects/s/${id}?` + new URLSearchParams({ ...{ view, who: f.who, q: query.get('q') || '' }, ...patch }).toString();
  const card = (p) => {
    const pr = progress(p.id);
    return `
      <div class="kcard ${p.canEdit ? '' : 'locked'}" draggable="${p.canEdit ? 'true' : 'false'}" data-drag="${p.id}">
        ${p.client ? `<div class="kc-top">${esc(p.client)}</div>` : ''}
        <a class="kc-title" href="#/projects/p/${p.id}">${esc(p.title)}</a>
        ${pr.total ? `<div class="kc-progress"><span style="width:${pr.pct}%"></span></div>` : ''}
        <div class="kc-foot">
          ${pr.total ? `<span class="kc-meta">${icon('check', 13)} ${pr.done}/${pr.total}</span>` : ''}
          ${p.commentCount ? `<span class="kc-meta">${icon('comment', 13)} ${p.commentCount}</span>` : ''}
          ${p.fileCount ? `<span class="kc-meta">${icon('clip', 13)} ${p.fileCount}</span>` : ''}
          ${dueText(p.dueDate, isClosed(p))}
          <span class="grow"></span>${avatar(user(p.ownerId), 22)}
        </div>
      </div>`;
  };
  $('#view').innerHTML = shell('s:' + id, `
    <div class="page-head"><div><div class="eyebrow"><i class="sw" style="background:${esc(s.color || '#6b6f76')}"></i> ${t('分类')}</div><h1>${esc(s.name)}</h1><p class="muted small">${t('{n} 个项目', { n: list.length })}</p></div>
      <div class="head-actions">
        ${can(s, 'manage') ? `<button class="btn btn-ghost btn-sm" id="sec-edit">${icon('settings', 15)} ${t('设定')}</button>` : ''}
        <button class="btn btn-ghost btn-sm" id="export">${icon('download', 15)} ${t('导出 CSV')}</button>
        <div class="toggle"><a class="${view === 'board' ? 'active' : ''}" href="${qs({ view: 'board' })}">${icon('board', 15)} ${t('看板')}</a><a class="${view === 'table' ? 'active' : ''}" href="${qs({ view: 'table' })}">${icon('list', 15)} ${t('表格')}</a></div>
        ${can(s, 'contribute') ? `<button class="btn btn-primary btn-sm" id="sec-new">${icon('plus', 15)} ${t('新项目')}</button>` : `<span class="pill" title="${t('你在这个分类只能检视')}">${t('只能检视')}</span>`}
      </div></div>
    <div class="filters">
      <label class="search">${icon('search', 15)}<input id="q" placeholder="${t('搜寻项目或客户')}" value="${esc(query.get('q') || '')}"></label>
      <select id="who"><option value="">${t('所有成员')}</option>${activeUsers().map((u) => `<option value="${u.id}" ${f.who === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
    </div>
    ${view === 'board'
      ? `<div class="board">${s.stages.map((st) => { const col = list.filter((p) => p.stage === st.id); return `
          <div class="col" data-drop="${esc(st.id)}"><div class="col-head"><i class="st-dot" style="background:${esc(s.color || '#6b6f76')}"></i>${esc(tSys(st.name))}<small>${col.length}</small></div>
            <div class="col-body">${col.map(card).join('') || `<div class="drop-hint">${t('拖到这里')}</div>`}</div></div>`; }).join('')}</div>`
      : `<div class="card table-wrap"><table class="tbl"><thead><tr><th>${t('项目')}</th><th>${t('客户')}</th><th>${t('阶段')}</th><th>${t('负责人')}</th><th>${t('任务进度')}</th><th>${t('截止日')}</th><th>${t('更新')}</th></tr></thead><tbody>
          ${list.map((p) => { const pr = progress(p.id); return `<tr>
            <td><a href="#/projects/p/${p.id}"><b>${esc(p.title)}</b></a></td><td>${esc(p.client || '')}</td>
            <td><span class="pill">${esc(stageName(s, p.stage))}</span></td><td>${esc(userName(p.ownerId))}</td>
            <td>${pr.total ? `${pr.done}/${pr.total}` : '<span class="muted">—</span>'}</td>
            <td>${dueText(p.dueDate, isClosed(p)) || '<span class="muted">—</span>'}</td><td class="muted small">${ago(p.updatedAt)}</td></tr>`; }).join('') || `<tr><td colspan="7" class="empty small">${t('这个分类还没有项目')}</td></tr>`}
        </tbody></table></div>`}`);
  bindShell(id);
  $('#sec-new')?.addEventListener('click', () => projectForm(null, id));
  $('#sec-edit')?.addEventListener('click', () => sectionForm(s));
  $('#q').addEventListener('change', (e) => (location.hash = qs({ q: e.target.value })));
  $('#who').addEventListener('change', (e) => (location.hash = qs({ who: e.target.value })));
  $('#export').addEventListener('click', () => csv(s.name + '.csv', [[t('项目'), t('客户'), t('阶段'), t('负责人'), t('参与成员'), t('任务进度'), t('截止日')],
    ...list.map((p) => { const pr = progress(p.id); return [p.title, p.client, stageName(s, p.stage), userName(p.ownerId), p.members.map(userName).join(', '), `${pr.done}/${pr.total}`, p.dueDate]; })]));
  dragDrop($('#view'), async (pid, stage) => {
    try { await call('projects.save', { id: pid, stage }); } catch (e) { toast(e.message, 'error'); }
    section(id, query);
  });
}

/** 看板拖放：卡片 data-drag，栏位 data-drop */
function dragDrop(root, onDrop) {
  let dragId = null;
  root.querySelectorAll('[data-drag]').forEach((c) => {
    c.addEventListener('dragstart', (e) => { dragId = c.dataset.drag; c.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
    c.addEventListener('dragend', () => c.classList.remove('dragging'));
  });
  root.querySelectorAll('[data-drop]').forEach((col) => {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('over'); });
    col.addEventListener('dragleave', () => col.classList.remove('over'));
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('over');
      const id = dragId || e.dataTransfer.getData('text/plain');
      if (id) onDrop(id, col.dataset.drop);
    });
  });
}

/* ---------------- 项目主页：概览 / 任务 / 看板 / 日历 / 文件 ---------------- */
const TABS = () => [['home', t('概览'), 'grid'], ['tasks', t('任务清单'), 'list'], ['board', t('看板'), 'board'], ['calendar', t('日历'), 'calendar'], ['files', t('照片和文件'), 'clip']];
const hashQuery = () => new URLSearchParams(location.hash.split('?')[1] || '');

async function loadProject(id, force) {
  if (!force && D && P?.id === id && Date.now() - P.at < 120e3) return;
  const keep = P?.id === id ? P.thumbs : null;
  const [d, o] = await Promise.all([call('projects.get', { id }), call('projects.overview')]);
  D = o;
  D.tasks = D.tasks.filter((x) => x.projectId !== id).concat(d.tasks);
  P = { id, at: Date.now(), d, thumbs: keep };
}

/** 照片缩图另外拿（比较大，画面先出来） */
async function loadThumbs(id, root) {
  const photos = P.d.files.filter((f) => f.kind === 'file' && /^image\//.test(f.mimeType || ''));
  if (!photos.length || (P.thumbs && photos.every((f) => f.id in P.thumbs))) return;
  try {
    const r = await call('files.list', { projectId: id });
    if (P?.id !== id) return;
    P.thumbs = {};
    photos.forEach((f) => { P.thumbs[f.id] = ''; });
    Object.assign(P.thumbs, r.thumbs);
    fillThumbs(root, P.d.files, P.thumbs);
  } catch { /* 没有缩图也能用 */ }
}

export async function detail(id, query = hashQuery(), force = false) {
  await loadProject(id, force);
  const { d } = P;
  const p = d.project;
  const s = d.section;
  const tab = TABS().some(([k]) => k === query.get('tab')) ? query.get('tab') : 'home';
  const link = (k, extra = '') => `#/projects/p/${id}${k === 'home' ? '' : '?tab=' + k + extra}`;
  const fileCount = d.files.filter((f) => f.kind !== 'folder').length;
  const openCount = d.tasks.filter((x) => x.status !== 'done').length;
  const counts = { tasks: openCount, files: fileCount };
  const idx = s.stages.findIndex((x) => x.id === p.stage);
  $('#view').innerHTML = shell('s:' + s.id, `
    <a class="back" href="#/projects/s/${s.id}">${icon('arrowLeft', 15)} ${esc(s.name)}</a>
    <div class="page-head"><div>${p.client ? `<div class="eyebrow">${esc(p.client)}</div>` : ''}<h1>${esc(p.title)}</h1><div class="p-sub">${healthPill(health(p))}${dueText(p.dueDate, isClosed(p))}<span class="person small">${avatar(user(p.ownerId), 20)} ${esc(userName(p.ownerId))}</span></div></div>
      <div class="head-actions">${saveBtn('project', p.id)}${p.canEdit ? `<button class="btn btn-ghost btn-sm" id="p-edit">${icon('edit', 15)} ${t('编辑')}</button>` : ''}
        ${p.canDelete ? `<button class="btn btn-ghost btn-sm danger-text" id="p-del" aria-label="${t('删除')}">${icon('trash', 15)}</button>` : ''}</div></div>
    <div class="stage-track">${s.stages.map((st, i) => `<button class="stage-step ${i < idx ? 'past' : ''} ${i === idx ? 'current' : ''}" data-stage="${esc(st.id)}" ${p.canEdit ? '' : 'disabled'}><span>${i + 1}</span>${esc(tSys(st.name))}</button>`).join('')}</div>
    <nav class="p-tabs">${TABS().map(([k, l, ic]) => `<a class="${k === tab ? 'active' : ''}" href="${link(k)}">${icon(ic, 15)} ${l}${counts[k] ? ` <small>${counts[k]}</small>` : ''}</a>`).join('')}</nav>
    <div id="p-body"></div>`);
  bindShell(s.id);
  const again = () => { if (location.hash.startsWith('#/projects/p/' + id)) return detail(id, hashQuery(), true); P = null; };
  const v = $('#view');
  bindSaveBtns(v);
  $('#p-edit')?.addEventListener('click', () => projectForm(p));
  $('#p-del')?.addEventListener('click', async () => {
    if (!(await confirmBox(t('删除项目「{title}」？里面的任务也会一起隐藏。', { title: p.title }), t('删除')))) return;
    await call('projects.delete', { id });
    toast(t('已删除'));
    location.hash = '/projects/s/' + s.id;
  });
  v.querySelectorAll('[data-stage]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.stage === p.stage) return;
    try { await call('projects.save', { id, stage: b.dataset.stage }); again(); } catch (e) { toast(e.message, 'error'); }
  }));
  const body = $('#p-body');
  ({ home: tabHome, tasks: tabTasks, board: tabBoard, calendar: tabCalendar, files: tabFiles })[tab](body, { id, p, s, d, query, again, link, fileCount });
  bindTips(v);
}

const byDue = (a, b) => ((a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1);

function tabHome(box, { id, p, s, d, again, link, fileCount }) {
  const last = s.stages[s.stages.length - 1];
  const open = d.tasks.filter((x) => x.status !== 'done').sort(byDue);
  const late = open.filter((x) => overdue(x.dueDate));
  const pr = progress(id);
  const people = p.members.filter((m) => m !== p.ownerId);
  const stat = (n, label, href, cls = '') => `<a class="stat stat-link ${cls}" href="${href}"><div class="stat-n">${n}</div><div class="stat-l">${label}</div><span class="stat-go">${t('查看')} →</span></a>`;
  box.innerHTML = `
    <div class="stats">
      ${stat(pr.total ? pr.pct + '%' : '—', t('任务完成 {a} / {b}', { a: pr.done, b: pr.total }), link('tasks'))}
      ${stat(open.length, t('还没完成的任务'), link('tasks', '&f=open'))}
      ${stat(late.length, t('逾期任务'), link('tasks', '&f=late'), late.length ? 'warn' : '')}
      ${stat(fileCount, t('照片和文件'), link('files'))}
    </div>
    <div class="detail-grid">
      <div>
        ${p.description ? `<div class="card pad body">${renderBody(p.description, state.users)}</div>` : ''}
        ${p.conclusion || p.stage === last.id ? `<div class="card pad conclusion"><h5>${t('结论')}</h5>${p.conclusion ? `<div class="body">${esc(p.conclusion)}</div>` : `<p class="muted small">${t('结案时请写一句结论（按「编辑」）。')}</p>`}</div>` : ''}
        ${d.tasks.length ? `<div class="dash-grid">
          <div class="card pad"><div class="card-head"><h3>${t('任务状态')}</h3></div>${statusDonut(d.tasks, (st) => link('tasks', '&f=' + st))}</div>
          <div class="card pad"><div class="card-head"><h3>${t('谁还有任务')}</h3></div>${workload(d.tasks, (uid) => link('tasks', '&f=open&who=' + uid))}</div>
        </div>` : ''}
        <div class="card pad">
          <div class="card-head"><h3>${t('接下来的任务')}</h3><a class="link-btn small" href="${link('tasks')}">${t('全部')} →</a></div>
          ${open.length ? `<div class="task-rows">${open.slice(0, 5).map((x) => taskRow(x, false)).join('')}</div>` : `<p class="muted small">${d.tasks.length ? t('任务都完成了！') : t('还没有任务')}</p>`}
        </div>
        <div class="card pad">
          <div class="card-head"><h3>${t('照片和文件')}</h3><a class="link-btn small" href="${link('files')}">${fileCount ? t('全部') : p.canUpload ? t('上传') : t('查看')} →</a></div>
          ${fileCount ? `<div class="pf-strip">${recentFiles(d.files, P.thumbs, id)}</div>` : `<p class="muted small">${t('这里还没有文件')}</p>`}
        </div>
        <h3 class="section-title">${t('讨论')} <small class="muted">${d.comments.length}</small></h3>
        <div class="comments">${d.comments.map((c) => `
          <div class="comment">${avatar(user(c.authorId), 30)}
            <div class="comment-main"><div><b>${esc(userName(c.authorId))}</b> <span class="muted small">${ago(c.createdAt)}</span>
              ${c.authorId === state.me.id || isAdmin() ? `<button class="link-btn small danger-text" data-delc="${c.id}">${t('删除')}</button>` : ''}</div>
              <div class="body">${renderBody(c.body, state.users)}</div></div></div>`).join('')}</div>
        <form class="card comment-form" id="cform">${avatar(state.me, 30)}
          <div class="grow"><textarea name="body" rows="2" placeholder="${t('写留言…（打 @ 可以提到同事）')}"></textarea>
          <div class="right"><button class="btn btn-primary btn-sm" type="submit">${t('留言')}</button></div></div>
        </form>
      </div>
      <aside class="card pad facts">
        <dl>
          <dt>${t('阶段')}</dt><dd><span class="pill">${esc(tSys(s.stages.find((x) => x.id === p.stage)?.name || ''))}</span></dd>
          <dt>${t('负责人')}</dt><dd class="person">${avatar(user(p.ownerId), 24)} ${esc(userName(p.ownerId))}</dd>
          <dt>${t('参与成员')}</dt><dd>${people.length ? people.map((m) => `<div class="person">${avatar(user(m), 22)} ${esc(userName(m))}</div>`).join('') : '<span class="muted">—</span>'}</dd>
          <dt>${t('客户')}</dt><dd>${esc(p.client || '—')}</dd>
          <dt>${t('截止日')}</dt><dd>${p.dueDate ? dueText(p.dueDate, p.stage === last.id) : '—'}</dd>
          <dt>${t('建立于')}</dt><dd class="small muted">${esc(userName(p.createdBy))} · ${esc(fmt.short(p.createdAt))}</dd>
        </dl>
      </aside>
    </div>`;
  bindTaskRows(box, again);
  loadThumbs(id, box);
  const form = $('#cform', box);
  attachMentions(form.body, () => state.users);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.body.value.trim()) return;
    try { await call('comments.create', { parentType: 'project', parentId: id, body: form.body.value }); again(); } catch (err) { toast(err.message, 'error'); }
  });
  box.querySelectorAll('[data-delc]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox(t('确定删除这则留言？'), t('删除')))) return;
    await call('comments.delete', { id: b.dataset.delc });
    again();
  }));
}

/** 新增任务的小表单 */
function taskAdd(p) {
  return p.canEdit ? `
    <form class="task-add" id="task-add">
      <input name="title" placeholder="${t('新增任务…')}" maxlength="200">
      <select name="assigneeId" aria-label="${t('负责人')}"><option value="">${t('负责人')}</option>${activeUsers().map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
      <input type="date" name="dueDate" aria-label="${t('截止日')}">
      <button class="btn btn-primary btn-sm" type="submit" aria-label="${t('新增任务…')}">${icon('plus', 15)}</button>
    </form>` : '';
}
function bindTaskAdd(box, id, again) {
  $('#task-add', box)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.title.value.trim()) return f.title.focus();
    try {
      await call('tasks.save', { projectId: id, title: f.title.value, assigneeId: f.assigneeId.value, dueDate: f.dueDate.value });
      await again();
      $('#task-add input')?.focus(); // 可以一直加下去
    } catch (err) { toast(err.message, 'error'); }
  });
}

function tabTasks(box, { id, p, d, query, again, link }) {
  const S = STATUS();
  const who = query.get('who') || '';
  const F = {
    '': [t('全部'), () => true],
    open: [t('未完成'), (x) => x.status !== 'done'],
    late: [t('逾期'), (x) => overdue(x.dueDate, x.status === 'done')],
    todo: [S.todo, (x) => x.status === 'todo'],
    doing: [S.doing, (x) => x.status === 'doing'],
    done: [S.done, (x) => x.status === 'done'],
  };
  const key = F[query.get('f')] ? query.get('f') : '';
  const pool = d.tasks.filter((x) => !who || (x.assigneeId || 'none') === who);
  const list = pool.filter(F[key][1]);
  const open = list.filter((x) => x.status !== 'done').sort(byDue);
  const done = list.filter((x) => x.status === 'done').sort((a, b) => (a.completedAt < b.completedAt ? 1 : -1));
  const pr = progress(id);
  const href = (f, w = who) => link('tasks', (f ? '&f=' + f : '') + (w ? '&who=' + w : ''));
  box.innerHTML = `
    <div class="pf-bar"><div class="chips">${Object.entries(F).map(([k, [l, fn]]) => `<a class="chip ${k === key ? 'active' : ''}" href="${href(k)}">${l} <b class="chip-n">${pool.filter(fn).length}</b></a>`).join('')}</div>
      ${who ? `<span class="filter-chip">${esc(who === 'none' ? t('未指派') : userName(who))} <a href="${href(key, '')}" title="${t('清除筛选')}" aria-label="${t('清除筛选')}">${icon('x', 12)}</a></span>` : ''}</div>
    <div class="card pad">
      <div class="card-head"><h3>${t('任务清单')} <small class="muted">${pr.done}/${pr.total}</small></h3></div>
      ${pr.total ? `<div class="kc-progress big"><span style="width:${pr.pct}%"></span></div>` : ''}
      <div class="task-rows">${open.map((x) => taskRow(x, false)).join('') || (key === 'done' ? '' : `<p class="muted small">${d.tasks.length ? t('没有符合的任务') : t('还没有任务')}</p>`)}</div>
      ${taskAdd(p)}
      ${done.length ? `<details class="done-list" ${key === 'done' ? 'open' : ''}><summary>${t('已完成 {n} 个', { n: done.length })}</summary><div class="task-rows">${done.map((x) => taskRow(x, false)).join('')}</div></details>` : ''}
    </div>`;
  bindTaskRows(box, again);
  bindTaskAdd(box, id, again);
}

function tabBoard(box, { id, p, d, again }) {
  const S = STATUS();
  box.innerHTML = `<div class="board">${Object.keys(S).map((st) => {
    const col = d.tasks.filter((x) => x.status === st).sort(byDue);
    return `<div class="col" data-drop="${st}"><div class="col-head"><i class="st-dot st-${st}"></i>${S[st]}<small>${col.length}</small></div>
      <div class="col-body">${col.map((x) => { const u = user(x.assigneeId); return `
        <div class="kcard ${canTask(x) ? '' : 'locked'}" draggable="${canTask(x)}" data-drag="${x.id}">
          <a href="#" class="kc-title" data-open="${x.id}">${esc(x.title)}</a>
          <div class="kc-foot">${dueText(x.dueDate, st === 'done')}<span class="grow"></span>${u ? avatar(u, 22) : ''}</div>
        </div>`; }).join('') || `<div class="drop-hint">${t('拖到这里')}</div>`}</div></div>`;
  }).join('')}</div>${p.canEdit ? `<div class="card pad">${taskAdd(p)}</div>` : ''}`;
  bindTaskRows(box, again);
  bindTaskAdd(box, id, again);
  dragDrop(box, async (tid, st) => {
    try { await call('tasks.save', { id: tid, status: st }); } catch (e) { toast(e.message, 'error'); }
    again();
  });
}

function tabCalendar(box, { p, d, query, again, link }) {
  const today = todayStr();
  const mo = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.get('mo') || '') ? query.get('mo') : today.slice(0, 7);
  const [y, m] = mo.split('-').map(Number);
  const move = (n) => { const k = y * 12 + (m - 1) + n; return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, '0')}`; };
  const first = mo + '-01';
  const start = addDays(first, -weekdayIdx(first));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  if (days[35].slice(0, 7) !== mo) days.length = 35;
  const color = (x) => (x.status === 'done' ? 'var(--c-done)' : overdue(x.dueDate) ? 'var(--c-late)' : 'var(--c-doing)');
  const inMonth = d.tasks.filter((x) => (x.dueDate || '').startsWith(mo)).sort(byDue);
  const none = d.tasks.filter((x) => !x.dueDate && x.status !== 'done');
  box.innerHTML = `
    <div class="cal-nav">
      <a class="icon-btn" href="${link('calendar', '&mo=' + move(-1))}" aria-label="${t('上个月')}">‹</a>
      <h2>${t('{y} 年 {m} 月', { y, m, month: new Intl.DateTimeFormat(LOCALE, { month: 'long' }).format(new Date(y, m - 1, 1)) })}</h2>
      <a class="icon-btn" href="${link('calendar', '&mo=' + move(1))}" aria-label="${t('下个月')}">›</a>
      <a class="btn btn-ghost btn-sm" href="${link('calendar')}">${t('今天')}</a>
    </div>
    <div class="month p-month"><div class="wk">${['一', '二', '三', '四', '五', '六', '日'].map((w) => `<span>${t(w)}</span>`).join('')}</div>
      <div class="cells">${days.map((day) => `<div class="day ${day.slice(0, 7) === mo ? '' : 'other'} ${day === today ? 'today' : ''}"><span class="num">${Number(day.slice(8))}</span>
        ${p.dueDate === day ? `<span class="ev" style="--c:var(--gold)" title="${t('项目截止日')}">${icon('flag', 11)} ${t('项目截止日')}</span>` : ''}
        ${d.tasks.filter((x) => x.dueDate === day).map((x) => `<button type="button" class="ev ${x.status === 'done' ? 'ev-done' : ''}" style="--c:${color(x)}" data-open="${x.id}" title="${esc(x.title)}">${esc(x.title)}</button>`).join('')}</div>`).join('')}</div></div>
    <div class="legend chart-legend"><span><i class="c-doing"></i>${t('还没到期')}</span><span><i class="c-late"></i>${t('逾期')}</span><span><i class="c-done"></i>${t('完成')}</span></div>
    <div class="dash-grid" style="margin-top:14px">
      <div class="card pad"><div class="card-head"><h3>${t('这个月的任务')}</h3></div>${inMonth.length ? `<div class="task-rows">${inMonth.map((x) => taskRow(x, false)).join('')}</div>` : `<p class="muted small">${t('这个月没有任务到期')}</p>`}</div>
      <div class="card pad"><div class="card-head"><h3>${t('没有截止日')}</h3></div>${none.length ? `<div class="task-rows">${none.map((x) => taskRow(x, false)).join('')}</div>` : `<p class="muted small">${t('没有')}</p>`}</div>
    </div>`;
  bindTaskRows(box, again);
}

function tabFiles(box, { id, p, d, query, again }) {
  const draw = () => renderFiles(box, { project: p, files: d.files, thumbs: P.thumbs, canUpload: p.canUpload, folderId: query.get('f'), refresh: again });
  draw();
  const before = P.thumbs;
  loadThumbs(id, box).then(() => { if (box.isConnected && P?.id === id && P.thumbs !== before) draw(); });
}

/* ---------------- 表单 ---------------- */
function projectForm(p, sectionId) {
  const users = activeUsers();
  // 只列出可以新增项目的分类（编辑时保留项目原本的分类）
  const secs = D.sections.filter((s) => can(s, 'contribute') || s.id === p?.sectionId);
  const secId = p?.sectionId || sectionId || secs[0]?.id;
  const stageOptions = (sid, cur) => (sectionOf(sid)?.stages || []).map((st) => `<option value="${esc(st.id)}" ${cur === st.id ? 'selected' : ''}>${esc(tSys(st.name))}</option>`).join('');
  modal({
    title: p ? t('编辑项目') : t('新项目'),
    wide: true,
    submitText: p ? t('保存') : t('建立'),
    body: `
      <div class="row2">
        <label>${t('分类')}<select name="sectionId">${secs.map((s) => `<option value="${s.id}" ${s.id === secId ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
        <label>${t('阶段')}<select name="stage">${stageOptions(secId, p?.stage)}</select></label>
      </div>
      <label>${t('项目名称')}<input name="title" maxlength="150" required value="${esc(p?.title || '')}" placeholder="${t('例如：ABC 公司 AI 行销内训')}"></label>
      <div class="row2">
        <label>${t('客户（可选）')}<input name="client" maxlength="150" value="${esc(p?.client || '')}"></label>
        <label>${t('截止日（可选）')}<input type="date" name="dueDate" value="${esc(p?.dueDate || '')}"></label>
      </div>
      <label>${t('负责人')}<select name="ownerId">${users.map((u) => `<option value="${u.id}" ${(p?.ownerId || state.me.id) === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <fieldset><legend>${t('参与成员')}</legend><div class="people">
        ${users.map((u) => `<label class="check person">${avatar(u, 22)}<input type="checkbox" name="members" value="${u.id}" ${p?.members.includes(u.id) ? 'checked' : ''}> ${esc(u.name)}</label>`).join('')}
      </div></fieldset>
      <label>${t('说明（可选）')}<textarea name="description" rows="4" placeholder="${t('目标、范围、注意事项…')}">${esc(p?.description || '')}</textarea></label>
      ${p ? `<label>${t('结论（结案时填写）')}<textarea name="conclusion" rows="2">${esc(p.conclusion || '')}</textarea></label>` : ''}`,
    onMount(form) {
      form.sectionId.addEventListener('change', () => { form.stage.innerHTML = stageOptions(form.sectionId.value); });
    },
    async onSubmit(form) {
      const data = {
        id: p?.id, sectionId: form.sectionId.value, stage: form.stage.value, title: form.title.value, client: form.client.value,
        dueDate: form.dueDate.value, ownerId: form.ownerId.value, description: form.description.value,
        members: [...form.querySelectorAll('input[name=members]:checked')].map((x) => x.value),
      };
      if (p) data.conclusion = form.conclusion.value;
      if (!data.title.trim()) throw new Error(t('请填写项目名称'));
      const saved = await call('projects.save', data);
      toast(p ? t('已保存') : t('已建立'));
      if (location.hash.startsWith('#/projects/p/' + saved.id)) detail(saved.id, hashQuery(), true);
      else location.hash = '/projects/p/' + saved.id;
    },
  });
}

function taskForm(x, projectId, rerender) {
  const users = activeUsers();
  const S = STATUS();
  modal({
    title: t('任务'),
    submitText: t('保存'),
    body: `
      <label>${t('任务名称')}<input name="title" maxlength="200" required value="${esc(x?.title || '')}"></label>
      <div class="row2">
        <label>${t('负责人')}<select name="assigneeId"><option value="">${t('未指派')}</option>${users.map((u) => `<option value="${u.id}" ${x?.assigneeId === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
        <label>${t('截止日')}<input type="date" name="dueDate" value="${esc(x?.dueDate || '')}"></label>
      </div>
      <label>${t('状态')}<select name="status">${Object.entries(S).map(([k, l]) => `<option value="${k}" ${(x?.status || 'todo') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>${t('备注（可选）')}<textarea name="notes" rows="3">${esc(x?.notes || '')}</textarea></label>
      ${x ? `<button type="button" class="link-btn danger-text" id="t-del">${t('删除这个任务')}</button>` : ''}`,
    onMount(form, close) {
      $('#t-del', form)?.addEventListener('click', async () => {
        try { await call('tasks.delete', { id: x.id }); close(); toast(t('已删除')); rerender(); } catch (e) { toast(e.message, 'error'); }
      });
    },
    async onSubmit(form) {
      if (!form.title.value.trim()) throw new Error(t('请填写任务名称'));
      await call('tasks.save', { id: x?.id, projectId, title: form.title.value, assigneeId: form.assigneeId.value, dueDate: form.dueDate.value, status: form.status.value, notes: form.notes.value });
      toast(t('已保存'));
      rerender();
    },
  });
}

/* ---------------- 管理分类（管理员） ---------------- */
export async function sections() {
  await load();
  if (!isAdmin()) { $('#view').innerHTML = shell('', `<div class="empty">${t('只有管理员可以进入这一页')}</div>`); bindShell(); return; }
  $('#view').innerHTML = shell('sections', `
    <div class="page-head"><div><div class="eyebrow">${t('管理员')}</div><h1>${t('管理分类')}</h1>
      <p class="muted small">${t('分类就是左边的看板（例如：企业内训、公开课、课程开发）。每个分类可以有自己的阶段。')}</p></div>
      <div class="head-actions"><button class="btn btn-primary btn-sm" id="sec-add">${icon('plus', 15)} ${t('新增项目分类')}</button></div></div>
    <div class="card table-wrap"><table class="tbl"><thead><tr><th>${t('分类')}</th><th>${t('阶段')}</th><th>${t('项目')}</th><th>${t('排序')}</th><th></th></tr></thead><tbody>
      ${D.sections.map((s) => `<tr>
        <td><i class="sw" style="background:${esc(s.color || '#6b6f76')}"></i> <b>${esc(s.name)}</b></td>
        <td><div class="stage-pills">${s.stages.map((st) => `<span class="pill">${esc(tSys(st.name))}</span>`).join('')}</div></td>
        <td>${D.projects.filter((p) => p.sectionId === s.id).length}</td><td>${s.sort}</td>
        <td class="right nowrap"><button class="btn btn-ghost btn-sm" data-edit="${s.id}">${t('编辑')}</button> <button class="btn btn-ghost btn-sm danger-text" data-del="${s.id}">${t('删除')}</button></td></tr>`).join('') || `<tr><td colspan="5" class="empty small">${t('还没有分类')}</td></tr>`}
    </tbody></table></div>`);
  bindShell();
  $('#sec-add').addEventListener('click', () => sectionForm(null));
  $('#view').querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => sectionForm(sectionOf(b.dataset.edit))));
  $('#view').querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
    const s = sectionOf(b.dataset.del);
    if (!(await confirmBox(t('删除分类「{name}」？', { name: s.name }), t('删除')))) return;
    try { await call('sections.delete', { id: s.id }); toast(t('已删除')); sections(); } catch (e) { toast(e.message, 'error'); }
  }));
}

function sectionForm(s) {
  let stages = (s?.stages || [{ id: 'open', name: '开启' }, { id: 'discuss', name: '讨论' }, { id: 'active', name: '进行中' }, { id: 'closed', name: '结案' }])
    .map((st) => ({ id: st.id, orig: st.name, name: tSys(st.name) }));
  const color = s?.color || COLORS[D.sections.length % COLORS.length];
  modal({
    title: s ? t('编辑分类') : t('新增项目分类'),
    submitText: s ? t('保存') : t('建立'),
    body: `
      <label>${t('项目分类名称')}<input name="name" maxlength="60" required value="${esc(s?.name || '')}" placeholder="${t('例如：企业内训 2026')}"></label>
      <div class="row2">
        <label>${t('颜色')}<div class="swatches">${COLORS.map((c) => `<label class="swatch"><input type="radio" name="color" value="${c}" ${c === color ? 'checked' : ''}><i style="background:${c}"></i></label>`).join('')}</div></label>
        <label>${t('排序（数字小的在上面）')}<input type="number" name="sort" value="${s?.sort ?? (D.sections.length + 1) * 10}"></label>
      </div>
      <fieldset><legend>${t('阶段（看板上的栏位，由左到右）')}</legend><div id="stages"></div>
        <button type="button" class="link-btn" id="st-add">${icon('plus', 14)} ${t('加一个阶段')}</button></fieldset>`,
    onMount(form) {
      const box = $('#stages', form);
      const draw = () => {
        box.innerHTML = stages.map((st, i) => `
          <div class="stage-edit"><span class="muted small">${i + 1}</span><input value="${esc(st.name)}" data-i="${i}" maxlength="40">
            <button type="button" class="icon-btn" data-up="${i}" ${i ? '' : 'disabled'}>${icon('up', 15)}</button>
            <button type="button" class="icon-btn" data-down="${i}" ${i < stages.length - 1 ? '' : 'disabled'}>${icon('down', 15)}</button>
            <button type="button" class="icon-btn" data-rm="${i}" ${stages.length > 1 ? '' : 'disabled'}>${icon('x', 15)}</button></div>`).join('');
        box.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', () => { stages[inp.dataset.i].name = inp.value; }));
        box.querySelectorAll('[data-up]').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.up; [stages[i - 1], stages[i]] = [stages[i], stages[i - 1]]; draw(); }));
        box.querySelectorAll('[data-down]').forEach((b) => b.addEventListener('click', () => { const i = +b.dataset.down; [stages[i + 1], stages[i]] = [stages[i], stages[i + 1]]; draw(); }));
        box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { stages.splice(+b.dataset.rm, 1); draw(); }));
      };
      draw();
      $('#st-add', form).addEventListener('click', () => { stages.push({ id: '', name: '' }); draw(); box.querySelector('input:last-of-type')?.focus(); });
    },
    async onSubmit(form) {
      if (!form.name.value.trim()) throw new Error(t('请填写项目分类名称'));
      // 没改过的预设阶段保留原文，这样中英文用户各自看到自己的语言
      const clean = stages.filter((st) => st.name.trim()).map((st) => ({ id: st.id, name: st.orig && st.name === tSys(st.orig) ? st.orig : st.name }));
      if (!clean.length) throw new Error(t('至少要有一个阶段'));
      const saved = await call('sections.save', { id: s?.id, name: form.name.value, color: form.color.value, sort: Number(form.sort.value || 0), stages: clean });
      toast(s ? t('已保存') : t('已建立'));
      if (location.hash.startsWith('#/projects/sections')) sections();
      else location.hash = '/projects/s/' + saved.id;
    },
  });
}

/* ---------------- 共用：导出 CSV ---------------- */
export function csv(name, rows) {
  const text = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
