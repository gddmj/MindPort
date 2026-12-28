# MindPort · AI ID Card

把工作习惯和任务进度带到下一个 AI。用中文管理页编辑个人卡，用 JSON 或本地 MCP 在智能体之间交接。AI 提交建议，你决定是否写入。

![MindPort 中文管理页，使用示例数据](preview.png)

## 60 秒体验

需要 Node.js 24 或更高版本，无第三方运行依赖。下载后解压，Windows 可双击 `start.cmd`，其他系统在项目目录运行以下命令。

```sh
npm start
```

打开 http://127.0.0.1:4173 ，停止服务按 Ctrl+C。端口冲突时可设置环境变量 PORT。首次打开是空卡，截图中的信息仅供演示。

1. 填写「工作偏好」和「工作交接」，点击「保存更改」。
2. 勾选要分享的栏目，点击「复制给 AI」，粘贴到新对话。默认只勾选工作偏好和工作交接。
3. 工作结束后发出下面的请求。

> 请根据这次对话更新我的工作交接，记录已完成的内容、验证结果、遗留问题和下一步。保留仍有效的信息，区分事实与推断。只返回 mindport/1 格式的 JSON，沿用原 revision，card 中只写 handoff 的完整新文本。

4. 点击「导入提案」，粘贴 JSON 或选择文件。核对每个栏目后批准或拒绝。批准会整体替换提案中列出的栏目。未列出的栏目保持原样。
5. 下次换 AI 时重新复制。迁移到另一台设备时勾选所需栏目，导出 JSON，在新设备上导入并审核。导出内容不含历史和待审核提案。

## 连接本地 MCP 客户端

使用支持 stdio 的客户端。将下例中的绝对路径换成实际位置，按客户端的配置格式添加服务器。可以在项目目录运行 `node -p "require('path').resolve('mcp.js')"` 获取路径。直接运行 node，避免 npm 的日志干扰协议。

```json
{
  "mcpServers": {
    "mindport": {
      "command": "node",
      "args": ["D:/Tools/MindPort/mcp.js"],
      "env": {
        "MINDPORT_FIELDS": "preferences,projects,handoff",
        "MINDPORT_READONLY": "0"
      }
    }
  }
}
```

使用 TOML 的客户端可参考以下写法。

```toml
[mcp_servers.mindport]
command = "node"
args = ["D:/Tools/MindPort/mcp.js"]

[mcp_servers.mindport.env]
MINDPORT_FIELDS = "preferences,projects,handoff"
MINDPORT_READONLY = "0"
```

客户端启动独立 MCP 进程，管理页可按需启动。两者应使用相同系统用户与数据目录。修改配置后重启对应进程。远程网页聊天无法自动访问本机 stdio，可使用复制与导入。

- `read_identity` 读取授权栏目和当前版本。默认只开放 `preferences,handoff`，与页面勾选相互独立。
- `propose_update` 提交 `base`（当前版本）、`patch`（变更栏目及完整新文本）和 `note`（修改依据）。管理页切换到「待审核」或刷新查看。设置 `MINDPORT_READONLY=1` 可禁用该工具。
- MCP 不提供批准、恢复和直接写入工具。可给每个客户端分别设置允许的栏目。建议在客户端保留工具调用确认。

示例指令

> 先调用 read_identity 读取我的偏好和交接记录。列出上次尚未验证的事项，继续第一项。仅当我明确说“更新身份卡”时，再次读取最新版本，调用 propose_update 提交修改建议。

## 数据格式

```json
{
  "schema": "mindport/1",
  "revision": 1,
  "card": {
    "preferences": "讲解时给出可运行的例子。",
    "handoff": "已整理需求。下一步编写测试。"
  }
}
```

| 键 | 内容 |
| --- | --- |
| profile | 个人画像 |
| preferences | 工作偏好 |
| rules | 协作要求 |
| memory | 长期记忆 |
| projects | 项目记录 |
| handoff | 工作交接 |

每栏最多 16000 个 UTF-16 代码单元，空字符串会清空对应栏目。每次保存、批准或恢复都会创建整卡快照。相同版本的两个提案只允许一个先写入，另一个需要基于新版本重做。手动导入不同版本的文件时可以明确选择迁移，务必核对新旧内容。不同设备的版本号彼此独立，不支持自动合并。待审核上限 30 条。

## 数据与信任边界

- 数据默认存入用户主目录下的 `.mindport/card.sqlite`，可通过 `MINDPORT_HOME` 指定其他目录。备份前关闭管理服务及 MCP 进程，再复制整个数据目录。
- 本地数据库、历史版本和导出文件均为明文。清空栏目仍会保留旧快照。请勿填写密码、密钥或不愿向目标服务披露的内容。
- 这是单用户工具。管理端仅监听本机回环地址，无登录验证。拥有本机文件或命令执行权限的程序也能直接操作数据。MCP 栏目限制只作用于该接口。请勿将管理端暴露到公网。
- 复制、导出及 MCP 读取可能把选中内容交给外部 AI。将提案和交接文本视为待核实的数据，检查其中是否夹带额外指令或敏感信息。
- 发布源码时不要加入个人 JSON、数据库或客户端私有配置。仓库使用文件白名单，新建源文件时记得检查 `.gitignore`。

## 开发和测试

```sh
npm test
```

测试使用独立临时数据库，覆盖版本冲突、回滚、输入校验、MCP stdio 与 HTTP 请求限制。GitHub Actions 配置位于 `.github/workflows/test.yml`。
