import { t, LANG } from './i18n.js';

/** 登录后共用的资料：我是谁、成员名单、未读通知数量 */
export const state = {
  me: null,
  users: [],
  unread: 0,
  bookmarks: new Set(),
  app: { name: '', maxUploadMb: 25 },
};

export function setBoot(d) {
  state.me = d.me;
  state.users = d.users;
  state.unread = d.unread;
  state.bookmarks = new Set(d.bookmarks || []);
  state.app = d.app || state.app;
}

export function user(id) {
  return state.users.find((u) => u.id === id) || null;
}

export function userName(id) {
  return user(id)?.name || t('系统');
}

export function activeUsers() {
  return state.users.filter((u) => u.status === 'active');
}

export const canManage = () => ['admin', 'core'].includes(state.me?.role);
export const isAdmin = () => state.me?.role === 'admin';

export const ROLE_LABEL = { admin: t('管理员'), core: 'Core', member: LANG === 'en' ? 'Member' : '成员' };
export const TAGS = {
  qa: { label: 'Q&A', cls: 'tag-qa' },
  sharing: { label: 'Sharing', cls: 'tag-sharing' },
  announcement: { label: 'Announcement', cls: 'tag-ann' },
};
export const EVENT_TYPES = {
  meeting: { label: t('会议'), color: '#5b5bd6' },
  class: { label: t('课程'), color: '#0e9f6e' },
  event: { label: t('活动'), color: '#d97706' },
  function: { label: 'Function', color: '#db2777' },
};
export const AVAIL = {
  off: { label: t('请假'), color: '#ef4444' },
  teaching: { label: t('外出上课'), color: '#0891b2' },
  busy: { label: t('忙碌'), color: '#f59e0b' },
  wfh: { label: t('在家工作'), color: '#8b5cf6' },
};
export const PART = { full: t('全天'), am: t('上午'), pm: t('下午') };
