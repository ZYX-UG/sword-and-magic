# 剑与魔法：晨风传说

同屏实时动作像素 RPG。探索晨风村、迷雾森林与远古遗迹，开宝箱、凑装备、打巨魔和世界首领；内置账号存档、组队、交易、拍卖行与竞技场。

技术栈：Phaser 3 + Vite + TypeScript（前端），Cloudflare Workers + Static Assets + 单个 Durable Object（SQLite 存储，实时 WebSocket），零外部数据库/Redis。

## 怎么玩

- 操作：`WASD`/方向键移动，或按住画面右下角方向按钮；鼠标瞄准；左键或 `J` 普攻；`Q` 或右键施法；空格翻滚；`E` 开宝箱/在神龛存档；回车聊天（`/w 玩家名 内容` 私聊，`/p 内容` 队伍频道）。键盘没反应时，先点一下游戏画面（别点聊天框），再试。
- 存档：神龛回满并设置存档点；死亡后 2 秒在存档点复活，不掉装备和金币。宝箱奖励每人一份；账号数据持久化在服务端。
- 路线：
  1. 村南森林西侧宝箱 → 火球术（在背包装备到法术槽）。
  2. 村东遗迹入口，用火球烧毁藤蔓（全服永久生效）。
  3. 遗迹走廊宝箱 → 影牙双匕、回响水晶；进入首领房才触发首领战。
  4. 森林南部击败森林巨魔 → 裂岩巨剑、血饮吊坠。
  5. 用裂岩巨剑击碎古树秘境入口的巨岩 → 秘境宝箱 → 影纹斗篷、治愈之光。
  6. 击败遗迹大厅的「遗迹守卫·摩洛克」→ 首杀必掉三件装备。
- 装备 4 槽：武器、护甲、饰品、法术，可随时更换或卸下。武器/防具/饰品/法术看属性与打法自由搭配。
- 社交：最多 4 人组队（在线队友共享首领奖励）；面对面交易（双方确认）；全服拍卖行（5% 手续费，48 小时有效）；村外/竞技场决斗（安全区不受伤，死亡不掉落）。

## 本地运行

需要 Node.js 20+（已在 Node 24 验证）。

```bash
npm install
npm run dev        # 先构建前端，再启动 wrangler dev: http://127.0.0.1:8787
```

其他命令：

```bash
npm run typecheck          # 前端 + Worker 类型检查
npm run build              # 仅构建前端到 dist/client
npm run test:smoke         # 联机冒烟测试（默认测 http://127.0.0.1:8787）
GAME_URL=https://你的域名 npm run test:smoke   # 对线上世界测试
```

冒烟测试会在目标世界注册两个随机测试账号，并上架/买入一件初始饰品（世界金币净增 9）。不要对正式运营的世界频繁跑。

## 部署到 Cloudflare（免费套餐即可起步）

1. 登录（会打开浏览器授权）：

   ```bash
   npx wrangler login
   ```

   也可用 API Token：PowerShell 设置 `$env:CLOUDFLARE_API_TOKEN`，Bash 用 `export CLOUDFLARE_API_TOKEN=...`。

2. 部署（构建前端 + 上传 Worker/DO）：

   ```bash
   npm run deploy
   ```

   成功后终端会输出 `https://sword-and-magic.<你的子域>.workers.dev`。Worker 名称在 `wrangler.jsonc` 的 `name` 修改。

3. 设置管理员 Token（用于重置忘记密码的玩家，可选但建议）：

   ```bash
   npx wrangler secret put ADMIN_TOKEN
   ```

4. 重置玩家密码：

   ```powershell
   $env:GAME_URL="https://你的域名"; $env:ADMIN_TOKEN="你设置的值"
   npm run admin -- <用户名> <新密码>
   ```

   接口：`POST /api/admin/reset-password`，需要 `Authorization: Bearer <ADMIN_TOKEN>`，JSON `{ "username": "...", "newPassword": "..." }`。

### 免费额度说明

- Workers 免费版 100,000 请求/天；Durable Objects（SQLite 后端）免费套餐也有每日额度和 13,000 GB-s 运行时间。
- 所有玩家在一个 Durable Object 里串行处理，真实能力取决于在线人数与操作频率。免费套餐适合小圈子/朋友服（远低于几十人同时长时间在线）；超额后服务会在额度重置前报错，重置时间为 UTC 00:00（北京时间 08:00）。人多请升级 Workers Paid。
- 不需要 D1/R2/KV，也没有额外必需的环境变量。

## 推送到 GitHub

```bash
git init
git add .
git commit -m "feat: sword and magic online action RPG"
git branch -M main
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

仓库里不要提交 `.env`、`.dev.vars`、`.wrangler/`、`node_modules/`（已在 `.gitignore`）。

## 项目结构

```
src/shared/     前后端共用：地图、物品/装备/法术定义与属性计算
src/server/     index.ts（账号/会话/静态资源路由）、world.ts（实时世界 Durable Object）
src/client/     main.ts（界面与输入）、game.ts（Phaser 场景）、audio.ts、textures.ts、style.css
scripts/        smoke.mjs（联机冒烟测试）、admin.mjs（重置密码）
wrangler.jsonc  Workers 配置（静态资源 + WORLD Durable Object 绑定）
```

## 账号与安全

- 用户名 3–16 字符（字母/数字/下划线/中文），密码 6–72 字符；密码用 PBKDF2-SHA256 加盐哈希存储，会话为 HttpOnly + SameSite=Lax Cookie（HTTPS 下带 `__Host-` 前缀和 Secure）。
- 只有服务端结算战斗、掉落和金币，客户端只发输入与意图。
- 忘记密码只能由持 `ADMIN_TOKEN` 的管理员通过脚本重置。
