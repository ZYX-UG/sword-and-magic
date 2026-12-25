# Pages 备用入口（Direct Upload）

这不是第二个游戏服。静态文件与原 Worker 的同版本构建逐字节相同；只有游戏 API 和 WebSocket 会经官方 Service Binding 转发到原 Worker。当前主版本基线为 6deadbd151dddbd0abfc308d9ace739818848e2d。换域名后请用原账号**登录**，不要重新注册：Cookie 按主机隔离，游戏存档仍在原 SQLite DO。域名能否在某个地区或运营商直连，需要当地真机验证。

## 准备和本地验收（无权限也可执行）

在仓库根目录，Node 24，使用锁定依赖：

```sh
npm ci
npm run typecheck && npm run build
node ops/pages-alternate/prepare.mjs
node ops/pages-alternate/test.mjs
```

产物仅在 dist/pages-alternate；不会改动主站 dist/client。准备脚本输出全部文件 SHA256。集成测试使用回环地址、Miniflare/workerd、一次性 SQLite 和两个不同的主机名；同服聊天、挥刀、账号会话、预览/非规范主机拒绝、无认证的 ws 与跨站拒绝都必须通过。源码里没有令牌或生产数据库副本。

## 人工发布检查单（不会自动部署）

1. 原 Worker 先部署同一游戏提交，核对规范主机 HTML、入口 JS、动态 JS/CSS 的 SHA256。记下该 Git SHA。不要把自动预览接到生产。
2. 使用独立的 Wrangler 会话，只给予目标 Cloudflare 账户所需的 Pages 编辑和必要的账号只读元数据；不要授予 DNS、支付或数据库权限。永远不要把令牌、密码放进仓库或聊天。若仅本地验收，无需登录。
3. 从本目录操作。**首次**先运行 `../../node_modules/.bin/wrangler pages project list --json`，确认同账号中没有同名项目，再 `../../node_modules/.bin/wrangler pages project create sword-and-magic-play --production-branch main`。请在本目录（存在 Pages 配置及 _worker.js）运行，必须创建 Pages 而非 Workers；出现转 Workers 提示时停下。若名称已被使用，不要覆盖、接管或强制覆盖；为新项目另择名并更新配置/测试。核对 Pages 实际分配的规范主机，若带随机后缀需更新 env.production.vars.PUBLIC_HOST，不能放宽为任意 *.pages.dev。
4. 仅在确认目标是自己的备用项目后，在本目录运行：
   ```sh
   ../../node_modules/.bin/wrangler pages deploy ../../dist/pages-alternate --project-name sword-and-magic-play --branch main --commit-hash <原Worker已部署的游戏SHA>
   ```
   绝不在仓库根目录运行 wrangler deploy 来发布此备用站。只有 env.production 绑定 GAME；preview 和默认环境没有服务绑定，即使误打开独立部署别名也不能通过主机校验。禁止给预览绑定原 Worker。只用正式分配的规范域名访问游戏。
5. 线上只作匿名 GET 验收：HTML 和三个资源对 SHA；/api/health 状态与版本正确；/api/me、未认证 /ws 拒绝；/api/admin/reset-password 和非规范域名上的 API 拒绝。不要以真实玩家注册或改档来验收。旧 Worker、原域名、原存档均不需要改动。后续每个游戏版本要同步更新这份静态发布，防止协议错位；需要回滚只回退 Pages 部署至兼容版本。

Pages 静态响应不调用 Function。动态请求共用 Workers 免费日额度，Service Binding 内部调用不另收一次 Workers 请求费；DO 仍按一个现有世界计量。Pages 并非大陆本地网络的承诺。

[官方 Pages service bindings](https://developers.cloudflare.com/pages/functions/bindings/#service-bindings) · [环境隔离](https://developers.cloudflare.com/pages/functions/wrangler-configuration/#environment-specific-overrides) · [Pages 权限](https://developers.cloudflare.com/pages/configuration/api/#get-an-api-token) · [价格](https://developers.cloudflare.com/pages/functions/pricing/) · [China Network FAQ](https://developers.cloudflare.com/china-network/faq/#is-pages-available-in-mainland-china)
