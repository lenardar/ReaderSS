# readerss

readerss 是可以自行部署到 Cloudflare Workers 的单用户 RSS 阅读器，多台设备共用阅读进度。
账号密码登录，文章和阅读状态存在 D1；翻译与 AI 问答默认使用 Workers AI 的 Gemma 4 26B A4B，也支持 OpenAI 兼容接口。

![三栏阅读界面，浅色](docs/desktop-light.webp)

<details open>
<summary>深色主题 / 移动端</summary>

![三栏阅读界面，深色](docs/desktop-dark.webp)

移动端会自动收成单栏，下面两张是段落级中英对照 —— 每段原文下面紧跟自己的译文：

<p>
  <img src="docs/mobile-light.webp" alt="移动端，浅色，中英对照" width="46%">
  <img src="docs/mobile-dark.webp" alt="移动端，深色，中英对照" width="46%">
</p>

</details>

前端使用 Workers Static Assets，文章存在 D1。点击刷新时，Worker 才会抓取订阅源。

安装 Node.js 22.12 或更高版本后，可以在本机直接体验。

```bash
npm ci
VITE_DEMO_MODE=true npm run dev
```

演示模式使用内置的原创双语样文，无需账号或 Cloudflare 配置。阅读状态在重新加载页面时重置。

## 设计

```text
Workers
├── React 阅读器
└── Worker
    ├── 账号密码登录（HMAC 签名的会话 cookie）
    ├── 按需抓 RSS（不使用 Cron）
    ├── D1 文章和阅读状态
    └── Workers AI：Gemma 4 翻译与文章助手
```

已读、未收藏、未加入稍后阅读且超过半年的文章会在刷新时自动清理，避免数据库只增不减。

## 功能

- **独立折叠三栏**：默认显示订阅源、文章列表和正文；正文顶部的两个栏位图标可分别折叠或展开左边两栏，互不影响，浏览器记住选择。窄屏订阅源使用独立抽屉，手机可随时返回文章列表。
- **浅色与深色**：跟随系统或手动锁定。
- **筛选**：侧栏选范围（全部 / 稍后阅读 / 收藏）与订阅源，列表栏选读取状态（全部 / 未读 / 已读），两者叠加。「全标为已读」作用于当前视图的全部文章，不只是已加载的那 100 条。
- **分页**：列表滚到底自动加载下一页，每页 100 篇。
- **订阅源分组**：沿用 OPML 的文件夹结构，侧栏可折叠；订阅管理里能改名、改分组，也能批量把选中的源移到某个分组。RSS 地址不可编辑 —— 文章 id 由地址哈希而来，换地址等于换源。
- **翻译**（需要 AI）：正文按段落生成中英对照，配对靠给每段编号并校验，编号不完整就退回整块译文而不错配；列表标题只在滚入视野时分批翻译，已是中文的跳过，译文写入 D1 后不再重复请求。
- **AI 提问**：只依据当前文章内容回答。

## 本地开发

在项目根目录运行 `npm ci` 安装锁文件中的依赖。前端演示使用上面的启动命令。完整 Worker 提供前端静态资源和 `/api/*`。先在本机的 `.dev.vars` 中设置 `READER_USERNAME`、`READER_PASSWORD` 和 `SESSION_SECRET`，再运行以下命令。

```bash
npx wrangler d1 migrations apply DB --local --config wrangler.jsonc
npm run worker:dev
```

构建及回归检查可独立运行。

```bash
npm run build
node --test tests/*.test.mjs
npm run deploy:dry
```

## 部署你自己的一份

`wrangler.jsonc` 是公开模板。默认 Worker 名为 `readerss`，D1 数据库名为 `readerss-db`。远程部署和迁移使用 Git 忽略的 `wrangler.local.jsonc`。

```bash
cp wrangler.jsonc wrangler.local.jsonc
npx wrangler login
npx wrangler d1 create readerss-db --config wrangler.local.jsonc
```

将建库命令返回的数据库 ID 填入 `wrangler.local.jsonc` 中绑定名为 `DB` 的 `database_id`，替换全零占位符。在自己的 Cloudflare 账户里初始化数据库并发布 Worker。

