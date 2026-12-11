import { CONFIG } from './config.js';
import { LANG, savedLang, setLang, t } from './i18n.js';
import { call, session, isDemo, newPage } from './api.js';
import { state, setBoot, ROLE_LABEL, isAdmin } from './store.js';
import { $, esc, avatar, ago, toast, loading, errorView, modal, confirmBox } from './util.js';
import * as discussion from './views/discussion.js';
import * as library from './views/library.js';
import * as calendar from './views/calendar.js';
import * as members from './views/members.js';
import * as admin from './views/admin.js';
import * as access from './views/access.js';
import * as projects from './views/projects.js';
import * as sales from './views/sales.js';
import * as inbox from './views/inbox.js';
import * as search from './views/search.js';
import { icon } from './icons.js';
import { toggleTheme } from './theme.js';

const app = $('#app');
document.title = CONFIG.APP_NAME;

const NAV = [
  { path: '/discussion', label: t('讨论区'), icon: 'chat' },
  { path: '/library', label: t('资料库'), icon: 'folder' },
  { path: '/projects', label: t('项目'), icon: 'check' },
  { path: '/sales', label: t('业绩'), icon: 'chart' },
  { path: '/calendar', label: t('日历'), icon: 'calendar' },
  { path: '/members', label: t('成员'), icon: 'users' },
];

const ROUTES = [
  [/^\/discussion$/, (m, q) => discussion.list(q)],
  [/^\/post\/(\w+)$/, (m) => discussion.detail(m[1])],
  [/^\/library(?:\/(\w+))?$/, (m, q) => library.view(m[1], q)],
  [/^\/calendar$/, (m, q) => calendar.view(q)],
  [/^\/members$/, () => members.view()],
  [/^\/admin$/, () => admin.view()],
  [/^\/admin\/access$/, () => access.view()],
  [/^\/projects$/, () => projects.dashboard()],
  [/^\/projects\/mine$/, (m, q) => projects.mine(q)],
  [/^\/projects\/tasks$/, (m, q) => projects.allTasks(q)],
  [/^\/projects\/all$/, (m, q) => projects.allProjects(q)],
  [/^\/projects\/sections$/, () => projects.sections()],
  [/^\/projects\/s\/(\w+)$/, (m, q) => projects.section(m[1], q)],
  [/^\/projects\/p\/(\w+)$/, (m, q) => projects.detail(m[1], q)],
  [/^\/sales$/, (m, q) => sales.view(q)],
  [/^\/inbox$/, (m, q) => inbox.view(q)],
  [/^\/search$/, (m, q) => search.view(q)],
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
  if (!savedLang()) return showLanguagePicker();
  if (!session.get()) return showLogin();
  app.innerHTML = loading();
  try {
    setBoot(await call('bootstrap'));
  } catch (e) {
    if (e.code === 401) return showLogin();
    app.innerHTML = errorView(e);
    return;
  }
  // 把介面语言记到后台，通知 / email 才会用同一种语言
  if (!isDemo() && state.me.lang !== LANG) call('profile.update', { lang: LANG }).then((u) => (state.me.lang = u.lang)).catch(() => {});
  renderShell();
  route();
  startPolling();
}

