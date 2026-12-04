import { CONFIG } from './config.js';
import { call, session, isDemo } from './api.js';
import { state, setBoot, ROLE_LABEL, isAdmin } from './store.js';
import { $, esc, avatar, ago, toast, loading, errorView, modal, confirmBox } from './util.js';
import * as discussion from './views/discussion.js';
import * as library from './views/library.js';
import * as calendar from './views/calendar.js';
import * as members from './views/members.js';
import * as admin from './views/admin.js';

const app = $('#app');
document.title = CONFIG.APP_NAME;

const NAV = [
  { path: '/discussion', label: '讨论区', icon: '💬' },
  { path: '/library', label: '资料库', icon: '📁' },
  { path: '/projects', label: '项目', icon: '✅' },
  { path: '/calendar', label: '日历', icon: '📅' },
  { path: '/members', label: '成员', icon: '👥' },
];

const ROUTES = [
  [/^\/discussion$/, (m, q) => discussion.list(q)],
  [/^\/post\/(\w+)$/, (m) => discussion.detail(m[1])],
  [/^\/library(?:\/(\w+))?$/, (m) => library.view(m[1])],
  [/^\/calendar$/, (m, q) => calendar.view(q)],
  [/^\/members$/, () => members.view()],
  [/^\/admin$/, () => admin.view()],
  [/^\/projects$/, () => projectsSoon()],
];

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/discussion';
  const [path, qs] = raw.split('?');
  return { path, query: new URLSearchParams(qs || '') };
}

export function go(hash) {
  location.hash = hash;
}

/* ---------------- 启动 ---------------- */
async function start() {
  if (!session.get()) return showLogin();
  app.innerHTML = loading();
  try {
    setBoot(await call('bootstrap'));
  } catch (e) {
    if (e.code === 401) return showLogin();
    app.innerHTML = errorView(e);
    return;
  }
  renderShell();
  route();
  startPolling();
}

window.addEventListener('hashchange', () => { if (state.me) route(); });
window.addEventListener('auth:expired', () => {
  if (!state.me) return;
  state.me = null;
  toast('登录已过期，请重新登录', 'error');
  showLogin();
});

