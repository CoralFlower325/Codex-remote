# Remote 0.3.3 / 管理器 0.3.3 发布验收

2026-12-01。Remote 和管理器来自同一个已验收的源码提交，使用两个独立的正式标签。下面区分源码、可下载的产物、主机安装与真实设备。

| 层面 | 可核对的结果 |
| --- | --- |
| 源码 | [PR #52](https://github.com/CoralFlower325/Codex-remote/pull/52)、[主分支 CI](https://github.com/CoralFlower325/Codex-remote/actions/runs/46653660037)：Windows、macOS、Linux、合成浏览器全部通过。 |
| Remote | [运行包工作流](https://github.com/CoralFlower325/Codex-remote/actions/runs/46653881797)、[正式运行包](https://github.com/CoralFlower325/Codex-remote/releases/tag/v0.3.3)：Windows x64 和 macOS Apple Silicon 各一份发布者签名清单、一份归档。打包验收覆盖更新前在运行、已停止和失败回滚。 |
| 管理器 | [打包工作流](https://github.com/CoralFlower325/Codex-remote/actions/runs/46653881793)、[独立正式页](https://github.com/CoralFlower325/Codex-remote/releases/tag/manager-v0.3.3)：Windows EXE、Apple Silicon DMG 和 ZIP。两平台均运行源码和打包版冒烟。管理器不占用 Remote 的最新稳定版入口。 |
| 下载 | GitHub 七个正式附件已完整下载，大小和校验值均匹配。分发 Worker 已部署新快照；七个公开下载路径均返回 HTTP 200 且长度匹配；实际更新客户端能查到 0.3.3，并从分发读取运行包清单的指定字节段。 |
| Windows 主机 | 一个 Windows 主机通过签名运行包从 0.3.2 更新至 0.3.3。旧后端退出，运行构建与网页一致，Desktop 连接就绪；86 个受保护文件校验一致，Desktop 和隧道进程未改变。管理器通过官方安装程序在原位置更新至 0.3.3，安装登记与程序版本均已核对。独立静态站点另计。 |

网页对照以已安装的 0.3.2 外壳为基线；8 个模拟尺寸分别翻阅 25 次，最大阅读锚点偏移为 0 CSS 像素。包含新回复、断线、恢复草稿、中文输入法确认、焦点与反向选区。长对话目录和附件用量扫描的测量方法见[连贯性对照](continuity-acceptance.md)。

保留现有聊天页布局、发送方式和 Desktop 写入所有权。只读的 Desktop 状态探测不再读取未发送正文、窗口标题或页面地址。退回 0.3.2 前，先在 Desktop 核对仍保留的队列项。

这些结果不代表实体 iPhone 的软键盘或 VoiceOver、已登录的 macOS Desktop、真实模型发送和每个独立公网网页入口均已验收。管理器应用签名与公证也不等同于运行包的发布者签名。
