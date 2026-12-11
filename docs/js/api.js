import { CONFIG } from './config.js';
import { LANG, t, tErr } from './i18n.js';

const KEY = 'ht_session';

function store(kind) {
  try { return kind === 'local' ? window.localStorage : window.sessionStorage; } catch { return null; }
}

/** 勾「记住我」存在 localStorage（5 天）；没勾存在 sessionStorage（关掉浏览器就没了） */
export const session = {
  get() {
    for (const k of ['local', 'session']) {
      try {
        const raw = store(k)?.getItem(KEY);
        if (!raw) continue;
        const s = JSON.parse(raw);
        if (s?.expiresAt && Date.parse(s.expiresAt) > Date.now()) return s;
        store(k)?.removeItem(KEY);
      } catch { /* 忽略 */ }
    }
    return null;
  },
  set(s) {
    this.clear();
    try { store(s.remember ? 'local' : 'session')?.setItem(KEY, JSON.stringify(s)); } catch { /* 忽略 */ }
  },
  clear() {
    for (const k of ['local', 'session']) { try { store(k)?.removeItem(KEY); } catch { /* 忽略 */ } }
  },
};

export function isDemo() {
  return !CONFIG.API_URL || new URLSearchParams(location.search).has('demo');
}

let mockCall = null;

/*
 * 后台要一两秒才回。人已经换到别的页面了，旧页面要的资料就不再交出去，
 * 不然旧页面会盖在新页面上面。背景动作（上传、下载、收藏、通知…）不受影响。
 */
let page = 0;
export function newPage() { page++; }
const ANYWHERE = /^(auth|notifications|profile|bookmarks|files)\.|\.(download|upload)$/;
const READS = /^(search|bootstrap|access\.matrix)$|\.(list|get|data|items|folders|overview|upcoming)$/;
const never = () => new Promise(() => {});

/* 改了资料之后，叫后台在背景整理 Drive 文件夹和「记录」表格（不用等它） */
const TIDY = /^(projects|sections|tasks|posts|comments|events|availability|sales|users|profile)\.(save|create|update|add|delete)$|^library\.(saveFolder|deleteFolder|upload|addLink|delete)$|^files\.(folder|link|update|delete|announce)$/;
let tidyTimer = 0;
function tidyDrive() {
  clearTimeout(tidyTimer);
  tidyTimer = setTimeout(() => {
    fetch(CONFIG.API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'drive.sync', token: session.get()?.token }) }).catch(() => {});
  }, 2500);
}

export async function call(action, params = {}) {
  const body = { action, token: session.get()?.token, lang: LANG, ...params };
  const from = page;
  const left = () => page !== from && !ANYWHERE.test(action);
  let res;
  try {
    if (isDemo()) {
      mockCall = mockCall || (await import('./mock.js')).mockCall;
      res = await mockCall(body);
    } else {
      const r = await fetch(CONFIG.API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // 用 text/plain 避开跨网域预检
        body: JSON.stringify(body),
        redirect: 'follow',
      });
      res = await r.json();
    }
  } catch (e) {
    if (left() && READS.test(action)) return never();
    const err = new Error(t('连不上服务器，请检查网络后再试'));
    err.server = true;
    throw err;
  }
  if (!res.ok) {
    const e = new Error(tErr(res.error) || t('出错了'));
    e.code = res.code;
    e.server = true;
    if (res.code === 401 && action !== 'auth.login') {
      session.clear();
      window.dispatchEvent(new Event('auth:expired'));
    }
    if (left() && READS.test(action)) return never();
    throw e;
  }
  if (TIDY.test(action) && !isDemo()) tidyDrive();
  if (left() && (READS.test(action) || !document.querySelector('.modal-backdrop'))) return never();
  return res.data;
}