/* ---------------- 登录 ---------------- */
function showLogin() {
  stopPolling();
  state.me = null;
  const demo = isDemo();
  app.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <div class="brand-big">${esc(CONFIG.APP_NAME)}</div>
        <p class="muted">团队内部平台 · 只限团队成员</p>
        ${demo ? `<div class="demo-banner">演示模式：资料只存在这台电脑的浏览器，不会连到 Google。选一个身份进去看看。</div>
          <div id="demo-users" class="demo-users">${loading()}</div>`
        : `<div id="gbtn" class="gbtn"></div>`}
        <label class="remember"><input type="checkbox" id="remember" checked> 记住我 5 天 <span class="muted">（共用电脑请不要勾）</span></label>
        <div id="login-error" class="login-error" hidden></div>
        <p class="muted small">没办法登录？请联系管理员确认你的 Google email 已加入名单。</p>
      </div>
    </div>`;
  const remember = () => $('#remember').checked;
  const fail = (e) => { const el = $('#login-error'); el.textContent = e.message; el.hidden = false; };
  const done = (d) => { session.set(d); start(); };

  if (demo) {
    import('./mock.js').then(({ demoUsers }) => {
      $('#demo-users').innerHTML = demoUsers().map((u) => `
        <button class="demo-user" data-id="${u.id}">${avatar(u, 32)}<span><b>${esc(u.name)}</b><br><small>${ROLE_LABEL[u.role]}</small></span></button>`).join('');
      $('#demo-users').addEventListener('click', async (e) => {
        const b = e.target.closest('.demo-user');
        if (!b) return;
        try { done(await call('auth.login', { demoUserId: b.dataset.id, remember: remember() })); } catch (err) { fail(err); }
      });
    });
    return;
  }
  if (!CONFIG.GOOGLE_CLIENT_ID) return fail(new Error('还没设定 GOOGLE_CLIENT_ID（js/config.js）'));
  loadGoogle().then(() => {
    google.accounts.id.initialize({
      client_id: CONFIG.GOOGLE_CLIENT_ID,
      callback: async (resp) => {
        try {
          done(await call('auth.login', { idToken: resp.credential, remember: remember(), device: navigator.userAgent }));
        } catch (err) { fail(err); }
      },
      ux_mode: 'popup',
    });
    google.accounts.id.renderButton($('#gbtn'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: 'zh_CN', width: 280 });
  }).catch(() => fail(new Error('Google 登录载入失败，请检查网络')));
}

function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

async function logout(all = false) {
  try { await call(all ? 'auth.logoutAll' : 'auth.logout'); } catch { /* 忽略 */ }
  session.clear();
  try { window.google?.accounts?.id?.disableAutoSelect(); } catch { /* 忽略 */ }
  location.hash = '';
  showLogin();
}

/* ---------------- 外框 ---------------- */
function renderShell() {
  const me = state.me;
  app.innerHTML = `
    ${isDemo() ? '<div class="demo-strip">演示模式 · 资料只存在这台电脑 · <a href="#" id="demo-reset">重设演示资料</a></div>' : ''}
    <header class="topbar">
      <div class="topbar-inner">
        <a href="#/discussion" class="brand">${esc(CONFIG.APP_NAME)}</a>
        <div class="top-actions">
          <button class="icon-btn bell" id="bell" aria-label="通知">🔔<span class="badge" id="badge" hidden></span></button>
          <button class="me-btn" id="me-btn" aria-label="我的账号">${avatar(me, 32)}</button>
        </div>
      </div>
      <nav class="tabs" id="tabs">
        ${NAV.map((n) => `<a href="#${n.path}" data-path="${n.path}"><span class="tab-icon">${n.icon}</span>${n.label}</a>`).join('')}
      </nav>
    </header>
    <main id="view" class="container"></main>
    <div id="notif-panel" class="dropdown notif-panel" hidden></div>
    <div id="me-menu" class="dropdown me-menu" hidden>
      <div class="me-head">${avatar(me, 40)}<div><b>${esc(me.name)}</b><br><small class="muted">${esc(me.email)} · ${ROLE_LABEL[me.role]}</small></div></div>
      <a href="#/members?edit=me">编辑我的资料</a>
      ${isAdmin() ? '<a href="#/admin">成员管理（管理员）</a>' : ''}
      <button id="logout">登出</button>
      <button id="logout-all" class="danger-text">登出所有设备</button>
    </div>`;
  updateBadge();
  $('#bell').addEventListener('click', (e) => { e.stopPropagation(); toggleNotif(); });
  $('#me-btn').addEventListener('click', (e) => { e.stopPropagation(); $('#notif-panel').hidden = true; $('#me-menu').hidden = !$('#me-menu').hidden; });
  $('#me-menu').addEventListener('click', (e) => { if (e.target.closest('a')) $('#me-menu').hidden = true; });
  $('#logout').addEventListener('click', () => logout(false));
  $('#logout-all').addEventListener('click', async () => {
    if (await confirmBox('所有手机、电脑上的登录都会被登出，包括这一台。确定吗？', '全部登出')) logout(true);
  });
  $('#demo-reset')?.addEventListener('click', async (e) => {
    e.preventDefault();
    const { resetDemo } = await import('./mock.js');
    resetDemo();
    session.clear();
    location.hash = '';
    location.reload();
  });
}

document.addEventListener('click', (e) => {
  const np = $('#notif-panel');
  const mm = $('#me-menu');
  if (np && !e.target.closest('#notif-panel')) np.hidden = true;
  if (mm && !e.target.closest('#me-menu')) mm.hidden = true;
});

async function route() {
  const { path, query } = parseHash();
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('active', path.startsWith(a.dataset.path) || (a.dataset.path === '/discussion' && path.startsWith('/post'))));
  const view = $('#view');
  if (!view) return;
  for (const [re, fn] of ROUTES) {
    const m = path.match(re);
    if (m) {
      view.innerHTML = loading();
      window.scrollTo(0, 0);
      try { await fn(m, query); } catch (e) { if (e.code !== 401) view.innerHTML = errorView(e); }
      return;
    }
  }
  go('/discussion');
}

function projectsSoon() {
  $('#view').innerHTML = `
    <div class="empty big">
      <div style="font-size:42px">✅</div>
      <h2>项目看板 · 第 2 版推出</h2>
      <p class="muted">提出 → 讨论中 → 进行中 → 已结案 / 已放弃。<br>每个项目有负责人、截止日；结案时要写一句结论。<br>会议记录里的行动事项也能一键变成项目任务。</p>
      <p class="muted">在那之前，请先在讨论区发帖讨论。</p>
    </div>`;
}

/* ---------------- 通知 ---------------- */
function updateBadge() {
  const b = $('#badge');
  if (!b) return;
  b.hidden = !state.unread;
  b.textContent = state.unread > 99 ? '99+' : state.unread;
}

async function toggleNotif() {
  const panel = $('#notif-panel');
  $('#me-menu').hidden = true;
  if (!panel.hidden) { panel.hidden = true; return; }
  panel.hidden = false;
  panel.innerHTML = loading();
  try {
    const d = await call('notifications.list');
    state.unread = d.unread;
    updateBadge();
    panel.innerHTML = `
      <div class="panel-head"><b>通知</b>${d.unread ? '<button class="link-btn" id="read-all">全部标为已读</button>' : ''}</div>
      <div class="panel-list">
        ${d.items.length ? d.items.map((n) => `
          <a class="notif ${n.read ? '' : 'unread'}" href="#${esc(n.link || '/discussion')}" data-id="${n.id}">
            <div>${esc(n.text)}</div><small class="muted">${ago(n.createdAt)}</small>
          </a>`).join('') : '<div class="empty small">还没有通知</div>'}
      </div>`;
    $('#read-all', panel)?.addEventListener('click', async (e) => {
      e.stopPropagation();
      await call('notifications.read', {});
      state.unread = 0;
      updateBadge();
      panel.hidden = true;
    });
    panel.querySelectorAll('.notif.unread').forEach((a) => a.addEventListener('click', () => {
      call('notifications.read', { ids: [a.dataset.id] }).catch(() => {});
      state.unread = Math.max(0, state.unread - 1);
      updateBadge();
      panel.hidden = true;
    }));
    panel.querySelectorAll('.notif').forEach((a) => a.addEventListener('click', () => (panel.hidden = true)));
  } catch (e) {
    panel.innerHTML = errorView(e);
  }
}

let timer = null;
function startPolling() {
  stopPolling();
  timer = setInterval(async () => {
    if (document.hidden || !state.me) return;
    try {
      const d = await call('notifications.list');
      if (d.unread > state.unread) toast('你有新通知');
      state.unread = d.unread;
      updateBadge();
    } catch { /* 忽略 */ }
  }, 60000);
}
function stopPolling() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function refreshBadge(n) {
  state.unread = n;
  updateBadge();
}

export { modal };
start();
