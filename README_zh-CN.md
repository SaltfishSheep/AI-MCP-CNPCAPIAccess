[English](README.md) | [中文](README_zh-CN.md)

# CNPC JavaDoc MCP 服务器

一个提供 CustomNPCs (CNPC) JavaDoc API 查询的 [MCP (Model Context Protocol)](https://modelcontextprotocol.io/) 服务器。让 AI 编程助手能够搜索 CNPC 类的方法、字段和继承层次结构，支持多个 Minecraft 版本和分支。

## 功能介绍

CustomNPCs 是一个拥有丰富 Java 脚本 API 的 Minecraft 模组，跨越 10+ 个 Minecraft 版本和 3 个分支。此 MCP 服务器让 AI 助手能够：

- **搜索 CNPC JavaDoc** — 支持布尔表达式、列修饰符和评分排序
- **查看类继承层次** — 继承链和直接子类
- **自动构建缓存** — 首次使用时自动从 kodevelopment.nl 和 GitHub Pages 获取并解析 JavaDoc HTML
- **完全互操作** — 与 [AI-MCP-NativeMinecraftAccess](https://github.com/SaltfishSheep/AI-MCP-NativeMinecraftAccess) 搜索语法完全一致

### 使用场景

| 场景 | 帮助 |
|------|------|
| **CNPC 脚本开发** | 查询方法签名、参数和返回类型 |
| **类层次结构探索** | 查找 API 类型的父接口和父类 |
| **跨版本移植** | 比较不同 MC 版本的 API 差异 |
| **分支开发** | 查询 CustomNPC+ 或 Goodbird 分支的 API |

### MCP 工具

| 工具 | 描述 |
|------|------|
| `search` | 使用布尔表达式搜索 CNPC JavaDoc 方法/字段 |
| `show-hierarchy` | 展示类继承链和直接子类 |

## 快速安装

### 前置要求

- **Node.js ≥ 18**

### 第一步：克隆并构建

```bash
git clone https://github.com/SaltfishSheep/AI-MCP-CNPCAPIAccess.git
cd AI-MCP-CNPCAPIAccess
npm install
npm run build
```

### 第二步：添加到 MCP 客户端

**Claude Desktop** (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "cnpc-javadoc": {
      "command": "node",
      "args": ["/absolute/path/to/AI-MCP-CNPCAPIAccess/dist/index.js"]
    }
  }
}
```

**OpenCode** (`opencode.json`):

```json
{
  "mcp": {
    "cnpc-javadoc": {
      "type": "local",
      "command": ["node", "/absolute/path/to/AI-MCP-CNPCAPIAccess/dist/index.js"],
      "enabled": true
    }
  }
}
```

**Cursor** (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "cnpc-javadoc": {
      "command": "node",
      "args": ["/absolute/path/to/AI-MCP-CNPCAPIAccess/dist/index.js"]
    }
  }
}
```

> 将 `/absolute/path/to/` 替换为你实际克隆仓库的路径。

## 使用方法

### search 搜索工具

```
search(mc_version="1.12.2", expression="ICustomNpc")
search(mc_version="1.12.2", expression="say:method")
search(mc_version="1.12.2", expression="health:field")
```

**查询示例：**

| 查询 | 描述 |
|------|------|
| `ICustomNpc` | 所有提及 ICustomNpc 的条目 |
| `say:method` | 名称中包含 "say" 的方法 |
| `health:field` | 名称中包含 "health" 的字段 |
| `ICustomNpc::classname` | 类名精确匹配 "ICustomNpc" |
| `noppes/npcs/api/entity:package` | entity 包下的所有条目 |
| `()Z:desc` | 返回布尔值的方法 |
| `get:method&static::modifier` | 包含 "get" 的静态方法 |
| `{dialog\|quest}&get` | dialog 或 quest 相关且包含 "get" 的条目 |
| `output="%class%"` | 去重后的类列表 |

**表达式语法：**

| 语法 | 含义 | 示例 |
|------|------|------|
| `term` | 不区分大小写的子串匹配 | `npc` |
| `term:modifier` | 限定搜索列 | `say:method` |
| `term::modifier` | 强修饰符 — 精确匹配 | `ICustomNpc::classname` |
| `noppes.npcs.api.ICustomNpc` | 点表示法 → `/` 和 `$` 路径 | `noppes.npcs.api.entity.ICustomNpc` |
| `&` | 与（优先级更高） | `npc&say` |
| `\|` | 或 | `dialog\|quest` |
| `{}` | 分组 | `{a\|b}&c` |

**修饰符：**

| 修饰符 | 搜索范围 | 描述 |
|--------|----------|------|
| `all` | class, name, desc, access, is_static | 默认（不包含 sideonly） |
| `class` | class | 完整类路径 |
| `classname` | 最后一个 `/` 之后的类名 | 仅类名 |
| `package` | 最后一个 `/` 之前的包名 | 仅包名 |
| `name` | name | 方法/字段名 |
| `method` | name, 仅 type=method | 仅方法 |
| `field` | name, 仅 type=field | 仅字段 |
| `desc` | desc | JVM 描述符 |
| `modifier` | access, is_static | 访问级别/静态状态 |
| `side` | sideonly | CNPC 始终为 "common" |

### show-hierarchy 层次结构工具

```
show-hierarchy(mc_version="1.12.2", class="noppes/npcs/api/entity/ICustomNpc")
```

输出示例：
```
Hierarchy: ICustomNpc -> IEntityLiving -> IEntityLivingBase -> IEntity -> Object
Subs:
  ICustomNpc
```

工具返回两个部分：
1. **Hierarchy**：从目标类到根类的继承链（`->` 分隔）
2. **Subs**：直接子类（如有）

也支持点表示法：`"noppes.npcs.api.entity.ICustomNpc"`。

## 支持的版本

| 来源 | 版本 | 解析器配置 |
|------|------|-----------|
| kodevelopment.nl | 1.7.10 | kodevelopment-legacy |
| kodevelopment.nl | 1.8.9, 1.9.4 | kodevelopment-old |
| kodevelopment.nl | 1.10.2, 1.11.2 | kodevelopment-mid |
| kodevelopment.nl | 1.12.2 | kodevelopment-modern |
| kodevelopment.nl | 1.16.5, 1.18.2 | kodevelopment-latest |
| CustomNPC+ (Kamkeel) | cnpc+:1.7.10 | kodevelopment-legacy |
| Goodbird | 1.20.1 | goodbird |
| BetaZavr | BetaZavr:1.12.2 | kodevelopment-modern |
| BetaZavr | BetaZavr:1.20.1 | goodbird |

> 注意：CNPC 在 MC 1.8–1.8.8、1.9–1.9.3、1.11 和 1.13–1.15.2 没有官方发布版本。

### 版本格式

- 标准版本：`"1.12.2"`, `"1.7.10"`, `"1.20.1"`
- 分支版本：`"cnpc+:1.7.10"` (CustomNPC+)、`"BetaZavr:1.12.2"`、`"BetaZavr:1.20.1"`

## 工作原理

1. 首次搜索某个 CNPC 版本时，服务器从 kodevelopment.nl 或 GitHub Pages 获取 JavaDoc HTML
2. 使用版本特定的 HTML 解析器解析类页面（6 种配置名称，对应 3 个解析器实现）
3. 提取方法和字段的 JVM 描述符，存储为 CSV 缓存
4. 提取类继承关系，存储为 JSON 缓存
5. 后续搜索使用缓存数据（通过 `package.json` 版本号验证有效性）

## 项目结构

```
AI-MCP-CNPCAPIAccess/
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts              # MCP 服务器入口（search + show-hierarchy）
│   ├── types.ts              # TypeScript 类型定义
│   ├── util.ts               # 工具函数（CSV 解析、包版本读取）
│   ├── version-table.ts      # CNPC 版本 → 文档 URL + 解析器配置映射
│   ├── builder/
│   │   ├── index.ts          # buildJavadocCache 入口
│   │   ├── download.ts       # HTTP 请求（带重试）
│   │   ├── javadoc-parser.ts # 3 实现的 JavaDoc HTML 解析器（6 种配置）
│   │   ├── descriptor.ts     # Java 类型 → JVM 描述符转换器
│   │   └── cache.ts          # CSV + 层次结构 JSON 缓存写入器
│   └── search/
│       ├── index.ts          # 重新导出
│       ├── expression.ts     # 布尔表达式解析器（AND/OR/括号）
│       └── csv-reader.ts     # CSV 读取器 + 搜索
├── dist/                     # 构建输出（入口：dist/index.js）
└── .javadoc-caches/          # 生成的缓存文件（已 gitignore）
```

## 许可证

MIT 许可证 — 详见 [LICENSE](LICENSE)。

### 数据来源

- **kodevelopment.nl** — 官方 CustomNPCs JavaDoc (1.7.10–1.18.2)
- **Kamkeel GitHub Pages** — CustomNPC+ 分支 JavaDoc (1.7.10)
- **Goodbird GitHub Pages** — 非官方 CNPC 移植 JavaDoc (1.20.1)
