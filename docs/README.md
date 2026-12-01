# Documentation / 文档

[Desktop Manager](desktop-manager.md) / [本机管理器](desktop-manager.zh-CN.md)

[English overview](../README.md) · [中文首页](../README.zh-CN.md)

[Desktop manager acceptance](desktop-manager-acceptance.md): Windows x64 and macOS Apple Silicon.

The overview introduces the product. The guides describe current supported
behavior and limits; dated acceptance and investigation records describe their
original verification scope. A deployment's private acceptance record remains
the authority for what is actually installed.

首页介绍产品；使用指南说明现役行为与限制。带日期、版本的验收及排查记录只代表当时的验证范围，实际安装状态以对应部署的私有验收记录为准。

## Use And Operate / 使用与运维

| Topic / 主题 | English | 简体中文 |
| --- | --- | --- |
| Full guide / 完整指南 | [User guide](guide.md) | [使用指南](guide.zh-CN.md) |
| Setup / 安装 | [Quick start](guide.md#quick-start) | [快速开始](guide.zh-CN.md#快速开始) |
| Physical devices / 真机验收 | [iPhone and macOS checklist](physical-device-acceptance.md) | [iPhone 与 macOS 验收](physical-device-acceptance.md) |
| Configuration / 配置 | [Environment](guide.md#configuration) | [环境配置](guide.zh-CN.md#配置) |
| Hosting / 公网访问 | [HTTPS access](guide.md#public-access) | [HTTPS 访问](guide.zh-CN.md#公网访问) |
| Models and permissions / 模型与权限 | [Native state](guide.md#models-permissions-and-state) | [原生状态](guide.zh-CN.md#模型权限与状态) |
| Notifications / 设备通知 | [Web Push](guide.md#device-notifications) | [Web Push](guide.zh-CN.md#设备通知) |
| Networks and recovery / 网络与恢复 | [Loading and networks](guide.md#loading-and-mobile-networks) | [加载与手机网络](guide.zh-CN.md#加载与手机网络) |
| Downloads and update networks / 下载与更新网络 | [Distribution and manager installers](update-downloads.md) | [分发、管理器安装包与网络边界](update-downloads.md) |
| Troubleshooting / 排障 | [Troubleshooting](guide.md#troubleshooting) | [常见问题](guide.zh-CN.md#常见问题) |

## Maintain / 维护

- [Contributing / 贡献指南](../CONTRIBUTING.md)
- [Code organization / 代码分层与维护边界](code-organization.md)
- [Workspace continuity checks / 工作区连贯性对照验收](continuity-acceptance.md)
- [Maintainer handoff and release procedure / 开发交接与发布流程](maintainer-handoff.md)
- [历史发布整理与组件版本说明](release-organization.md)
- [0.2.0AU 暂停开发与签名断点](manager-self-update-checkpoints.md)
- [更新分发 Worker、公开下载与部署](update-downloads.md#维护分发服务)
- [Agent rules / 开发约束](../AGENTS.md)
- [Development contracts / 实现约束](development-contracts.md)
- [Product principles / 产品原则](../PRODUCT.md)
- [Security / 安全](../SECURITY.md)
- [GitHub Releases / 版本记录](https://github.com/CoralFlower325/Codex-remote/releases)

- [发布签名、密钥轮换与首次信任](release-signing.md)

## Design And Behavior / 设计与机制

- [Native summary panel / 原生会话摘要](native-summary-panel.md)
- [Native runtime errors / 原生运行错误](native-runtime-errors.md)
- [Chat formulas / 聊天公式](math-rendering.md)
- [原生聊天顺序与晚到事件](native-history-order.md)
- [Manual updates and recovery / 手动更新与恢复](manual-version-update.md)
- [网页检查后端版本、远程更新与进度](web-backend-update.md)
- [Native questions and history payloads / 原生提问与历史传输](history-questions-investigation.md)
- [Question visibility / 提问显示](question-visibility-investigation.md)
- [Conversation dock navigation / 回合导航](dock-navigation-investigation.md)
- [Mobile sidebar gestures / 手机侧栏手势](mobile-sidebar-swipe.md)
- [Sidebar animation and dialog focus / 侧栏动画与弹窗焦点](sidebar-animation-dialog-investigation.md)

## Acceptance And Reviews / 验收与审查

These are historical evidence, not blanket claims of current device acceptance.
Physical iPhone and signed-in macOS acceptance remain pending.

以下记录保留原始验收范围，不代表已完成所有现役设备验收。真实 iPhone 与已登录 macOS 的验收仍待完成。

| Evidence / 记录 | Scope / 范围 |
| --- | --- |
| [Remote / Manager 0.3.3 发布验收](remote-0.3.3-release-acceptance.md) | 聊天连贯性对照、双平台附件与本机升级范围 |
| [Remote 0.3.2 发布验收](remote-0.3.2-release-acceptance.md) | 新会话继承 Desktop、跨平台 CI、签名运行包与下载分发；该版本的安装及真机验收单列 |
| [Manager 0.3.2 快速恢复验收](desktop-manager-acceptance.md#manager-032-fast-recovery) | 0.3.1 / manager 0.3.2：本机与公网检测解耦、只读状态短缓存、Codex++ 静默重连、普通 Codex 手动确认重启、源码与打包版冒烟 |
| [Remote 0.2.44 发布与部署验收](remote-0.2.44-release-acceptance.md) | 0.2.44 / manager 0.2.10：HTTP/SSE 回退恢复、过期通道偏好、cloudflared 重建宽限、Windows 双入口升级与匿名脱敏复核；真机边界保留 |
| [Remote 0.3.1 安全撤回与部署验收](remote-0.3.1-safety-acceptance.md) | 0.3.1 / manager 0.3.1：撤回全局 CLI 环境劫持、恢复 Desktop 现有连接、三平台源码门禁、Windows 本机与管理器安装、国内 Caddy 和双入口验收 |
| [Remote 0.2.43 发布与部署验收](remote-0.2.43-release-acceptance.md) | 0.2.43 / manager 0.2.10：Windows Office 隔离转换环境、文档上传草稿状态、“+”菜单单滚动面与可视视口重排；真机边界保留 |
| [Remote 0.2.42 发布与部署验收](remote-0.2.42-release-acceptance.md) | 0.2.42 / manager 0.2.10：轮次计时状态修复、三平台与八视口验收、签名运行包、下载分发、本机升级、国内 Caddy 与 Cloudflare 静态边缘同步；真机边界保留 |
| [Remote 0.2.41 发布与部署验收](remote-0.2.41-release-acceptance.md) | 0.2.41 / manager 0.2.10：多入口健康监控、502 分层诊断、显式 SSH 反向隧道管理、自动重连与本机部署；真机边界保留 |
| [Remote 0.2.40 发布与部署验收](remote-0.2.40-release-acceptance.md) | 0.2.40 / manager 0.2.9：非 Cloudflare 多公网来源、连接菜单、Caddy/Brotli 静态发布、国内直连与 Cloudflare 回退；真机边界保留 |
| [Remote 0.2.39 发布与部署验收](remote-0.2.39-release-acceptance.md) | 0.2.39 / manager 0.2.9：历史主机缓存、后台预热、三页上滑预取、timings 主机覆盖、签名运行包、分发与本机部署；真机边界保留 |
| [Remote 0.2.38 发布与部署验收](remote-0.2.38-release-acceptance.md) | 0.2.38 / manager 0.2.9：折叠轮次布局投影、历史补页检查点拼接、section 下标修复、签名运行包、分发与本机部署；真机边界保留 |
| [Remote 0.2.37 发布与部署验收](remote-0.2.37-release-acceptance.md) | 0.2.37 / manager 0.2.9：流式自适应刷新、Markdown/时间线增量化、锚点静默结算、active trace 窗口化、审查补丁与完整部署；真机边界保留 |
| [Remote 0.2.36 发布与部署验收](remote-0.2.36-release-acceptance.md) | 0.2.36 / manager 0.2.9：Windows 终端 Job 清理竞态、稳定 Windows 测试门禁、签名分发与本机部署；真机边界保留 |
| [Remote 0.2.35 发布与部署验收](remote-0.2.35-release-acceptance.md) | 0.2.35 / manager 0.2.9：section 虚拟化、5,000 条历史窗口、稳定补页锚点、签名分发与本机部署；真机边界保留 |
| [Remote 0.2.34 发布与部署验收](remote-0.2.34-release-acceptance.md) | 0.2.34 / manager 0.2.9：巨型轮次窗口切口、已结算轮次锚点记忆、补页闸门与完整部署；真机边界保留 |
| [Remote 0.2.33 发布与部署验收](remote-0.2.33-release-acceptance.md) | 0.2.33 / manager 0.2.9：向下补页意图闸门、截断轮次时长回退、分发与公网同步；真机边界保留 |
| [Remote 0.2.32 发布与部署验收](remote-0.2.32-release-acceptance.md) | 0.2.32 / manager 0.2.9：历史补页尾页刷新竞态、闪屏与阅读位置修复；真机边界保留 |
| [Remote 0.2.31 发布与部署验收](remote-0.2.31-release-acceptance.md) | 0.2.31 / manager 0.2.9：修复 0.2.29 的版本化 Node 停服兼容，增加管理器无窗口停止兜底 |
| [Remote 0.2.30 发布与部署验收](remote-0.2.30-release-acceptance.md) | 0.2.30 / manager 0.2.8：原生添加上下文菜单、`/goal`、通用文件与文件夹、紧凑手机菜单、版本化 Node 所有权识别 |
| [Remote 0.2.29 发布与部署验收](remote-0.2.29-release-acceptance.md) | 0.2.29 / manager 0.2.7：隐藏 Windows 服务启动、直接 Node 任务迁移、更新锁查询重试、分发与本机部署；真机边界保留 |
| [Remote 0.2.28 发布与部署验收](remote-0.2.28-release-acceptance.md) | 0.2.28 / manager 0.2.6：即时发送与引导、轮次状态单向推进、待处理区优先级、分发 Worker、Windows 公网与本地安装；真机边界保留 |
| [Remote 0.2.27 原生待发与引导条](native-queued-guide-0.2.27.md) | 0.2.27 / manager 0.2.6：单按钮、即时待发条、编辑/引导/关闭排队、历史入口位置与 Windows Node 任务迁移；真机边界保留 |
| [Remote 0.2.26 发布验收](remote-0.2.26-release-acceptance.md) | 0.2.26：完整目录、插话同步、终端隔离、预览/网络与发布治理；真机边界保留 |
| [手机输入栏单行与单主操作](mobile-composer-single-action-0.2.25.md) | 0.2.25：移除听写、手机工具栏单行、运行中停止/引导单主按钮及八视口合成验收；真机边界保留 |
| [0.2.22 对抗审查修复对账](adversarial-review-0.2.22-fixes.md) | 已发布 0.2.23 / manager 0.2.4：31 项对账、正式签名、三平台 CI、下载分发及 Windows 安装；真机边界保留 |
| [Windows / macOS 调试端口自动发现](desktop-debug-discovery.md) | 0.2.24-rc：动态启动器端口、双平台可信路径、回环 CDP 校验与回退 |
| [PR #10 自动任务消息复核](pr-10-review.md) | 已发布 0.2.21：原生信封、通知决策、流式标签及八视口合成验收；主机升级、真实执行与真机待验收 |
| [PR #8 原生自动任务复核](pr-8-review.md) | 已发布 0.2.20：原生服务桥接、回合时刻、八视口合成检查；真实执行与真机待验收，发布不代表主机已升级 |
| [PR #7 后续与真机步骤](review-followup-acceptance.md) | 已发布 0.2.19：终端 cwd、多根目录、Windows 预览路径、说明与路径复制；原生 App Server 占用修复，iPhone/macOS 待验收 |
| [Muse 核对与 PR #7](pr-7-review.md) | 0.2.18 侧聊归属、同步竞态、移动布局、历史错误及登录/归档修复 |
| [代码整理](refactor-acceptance.md) | v0.1.16 基线、独立差分与桌面/手机界面对照 |
| [Startup](startup-acceptance.md) | Shell, authentication, tasks, chat and connection phases / 启动各阶段 |
| [History](history-loading-acceptance.md) | Paging, anchors and side chats / 历史分页、阅读锚点与侧聊 |
| [实时文件预览](live-preview-acceptance.md) | 已发布 0.2.22：文件变更、阅读位置、PDF 状态、私有推送及八组视口；真机步骤 |
| [Previews](session-preview-acceptance.md) | Isolation, attachments and rendering limits / 预览隔离、附件与渲染限制 |
| [文档预览与可靠性](document-preview-acceptance.md) | 0.2.8 主机 Office 转换、原文件下载、窄屏停止与错误恢复 |
| [输入草稿与布局](composer-layout-acceptance.md) | 0.2.5 会话草稿、图片预览、末条间距与历史锚点回归 |
| [技能消息与同轮计时](skill-timing-acceptance.md) | 0.2.7 纯技能输入、队列编辑、同轮引导与原生计时锚点 |
| [执行记录分组与展开](activity-groups-acceptance.md) | 0.2.11 重复 key 残留行复现、八视口展开与延迟详情验证 |
| [PDF 附件与工作区修复](review-fixes-acceptance.md) | 0.2.12 上传与预览、任务 URL、历史校准、检查器及终端门禁 |
| [会话最新记录与滚动](chat-loading-acceptance.md) | 0.2.14 最新页优先、订阅后核对、补读合并及八视口阅读位置 |
| [会话首屏与公式](chat-open-math-acceptance.md) | 0.2.15 并行订阅、稳定首屏、重复选择、旧完成事件和公式懒加载 |
| [更新、Markdown 与活动分组](update-preview-activity-acceptance.md) | 0.2.16 更新恢复、管理器 0.2.2 简短确认、整篇 Markdown 与子代理状态分组 |
| [Subagents](subagent-acceptance.md) | Discovery, history and safe viewer close / 发现、历史与关闭行为 |
| [PR #3 · 0.1.5](pr-3-review.md) | Updates, phone controls and gestures / 更新、手机控件与手势 |
| [PR #4 · 0.1.6](pr-4-review.md) | Sidebar and desktop/mobile sizing / 侧栏与双端尺寸 |
| [PR #5 · 0.1.7](pr-5-review.md) | Phone outline and animation / 手机回合列表与动画 |
| [PR #6 · 0.1.9](pr-6-review.md) | Questions, pending badges and notifications / 提问、待答标识与通知 |

## README Layout References / 首页排版参考

Reviewed the official READMEs on **2026-10-30**:

| Project | Applied here / 采用方式 |
| --- | --- |
| [uv](https://github.com/astral-sh/uv) | A short product definition, focused highlights and clear installation paths / 简短定位、能力摘要和清楚的安装路径 |
| [Open WebUI](https://github.com/open-webui/open-webui) | Show the real product early and link to deeper documentation / 提前展示实际界面，引导至详细文档 |
| [Uptime Kuma](https://github.com/louislam/uptime-kuma) | Screenshot-first introduction and separate update/hosting guidance / 截图优先，更新与托管独立成章 |

Only information structure was adapted. No third-party text, media, branding or
code was copied. The overview's desktop and phone screenshots were captured from
the 0.1.9 frontend using a synthetic, isolated fixture with no Desktop connection.
Older detail screenshots remain illustrations and do not document every latest control.
