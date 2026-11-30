# Remote 0.3.2 发布验收

日期：2026-11-30。Remote **0.3.2**；本机管理器 **0.3.2**，代码与版本未变。

| 验收项 | 结果 |
| --- | --- |
| 功能与发布 | [Issue #50](https://github.com/CoralFlower325/Codex-remote/issues/50) 已关闭；[v0.3.2](https://github.com/CoralFlower325/Codex-remote/releases/tag/v0.3.2) 是正式版，标签指向新会话继承 Desktop 的功能提交。 |
| 源码 CI | [主分支 CI](https://github.com/CoralFlower325/Codex-remote/actions/runs/46346541213) 通过 Windows、macOS、Linux 校验及合成浏览器验收。发布标签之后的透明样式断言修订只影响浏览器测试。 |
| 签名运行包 | [Runtime Packages](https://github.com/CoralFlower325/Codex-remote/actions/runs/46345220859) 通过。Windows x64 与 macOS Apple Silicon 均已发布签名清单与运行包归档。 |
| 下载分发 | 下载端点返回 `v0.3.2`。发布时从分发端完整下载五个附件，大小及摘要均与 GitHub Release 元数据一致；见[分发记录](update-downloads.md#维护分发服务)。 |
| 管理器附件 | 正常安装使用独立的 [manager-v0.3.2](https://github.com/CoralFlower325/Codex-remote/releases/tag/manager-v0.3.2)。Remote 标签触发的[管理器工作流](https://github.com/CoralFlower325/Codex-remote/actions/runs/46344639846) 产生了另一份同版号 Windows 安装包，macOS 打包任务失败；独立管理器 Release 已有原 Windows 与 macOS 附件。 |

默认新会话基于 Desktop 在所选工作目录下的模型与推理强度。合成浏览器在桌面、
平板、手机横竖屏和 320 CSS 像素窄屏检查了输入区布局；320 CSS 像素用例也核对了
默认创建与首轮发送不带模型或强度覆盖。补充用法见[中文指南](guide.zh-CN.md#模型权限与状态)
和 [English guide](guide.md#models-permissions-and-state)。

以上证明源码、发布资产与下载分发。Remote 0.3.2 的实际主机安装、独立静态站点或其他
公网入口升级、真实 iPhone、已登录 macOS 集成及 macOS 应用签名仍需分别验收。
此前 Windows 本机安装记录见[管理器 0.3.2 验收](desktop-manager-acceptance.md#manager-032-fast-recovery)。
