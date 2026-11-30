# dsh-handoff-card

[English](README.md)

DeepSeek Harness（DSH）的侧边栏面板插件。一键把当前 DSH 会话日志提炼成 `HANDOFF.md` 交接卡——待办、最近诉求、改动文件、成本概况。新会话发「read HANDOFF.md，然后从待办继续」即可续接，无需在会话中途切换模型，避免缓存冷启动带来的积分浪费。

## 功能

插件在 DSH 侧边栏新增「交接卡」面板，可以：

- 在下拉框中选择会话（默认最近修改的会话）。
- 点击「生成交接卡」，把 `HANDOFF.md` 写入工作区。
- 复制新会话第一句话和生成文件的路径。

生成的交接卡包含：

- 项目 / 当前任务（会话标题）
- 待办（取自会话中最后一次 `todo/write`）
- 已完成事项
- 最近若干条真实用户诉求（按时间排列）
- 最近由 `write`/`edit` 工具调用改动的文件
- 成本概况：用户消息数、模型步骤数、模型切换次数、输入/输出/缓存读取 token 累计
- 新会话使用说明

## 工作原理

Host 端（`index.js`）在 DSH connection 上注册三个 HTTP 路由：

| 路由 | 方法 | 作用 |
| --- | --- | --- |
| `/api/__handoff/generate` | POST | 重新生成 `HANDOFF.md`。请求体 `{ "sessionId": "..." }`（可选，缺省取最新会话），返回摘要 JSON。 |
| `/api/__handoff/status` | GET | `HANDOFF.md` 是否存在，以及大小和修改时间。 |
| `/api/__handoff/sessions` | GET | 列出日志目录中最多 80 个会话（id、标题、mtime）。 |

生成器在 `~/.dsh/sessions` 下定位会话日志，用 Node 内置的 `zlib.zstdDecompressSync` 解码多帧 zstd 的 `session.v4.jsonl.zstd` 文件，提取事件（`user/message`、`todo/write`、`tool/call`、`model/selection`、`assistant/message` 的 usage 等），渲染成 Markdown 交接卡。Client 端（`client.js`）是一个 React 侧边栏面板，调用上述路由。

## 安装

```sh
dsh plugin add github:interrice/dsh-handoff-card
```

安装后重启或重载 DSH，使 bundle patch（`cordis.patch.yml`）生效。

## 配置

默认情况下，插件以 DSH Host 进程的 `process.cwd()` 作为工作区——`HANDOFF.md` 就写到这里。如需固定到其他目录，在 profile 的 cordis patch 中为该插件加 `config.workspace`：

```yaml
- insert:
    - id: handoff-card
      name: '@interrice/handoff-card'
      config:
        workspace: 'D:/path/to/your/workspace'
```

会话日志始终从 `~/.dsh/sessions` 读取，与该项配置无关；`config.workspace` 只决定 `HANDOFF.md` 的写入位置，以及当日志根目录下有多个工作区时优先匹配哪些会话文件。

## 环境要求

- DSH Host 的 Node.js 支持 `zlib.zstdDecompressSync`（Node 22.15+ / 23.8+）。
- DSH 使用 zstd 会话日志格式（`session.v4.jsonl.zstd`）。

## 许可证

MIT，见 [LICENSE](LICENSE)。
