/**
 * ===== 第一次设定时要填的地方 =====
 * 1. ADMIN_EMAILS：第一批管理员的 Google email。
 *    因为这份代码会放在公开的 GitHub，email 不要写在这里，改填在 Apps Script
 *    「项目设定 → 指令码属性」：属性 ADMIN_EMAILS，值 a@gmail.com,b@gmail.com
 * 2. GOOGLE_CLIENT_ID：在 Google Cloud 建好的「OAuth 用户端 ID」（不是秘密，可以放这里）。
 * 3. SITE_URL：平台网址，例如 https://你的账号.github.io/仓库名/ （邮件里的链接会用到）。
 */
const SETTINGS = {
  APP_NAME: 'Humandy Hub',
  ADMIN_EMAILS: [],   // 留空，见上面第 1 点
  GOOGLE_CLIENT_ID: '1081021044103-pm6pvrpmgctir1uen8ksefro6una75re.apps.googleusercontent.com',
  SITE_URL: 'https://humandy-hub.github.io/',
};

/** 一般不需要改 */
const APP = {
  TZ: 'Asia/Kuala_Lumpur',
  SESSION_SHORT_HOURS: 12,     // 没勾「记住我」：12 小时，且关掉浏览器就登出（由前端处理）
  SESSION_REMEMBER_DAYS: 5,    // 勾了「记住我」：5 天
  MAX_UPLOAD_MB: 25,           // 网页上传单个文件上限；更大的文件请放 Drive 再贴链接
  EMAIL_RESERVE: 10,           // 每天保留的寄信额度，不会全部用完
  BACKUP_KEEP: 30,             // 保留几份每日备份
  TEXT_MAX: 20000,             // 帖子 / 留言字数上限
};

const ROLES = ['admin', 'core', 'member'];

/** 项目：新分类预设的阶段（管理员可以在每个分类里改名、增减） */
const DEFAULT_STAGES = [
  { id: 'open', name: '开启' }, { id: 'discuss', name: '讨论' }, { id: 'active', name: '进行中' }, { id: 'closed', name: '结案' },
];
const TASK_STATUS = ['todo', 'doing', 'done'];
const POST_TAGS = ['qa', 'sharing', 'announcement'];
const EVENT_TYPES = { meeting: '会议', event: '活动', class: '课程', function: 'Function' };
const EVENT_TYPES_EN = { meeting: 'Meeting', event: 'Event', class: 'Class', function: 'Function' };
const AVAIL_STATUS = { off: '请假', teaching: '外出上课', busy: '忙碌', wfh: '在家工作' };

/** 数据库分页与栏位。新增栏位只能加在最后面。 */
const SCHEMA = {
  Users: ['id', 'email', 'name', 'role', 'status', 'title', 'expertise', 'avatar', 'createdAt', 'updatedAt', 'lang', 'digest'],
  Sessions: ['tokenHash', 'userId', 'expiresAt', 'createdAt', 'device'],
  Posts: ['id', 'authorId', 'tag', 'title', 'body', 'pinned', 'createdAt', 'updatedAt', 'lastActivityAt', 'commentCount', 'deleted'],
  Comments: ['id', 'parentType', 'parentId', 'authorId', 'body', 'createdAt', 'deleted'],
  LibraryFolders: ['id', 'name', 'description', 'sort', 'memberUpload', 'createdBy', 'createdAt', 'deleted', 'defaultLevel', 'driveFolderId', 'place'],
  LibraryItems: ['id', 'folderId', 'title', 'description', 'driveFileId', 'fileName', 'mimeType', 'size', 'url', 'uploadedBy', 'createdAt', 'deleted', 'place'],
  Events: ['id', 'type', 'title', 'description', 'location', 'link', 'start', 'end', 'allDay', 'attendees', 'pushToCalendar', 'gcalEventId', 'createdBy', 'createdAt', 'updatedAt', 'deleted'],
  Availability: ['id', 'userId', 'status', 'part', 'note', 'start', 'end', 'createdAt', 'deleted'],
  Notifications: ['id', 'userId', 'type', 'text', 'link', 'read', 'createdAt', 'textEn'],
  ProjectSections: ['id', 'name', 'color', 'sort', 'stages', 'createdBy', 'createdAt', 'updatedAt', 'deleted', 'defaultLevel', 'driveFolderId', 'place'],
  Access: ['id', 'userId', 'area', 'areaId', 'level', 'updatedBy', 'updatedAt'],
  Projects: ['id', 'sectionId', 'title', 'description', 'stage', 'ownerId', 'members', 'client', 'dueDate', 'conclusion', 'createdBy', 'createdAt', 'updatedAt', 'deleted', 'driveFolderId', 'place'],
  Tasks: ['id', 'projectId', 'title', 'notes', 'assigneeId', 'dueDate', 'status', 'createdBy', 'createdAt', 'updatedAt', 'completedAt', 'deleted'],
  ProjectFiles: ['id', 'projectId', 'parentId', 'kind', 'name', 'driveFileId', 'mimeType', 'size', 'url', 'uploadedBy', 'createdAt', 'updatedAt', 'deleted', 'place'],
  ProjectThumbs: ['projectId', 'id', 'data'],
  SalesRecords: ['id', 'date', 'project', 'client', 'amount', 'shares', 'notes', 'createdBy', 'createdAt', 'updatedAt', 'deleted'],
  Bookmarks: ['id', 'userId', 'kind', 'refId', 'createdAt'],
  PostReads: ['id', 'postId', 'userId', 'createdAt'],
  AuditLog: ['at', 'userId', 'action', 'detail'],
  ErrorLog: ['at', 'action', 'message', 'stack'],
};

/** 管理员 email：指令码属性 ADMIN_EMAILS（逗号分隔）+ SETTINGS.ADMIN_EMAILS */
function adminEmails_() {
  const local = typeof LOCAL_ADMIN_EMAILS !== 'undefined' ? LOCAL_ADMIN_EMAILS : [];
  return String(prop_('ADMIN_EMAILS') || '').split(',').concat(SETTINGS.ADMIN_EMAILS, local)
    .map(function (e) { return String(e).trim().toLowerCase(); }).filter(String);
}

function prop_(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}
