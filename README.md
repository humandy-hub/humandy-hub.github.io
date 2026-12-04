# Humandy Hub 内部平台

讲师团队（10 人以内）的内部沟通平台：讨论区、资料库、日历（团队忙闲 + 活动推送到 Google 日历）、通知。月费 RM0。

| 文件夹 | 是什么 |
|---|---|
| `docs/` | 网页界面，放在 GitHub Pages。没设定 `API_URL` 时自动进入演示模式 |
| `backend/` | 后台，放在 Google Apps Script（以公司 Gmail 身份执行） |
| `reports/` | 研究报告与方案书 |
| `搭建指南.md` | 一步步上线教学 |

架构：GitHub Pages → Apps Script 网页应用 → Google Sheets（资料）/ Drive（文件）/ Gmail（通知）/ Calendar（只把平台建的活动推送给被邀请的人）。

本机预览：`python -m http.server 8080 --directory docs`，打开 <http://localhost:8080>。