```bash
npm run migrate:remote
npm run deploy
npx wrangler secret put READER_USERNAME --config wrangler.local.jsonc
npx wrangler secret put READER_PASSWORD --config wrangler.local.jsonc
npx wrangler secret put SESSION_SECRET --config wrangler.local.jsonc
```

按提示输入账号、密码和随机会话密钥。可用 `openssl rand -base64 32` 生成密钥。如使用密码哈希，请用下文的 `READER_PASSWORD_HASH`。配置完成后，打开部署网址，登录后在「订阅管理」导入 OPML 或添加 RSS 地址，再点击文章列表的刷新按钮。

备份与恢复也使用这份本机配置。以下两条命令分别导出数据库和从备份恢复，请按需单独执行。

```bash
npx wrangler d1 export DB --remote --config wrangler.local.jsonc --output backup.sql
npx wrangler d1 execute DB --remote --config wrangler.local.jsonc --file backup.sql
```

### Cloudflare 自动部署

如需随 Git 提交自动部署，在自己的 Worker 的 Builds 设置中连接存放 readerss 源码的仓库，选择部署分支，根目录设为 `/`。在构建环境变量中填入 `READERSS_D1_ID`（自己的数据库 ID），使干净检出也能生成部署所用的配置。

| 配置 | 值 |
| --- | --- |
| Build command | `npm run build` |
| Deploy command | `sed "s/00000000-0000-0000-0000-000000000000/${READERSS_D1_ID:?}/" wrangler.jsonc > wrangler.local.jsonc && npm run deploy:worker` |

数据库结构变更时，从本机执行 `npm run migrate:remote`。账号密码与会话密钥设在 Worker 的 Secrets 中。

### Workers AI（默认）

默认模型为 [`@cf/google/gemma-4-26b-a4b-it`](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)。
Worker 通过 `env.AI.run()` 调用，标题翻译、段落翻译和文章问答共用这一入口，不需要
填写接口地址或 API Key，也不需要数据库迁移。更新代码后运行 `npm run deploy`，Wrangler 会一并部署 `AI` 绑定。

「阅读器设置 → AI 助手」会显示当前服务、模型和绑定配置状态；“已配置”代表绑定存在，
实际模型权限、额度和可用性需要通过一次翻译或问答确认。为直接返回译文，调用关闭
thinking，最多输出 16,384 tokens；达到输出上限时返回错误，不缓存截断的译文。
已有译文缓存会继续复用，切换服务不会自动重译所有文章。

Workers AI 本地开发仍会调用 Cloudflare 远程模型，需要 Wrangler 登录并消耗账户额度。
`VITE_DEMO_MODE=true npm run dev` 使用假数据，不发起真实 AI 请求。
费用及免费额度以 [Workers AI 官方定价](https://developers.cloudflare.com/workers-ai/platform/pricing/) 为准。

如需使用外部接口，手动部署时把 `wrangler.local.jsonc` 中的 `vars.AI_PROVIDER` 改为 `"openai"` 并重新部署。使用自动部署时，在构建生成的配置中做相同设置。随后在「阅读器设置 → AI 助手」填写 OpenAI 兼容地址、模型名和 API Key。
原有外部接口配置会保留，API Key 仍由 `SESSION_SECRET` 加密保存，不会回传到前端。

### 关于密码

也可以在本地生成 PBKDF2 哈希，将哈希保存为 Worker Secret。在 Bash 或 Zsh 中运行第一行，输入密码后按回车，终端会隐藏输入。

```bash
read -rs readerss_password
printf '%s' "$readerss_password" | npm run --silent password:hash | npx wrangler secret put READER_PASSWORD_HASH --config wrangler.local.jsonc
unset readerss_password
```

两种密码同时配置时，哈希优先。

### 隐私

每个部署实例使用自己的 D1 保存订阅与文章。演示订阅使用 `example.com` 示例地址。OPML 可能包含带访问令牌的订阅链接，数据库备份可能包含文章、阅读记录和设置。这些文件与本机密钥应保留在本地。

密码不写入前端，也不提交到 Git。文章内容只在使用翻译或问答时发送给所选 AI 服务；
AI 不可用时，抓取与阅读仍可正常使用。

## 许可证

[MIT](LICENSE)