/* ---------------- 选择语言（第一次打开时） ---------------- */
function showLanguagePicker() {
  app.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <h1 class="brand-big" aria-label="${esc(CONFIG.APP_NAME)}">${wordmark()}<span class="brand-rule"><i></i><b></b><i></i></span></h1>
        <p class="muted">Choose your language · 选择语言</p>
        <div class="lang-choices">
          <button class="lang-choice" data-lang="en"><b>English</b><small>Continue in English</small></button>
          <button class="lang-choice" data-lang="zh"><b>中文</b><small>使用中文介面</small></button>
        </div>
        <p class="muted small">You can change this later · 之后可以随时切换</p>
      </div>
    </div>`;
  app.querySelectorAll('.lang-choice').forEach((b) => b.addEventListener('click', () => switchLang(b.dataset.lang)));
}

/** 换语言：存起来、同步到后台，然后重新载入 */
async function switchLang(l) {
  setLang(l);
  if (state.me && !isDemo()) { try { await call('profile.update', { lang: l }); } catch { /* 忽略 */ } }
  location.reload();
}

/** 品牌字样：手写风格字体（Patrick Hand，接近公司 logo 的笔触），hub 用 logo 的蓝色 */
function wordmark() {
  return '<span class="wm">humandy <span class="wm-hub">hub</span></span>';
}

function langSwitchLink() {
  return LANG === 'en'
    ? '<button class="link-btn lang-switch" data-lang="zh">中文</button>'
    : '<button class="link-btn lang-switch" data-lang="en">English</button>';
}

window.addEventListener('hashchange', () => { if (state.me) route(); });
window.addEventListener('auth:expired', () => {
  if (!state.me) return;
  state.me = null;
  toast(t('登录已过期，请重新登录'), 'error');
  showLogin();
});

// 没有另外处理的失败（例如后台忙碌）：一律让人看得到原因，不要按了没反应
window.addEventListener('unhandledrejection', (e) => { if (e.reason?.server && e.reason.code !== 401) toast(e.reason.message, 'error'); });

/* ---------------- 登录 ---------------- */
function showLogin() {
  stopPolling();
  state.me = null;
  const demo = isDemo();
  app.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <h1 class="brand-big" aria-label="${esc(CONFIG.APP_NAME)}">${wordmark()}<span class="brand-rule"><i></i><b></b><i></i></span></h1>
        <p class="muted">${t('团队内部平台 · 只限核心成员')}</p>
        ${demo ? `<div class="demo-banner">${t('演示模式：资料只存在这台电脑的浏览器，不会连到 Google。选一个身份进去看看。')}</div>
          <div id="demo-users" class="demo-users">${loading()}</div>`
        : `<div id="gbtn" class="gbtn"></div>`}
        <label class="remember"><input type="checkbox" id="remember" checked> ${t('记住我 5 天')} <span class="muted">${t('（共用电脑请不要勾）')}</span></label>
        <div id="login-error" class="login-error" hidden></div>
        <p class="muted small">${t('没办法登录？请联系管理员确认你的 Google email 已加入名单。')}</p>
        <div class="login-tools"><span class="login-lang">${icon('globe', 15)} ${langSwitchLink()}</span><button class="link-btn theme-btn" id="login-theme" title="${t('切换日间 / 夜间外观')}">${icon('sun', 15, 'ic-sun')}${icon('moon', 15, 'ic-moon')} ${t('外观')}</button></div>
      </div>
    </div>`;
  app.querySelector('.lang-switch').addEventListener('click', (e) => switchLang(e.currentTarget.dataset.lang));
  $('#login-theme').addEventListener('click', () => toggleTheme());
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
  if (!CONFIG.GOOGLE_CLIENT_ID) return fail(new Error(t('还没设定 GOOGLE_CLIENT_ID（js/config.js）')));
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
    google.accounts.id.renderButton($('#gbtn'), { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', locale: LANG === 'en' ? 'en' : 'zh_CN', width: 280 });
  }).catch(() => fail(new Error(t('Google 登录载入失败，请检查网络'))));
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
    ${isDemo() ? `<div class="demo-strip">${t('演示模式 · 资料只存在这台电脑 · ')}<a href="#" id="demo-reset">${t('重设演示资料')}</a></div>` : ''}
    <header class="topbar">
      <div class="topbar-inner">
        <a href="#/discussion" class="brand" aria-label="${esc(CONFIG.APP_NAME)}">${wordmark()}</a>
        <nav class="tabs" id="tabs">
          ${NAV.map((n) => `<a href="#${n.path}" data-path="${n.path}">${icon(n.icon, 17)}<span>${n.label}</span></a>`).join('')}
        </nav>
        <div class="top-actions">
          <a class="icon-btn" href="#/search" aria-label="${t('搜索')}" title="${t('搜索')}">${icon('search', 20)}</a>
          <a class="icon-btn" href="#/inbox" aria-label="${t('收件匣')}" title="${t('收件匣（提到我的、收藏、待确认公告）')}">${icon('inbox', 20)}</a>
          <button class="icon-btn theme-btn" id="theme-btn" aria-label="${t('切换日间 / 夜间外观')}" title="${t('切换日间 / 夜间外观')}">${icon('sun', 19, 'ic-sun')}${icon('moon', 19, 'ic-moon')}</button>
          <button class="icon-btn bell" id="bell" aria-label="${t('通知')}">${icon('bell', 20)}<span class="badge" id="badge" hidden></span></button>
          <button class="me-btn" id="me-btn" aria-label="${t('我的账号')}">${avatar(me, 32)}</button>
        </div>
      </div>
    </header>
    <main id="view" class="container"></main>
    <div id="notif-panel" class="dropdown notif-panel" hidden></div>
    <div id="me-menu" class="dropdown me-menu" hidden>
      <div class="me-head">${avatar(me, 40)}<div><b>${esc(me.name)}</b><br><small class="muted">${esc(me.email)}</small><br><span class="role role-${me.role}">${ROLE_LABEL[me.role]}</span></div></div>
      <a href="#/members?edit=me">${t('编辑我的资料')}</a>
      ${isAdmin() ? `<a href="#/admin">${t('成员管理（管理员）')}</a>` : ''}
      <button id="lang-btn">${icon('globe', 16)} ${LANG === 'en' ? '中文' : 'English'}</button>
      <button id="logout">${t('登出')}</button>
      <button id="logout-all" class="danger-text">${t('登出所有设备')}</button>
    </div>`;
  updateBadge();
  $('#bell').addEventListener('click', (e) => { e.stopPropagation(); toggleNotif(); });
  $('#me-btn').addEventListener('click', (e) => { e.stopPropagation(); $('#notif-panel').hidden = true; $('#me-menu').hidden = !$('#me-menu').hidden; });
  $('#me-menu').addEventListener('click', (e) => { if (e.target.closest('a')) $('#me-menu').hidden = true; });
  $('#lang-btn').addEventListener('click', () => switchLang(LANG === 'en' ? 'zh' : 'en'));
  $('#theme-btn').addEventListener('click', () => toggleTheme());
  $('#logout').addEventListener('click', () => logout(false));
  $('#logout-all').addEventListener('click', async () => {
    if (await confirmBox(t('所有手机、电脑上的登录都会被登出，包括这一台。确定吗？'), t('全部登出'))) logout(true);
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
  newPage();
  const np = $('#notif-panel'); if (np) np.hidden = true;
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
      <div class="panel-head"><b>${t('通知')}</b>${d.unread ? `<button class="link-btn" id="read-all">${t('全部标为已读')}</button>` : ''}</div>
      <div class="panel-list">
        ${d.items.length ? d.items.map((n) => `
          <a class="notif ${n.read ? '' : 'unread'}" href="#${esc(n.link || '/discussion')}" data-id="${n.id}">
            <div class="two-lang">${esc(n.text)}</div><small class="muted">${ago(n.createdAt)}</small>
          </a>`).join('') : `<div class="empty small">${t('还没有通知')}</div>`}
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
      if (d.unread > state.unread) toast(t('你有新通知'));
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
