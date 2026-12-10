import { call } from '../api.js';
import { state, user, userName, activeUsers, isAdmin } from '../store.js';
import { $, esc, avatar, fmt, todayStr, addDays, renderBody, modal, confirmBox, toast, attachMentions, ago } from '../util.js';
import { t } from '../i18n.js';
import { icon } from '../icons.js';
import { rank } from './access.js';
import { saveBtn, bindSaveBtns } from '../bookmarks.js';

/* 项目管理：概览 / 我的任务 / 全部任务 / 各分类看板 / 项目详情 / 管理分类 */

const STATUS = () => ({ todo: t('待办'), doing: t('进行中'), done: t('完成') });
const COLORS = ['#a87420', '#2f5d9e', '#2e7d5b', '#8a3b5c', '#5b4a9e', '#b4532a', '#3f6f78', '#6b6f76'];
let D = null; // projects.overview 的结果

async function load() {
  D = await call('projects.overview');
  return D;
}
const sectionOf = (id) => D.sections.find((s) => s.id === id);
const projectOf = (id) => D.projects.find((p) => p.id === id);
const stageName = (sec, id) => t(sec?.stages.find((s) => s.id === id)?.name || id || '');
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

/* ---------------- 概览 ---------------- */
export async function dashboard() {
  await load();
  const me = state.me.id;
  const today = todayStr();
  const week = addDays(today, 7);
  const openProjects = D.projects.filter((p) => !isClosed(p));
  const myOpen = D.tasks.filter((x) => x.assigneeId === me && x.status !== 'done');
  const late = D.tasks.filter((x) => overdue(x.dueDate, x.status === 'done'));
  const soon = D.tasks.filter((x) => x.status !== 'done' && x.dueDate && x.dueDate >= today && x.dueDate <= week);
  const stat = (n, label, sub, href, cls = '') => `<a class="stat stat-link ${cls}" href="${href}"><div class="stat-n">${n}</div><div class="stat-l">${label}</div>${sub ? `<div class="stat-s">${sub}</div>` : ''}<span class="stat-go">${t('查看')} →</span></a>`;
  const myList = myOpen.sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1).slice(0, 8);
  const upcoming = openProjects.filter((p) => p.dueDate).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1)).slice(0, 6);
  $('#view').innerHTML = shell('dash', `
    <div class="page-head"><div><div class="eyebrow">${t('项目')}</div><h1>${t('概览')}</h1></div></div>
    <div class="stats">
      ${stat(openProjects.length, t('进行中的项目'), t('共 {n} 个项目', { n: D.projects.length }), '#/projects/all')}
      ${stat(myOpen.length, t('我的待办任务'), '', '#/projects/mine')}
      ${stat(late.length, t('逾期任务'), '', '#/projects/tasks?due=late&view=list', late.length ? 'warn' : '')}
      ${stat(soon.length, t('7 天内到期'), '', '#/projects/tasks?due=week&view=list')}
    </div>
    <div class="dash-grid">
      <div class="card pad">
        <div class="card-head"><h3>${t('我的待办')}</h3><a href="#/projects/mine" class="link-btn small">${t('全部')} →</a></div>
        ${myList.length ? `<div class="task-rows">${myList.map((x) => taskRow(x, true)).join('')}</div>` : `<p class="muted small">${t('没有待办任务，做得好！')}</p>`}
      </div>
      <div class="card pad">
        <div class="card-head"><h3>${t('即将到期的项目')}</h3></div>
        ${upcoming.length ? upcoming.map((p) => `
          <a class="mini-row" href="#/projects/p/${p.id}"><span class="grow"><b>${esc(p.title)}</b><br><small class="muted">${esc(sectionOf(p.sectionId)?.name || '')} · ${esc(stageName(sectionOf(p.sectionId), p.stage))}</small></span>${dueText(p.dueDate)}</a>`).join('') : `<p class="muted small">${t('没有设定截止日的项目')}</p>`}
      </div>
    </div>
    <h3 class="section-title">${t('各分类状态')}</h3>
    <div class="sec-status">
      ${D.sections.map((s) => {
        const ps = D.projects.filter((p) => p.sectionId === s.id);
        return `<a class="card pad sec-card" href="#/projects/s/${s.id}">
          <div class="sec-card-head"><i class="sw" style="background:${esc(s.color || '#6b6f76')}"></i><b>${esc(s.name)}</b><small class="muted">${t('{n} 个项目', { n: ps.length })}</small></div>
          <div class="stage-bar">${s.stages.map((st) => { const n = ps.filter((p) => p.stage === st.id).length; return n ? `<span style="flex:${n};background:${esc(s.color || '#6b6f76')}" title="${esc(t(st.name))}: ${n}"></span>` : ''; }).join('') || '<span class="empty-bar"></span>'}</div>
          <div class="stage-list">${s.stages.map((st) => `<span>${esc(t(st.name))} <b>${ps.filter((p) => p.stage === st.id).length}</b></span>`).join('')}</div>
        </a>`;
      }).join('') || `<div class="card pad muted">${isAdmin() ? t('先到「管理分类」建立第一个分类。') : t('还没有分类，请联系管理员建立')}</div>`}
    </div>`);
  bindShell();
  bindTaskRows($('#view'), dashboard);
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
    <div class="card table-wrap"><table class="tbl"><thead><tr><th>${t('项目')}</th><th>${t('分类')}</th><th>${t('阶段')}</th><th>${t('负责人')}</th><th>${t('任务进度')}</th><th>${t('截止日')}</th></tr></thead><tbody>
      ${list.map((p) => { const s = sectionOf(p.sectionId); const pr = progress(p.id); return `<tr>
        <td><a href="#/projects/p/${p.id}"><b>${esc(p.title)}</b></a>${p.client ? `<br><small class="muted">${esc(p.client)}</small>` : ''}</td>
        <td><span class="person"><i class="sw" style="background:${esc(s?.color || '#6b6f76')}"></i>${esc(s?.name || '')}</span></td>
        <td><span class="pill">${esc(stageName(s, p.stage))}</span></td><td>${esc(userName(p.ownerId))}</td>
        <td>${pr.total ? `${pr.done}/${pr.total}` : '<span class="muted">—</span>'}</td>
        <td>${dueText(p.dueDate, isClosed(p)) || '<span class="muted">—</span>'}</td></tr>`; }).join('') || `<tr><td colspan="6" class="empty small">${t('没有项目')}</td></tr>`}
    </tbody></table></div>`);
  bindShell();
  $('#export').addEventListener('click', () => csv('projects.csv', [[t('项目'), t('客户'), t('分类'), t('阶段'), t('负责人'), t('任务进度'), t('截止日')],
    ...list.map((p) => { const s = sectionOf(p.sectionId); const pr = progress(p.id); return [p.title, p.client, s?.name, stageName(s, p.stage), userName(p.ownerId), `${pr.done}/${pr.total}`, p.dueDate]; })]));
}

/* ---------------- 全部任务 ---------------- */
export async function allTasks(query) {
  await load();
  const view = query.get('view') === 'list' ? 'list' : 'board';
  const f = { who: query.get('who') || '', sec: query.get('sec') || '', q: (query.get('q') || '').toLowerCase(), due: query.get('due') || '' };
  const today = todayStr();
  const week = addDays(today, 7);
  let list = D.tasks.filter((x) => {
    const p = projectOf(x.projectId);
    if (f.due === 'late' && !overdue(x.dueDate, x.status === 'done')) return false;
    if (f.due === 'week' && !(x.status !== 'done' && x.dueDate && x.dueDate >= today && x.dueDate <= week)) return false;
    if (f.who === 'none' ? x.assigneeId : f.who && x.assigneeId !== f.who) return false;
    if (f.sec && p?.sectionId !== f.sec) return false;
    if (f.q && !(x.title + ' ' + (p?.title || '')).toLowerCase().includes(f.q)) return false;
    return true;
  });
  list.sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1);
  const qs = (patch) => '#/projects/tasks?' + new URLSearchParams({ ...{ view, who: f.who, sec: f.sec, due: f.due, q: query.get('q') || '' }, ...patch }).toString();
  const dueLabel = { late: t('逾期任务'), week: t('7 天内到期') }[f.due];
  const S = STATUS();
  $('#view').innerHTML = shell('tasks', `
    <div class="page-head"><div><div class="eyebrow">${t('项目')}</div><h1>${t('全部任务')}</h1><p class="muted small">${t('{n} 个任务', { n: list.length })}${dueLabel ? ` · <span class="filter-chip">${dueLabel} <a href="${qs({ due: '' })}" title="${t('清除筛选')}">${icon('x', 12)}</a></span>` : ''}</p></div>
      <div class="head-actions">
        <button class="btn btn-ghost btn-sm" id="export">${icon('download', 15)} ${t('导出 CSV')}</button>
        <div class="toggle"><a class="${view === 'board' ? 'active' : ''}" href="${qs({ view: 'board' })}">${icon('board', 15)} ${t('看板')}</a><a class="${view === 'list' ? 'active' : ''}" href="${qs({ view: 'list' })}">${icon('list', 15)} ${t('列表')}</a></div>
      </div></div>
    <div class="filters">
      <label class="search">${icon('search', 15)}<input id="q" placeholder="${t('搜寻任务或项目')}" value="${esc(query.get('q') || '')}"></label>
      <select id="who"><option value="">${t('所有负责人')}</option><option value="none" ${f.who === 'none' ? 'selected' : ''}>${t('未指派')}</option>${activeUsers().map((u) => `<option value="${u.id}" ${f.who === u.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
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
          <div class="col" data-drop="${esc(st.id)}"><div class="col-head"><i class="st-dot" style="background:${esc(s.color || '#6b6f76')}"></i>${esc(t(st.name))}<small>${col.length}</small></div>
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

/* ---------------- 项目详情 ---------------- */
export async function detail(id) {
  const [d] = await Promise.all([call('projects.get', { id }), load()]);
  const p = d.project;
  const s = d.section;
  D.tasks = D.tasks.filter((x) => x.projectId !== id).concat(d.tasks);
  const last = s.stages[s.stages.length - 1];
  const pr = progress(id);
  const people = [p.ownerId, ...p.members.filter((m) => m !== p.ownerId)];
  const openTasks = d.tasks.filter((x) => x.status !== 'done').sort((a, b) => (a.dueDate || '9999') < (b.dueDate || '9999') ? -1 : 1);
  const doneTasks = d.tasks.filter((x) => x.status === 'done');
  $('#view').innerHTML = shell('s:' + s.id, `
    <a class="back" href="#/projects/s/${s.id}">${icon('arrowLeft', 15)} ${esc(s.name)}</a>
    <div class="page-head"><div>${p.client ? `<div class="eyebrow">${esc(p.client)}</div>` : ''}<h1>${esc(p.title)}</h1></div>
      <div class="head-actions">${saveBtn('project', p.id)}${p.canEdit ? `<button class="btn btn-ghost btn-sm" id="p-edit">${icon('edit', 15)} ${t('编辑')}</button>` : ''}
        ${p.canDelete ? `<button class="btn btn-ghost btn-sm danger-text" id="p-del">${icon('trash', 15)}</button>` : ''}</div></div>
    <div class="stage-track">${s.stages.map((st, i) => {
      const idx = s.stages.findIndex((x) => x.id === p.stage);
      return `<button class="stage-step ${i < idx ? 'past' : ''} ${i === idx ? 'current' : ''}" data-stage="${esc(st.id)}" ${p.canEdit ? '' : 'disabled'}><span>${i + 1}</span>${esc(t(st.name))}</button>`;
    }).join('')}</div>
    <div class="detail-grid">
      <div>
        ${p.description ? `<div class="card pad body">${renderBody(p.description, state.users)}</div>` : ''}
        ${p.conclusion || p.stage === last.id ? `<div class="card pad conclusion"><h5>${t('结论')}</h5>${p.conclusion ? `<div class="body">${esc(p.conclusion)}</div>` : `<p class="muted small">${t('结案时请写一句结论（按「编辑」）。')}</p>`}</div>` : ''}
        <div class="card pad">
          <div class="card-head"><h3>${t('任务清单')} <small class="muted">${pr.done}/${pr.total}</small></h3></div>
          ${pr.total ? `<div class="kc-progress big"><span style="width:${pr.pct}%"></span></div>` : ''}
          <div class="task-rows">${openTasks.map((x) => taskRow(x, false)).join('')}</div>
          ${p.canEdit ? `
            <form class="task-add" id="task-add">
              <input name="title" placeholder="${t('新增任务…')}" maxlength="200">
              <select name="assigneeId"><option value="">${t('负责人')}</option>${activeUsers().map((u) => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select>
              <input type="date" name="dueDate">
              <button class="btn btn-primary btn-sm" type="submit">${icon('plus', 15)}</button>
            </form>` : ''}
          ${doneTasks.length ? `<details class="done-list"><summary>${t('已完成 {n} 个', { n: doneTasks.length })}</summary><div class="task-rows">${doneTasks.map((x) => taskRow(x, false)).join('')}</div></details>` : ''}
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
          <dt>${t('阶段')}</dt><dd><span class="pill">${esc(t(s.stages.find((x) => x.id === p.stage)?.name || ''))}</span></dd>
          <dt>${t('负责人')}</dt><dd class="person">${avatar(user(p.ownerId), 24)} ${esc(userName(p.ownerId))}</dd>
          <dt>${t('参与成员')}</dt><dd>${people.length > 1 ? people.slice(1).map((m) => `<div class="person">${avatar(user(m), 22)} ${esc(userName(m))}</div>`).join('') : '<span class="muted">—</span>'}</dd>
          <dt>${t('客户')}</dt><dd>${esc(p.client || '—')}</dd>
          <dt>${t('截止日')}</dt><dd>${p.dueDate ? dueText(p.dueDate, p.stage === last.id) : '—'}</dd>
          <dt>${t('建立于')}</dt><dd class="small muted">${esc(userName(p.createdBy))} · ${esc(fmt.short(p.createdAt))}</dd>
        </dl>
      </aside>
    </div>`);
  bindShell(s.id);
  const v = $('#view');
  const again = () => detail(id);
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
  $('#task-add')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.title.value.trim()) return f.title.focus();
    try {
      await call('tasks.save', { projectId: id, title: f.title.value, assigneeId: f.assigneeId.value, dueDate: f.dueDate.value });
      again();
    } catch (err) { toast(err.message, 'error'); }
  });
  bindTaskRows(v, again);
  const form = $('#cform');
  attachMentions(form.body, () => state.users);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!form.body.value.trim()) return;
    try { await call('comments.create', { parentType: 'project', parentId: id, body: form.body.value }); again(); } catch (err) { toast(err.message, 'error'); }
  });
  v.querySelectorAll('[data-delc]').forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmBox(t('确定删除这则留言？'), t('删除')))) return;
    await call('comments.delete', { id: b.dataset.delc });
    again();
  }));
}

/* ---------------- 表单 ---------------- */
function projectForm(p, sectionId) {
  const users = activeUsers();
  // 只列出可以新增项目的分类（编辑时保留项目原本的分类）
  const secs = D.sections.filter((s) => can(s, 'contribute') || s.id === p?.sectionId);
  const secId = p?.sectionId || sectionId || secs[0]?.id;
  const stageOptions = (sid, cur) => (sectionOf(sid)?.stages || []).map((st) => `<option value="${esc(st.id)}" ${cur === st.id ? 'selected' : ''}>${esc(t(st.name))}</option>`).join('');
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
      if (location.hash === '#/projects/p/' + saved.id) detail(saved.id);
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
        <td><div class="stage-pills">${s.stages.map((st) => `<span class="pill">${esc(t(st.name))}</span>`).join('')}</div></td>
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
    .map((st) => ({ id: st.id, orig: st.name, name: t(st.name) }));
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
      const clean = stages.filter((st) => st.name.trim()).map((st) => ({ id: st.id, name: st.orig && st.name === t(st.orig) ? st.orig : st.name }));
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
