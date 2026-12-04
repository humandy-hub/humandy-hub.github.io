// ===== 搭建时要填的两个值（都不是秘密，可以公开） =====
export const CONFIG = {
  APP_NAME: 'Humandy Hub',
  // Apps Script「网页应用」部署后得到的网址（以 /exec 结尾）
  API_URL: 'https://script.google.com/macros/s/AKfycby2SXW4i7YysqsISI6kyYxDnwM4G9y7hsr5tibe7mMtL8r8adnaMhHd7p3SV-3l2qYlGg/exec',
  // Google Cloud 建好的「OAuth 用户端 ID」（以 .apps.googleusercontent.com 结尾）
  GOOGLE_CLIENT_ID: '1081021044103-pm6pvrpmgctir1uen8ksefro6una75re.apps.googleusercontent.com',
};
// 没填 API_URL，或网址后面加 ?demo 时，会进入「演示模式」：资料只存在你自己的浏览器，不会连到 Google。
