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

export async function call(action, params = {}) {
  const body = { action, token: session.get()?.token, lang: LANG, ...params };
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
    throw new Error(t('连不上服务器，请检查网络后再试'));
  }
  if (!res.ok) {
    const e = new Error(tErr(res.error) || t('出错了'));
    e.code = res.code;
    if (res.code === 401 && action !== 'auth.login') {
      session.clear();
      window.dispatchEvent(new Event('auth:expired'));
    }
    throw e;
  }
  return res.data;
}
