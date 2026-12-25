# 剑与魔法：晨风传说

同屏实时动作像素 RPG。探索晨风村、迷雾森林、远古遗迹，以及 v0.4 新增的腐沼湿地与龙眠洞窟；开宝箱、刷词条装备、强化、做悬赏、打精英和多阶段首领。内置账号存档、神龛传送、组队、交易、带成交记录的拍卖行，以及带 Elo 积分排行榜的竞技场。

技术栈：Phaser 3 + Vite + TypeScript（前端），Cloudflare Workers + Static Assets + 单个 Durable Object（SQLite 存储，实时 WebSocket），零外部数据库/Redis。

## 怎么玩

- 触屏：左拇指拖动摇杆移动并转向，松手停步；右拇指可同时点攻击、施法、翻滚或交互。轻点场地只瞄准、不攻击；右上「菜单」收纳地图、目标、背包等功能，「聊天」打开后可输入并发送。
- 键鼠：`WASD`/方向键移动，或按住画面右下角方向按钮；鼠标瞄准；左键或 `J` 普攻；`Q` 或右键施法；空格翻滚；`E` 开宝箱 / 在神龛存档 / 转图腾 / 点亮符文石柱；回车聊天（`/w 玩家名 内容` 私聊，`/p 内容` 队伍频道）。键盘没反应时，先点一下游戏画面（别点聊天框），再试。
- 存档：神龛回满、设置存档点并解锁该神龛的传送目的地；按「传送」按钮在已点亮神龛间传送。死亡后 2 秒在存档点复活，不掉装备和金币。宝箱奖励每人一份；账号数据持久化在服务端。
- 路线：
  1. 村南森林西侧宝箱 → 火球术（在背包装备到法术槽）。
  2. 村东遗迹入口，用火球烧毁藤蔓（全服永久生效）。
  3. 遗迹走廊宝箱 → 影牙双匕、回响水晶；进入首领房才触发首领战。
  4. 森林南部击败森林巨魔 → 裂岩巨剑、血饮吊坠。
  5. 用裂岩巨剑击碎古树秘境入口的巨岩 → 秘境宝箱 → 影纹斗篷、治愈之光。
  6. 击败遗迹大厅的「遗迹守卫·摩洛克」→ 首杀必掉炎心法杖、骑士板甲、狂战之戒。
  7. 沿村落往南的林间土路进入「腐沼湿地」：在西南点亮腐沼神龛；到东北侧转动腐沼图腾退去南部荆棘；击败深处「腐沼领主·格鲁姆」→ 首杀霜语法杖、星辉长袍、霜爆新星；在西南腐沼宝箱开出风暴之弓、疾风之靴。
  8. 从古树秘境东侧石路进入「龙眠洞窟」：依次点亮三座符文石柱（西北、东北、中北）开启地脉之门；点亮洞窟神龛；击败最深处「地脉守卫·泰坦」→ 首杀连锁闪电、龙鳞胸甲、汲血镰；洞窟宝箱还有龙鳞胸甲、汲血镰。
  9. 神龛界面「传送」可在晨风、腐沼、龙眠三处已点亮神龛间往返。
- 敌人：精英怪带「狂暴 / 护盾 / 唤群」词缀并掉额外装备；三位首领各有 3 阶段，会在地上显示预警范围/扇形（红圈、冲锋线、毒沼、地刺、雷柱等），及时走位或翻滚躲避。HUD 会显示首领阶段与血条，右上角小地图标出宝箱、神龛、任务点和首领；任务条会引导当前目标与封印进度。
- 装备：四槽（武器、护甲、饰品、法术）可随时更换或卸下。装备有普通/精良/稀有/史诗品质与随机词条（生命、攻击、暴击、吸血、闪避、移速、减伤、法力、法术强度等）；可在背包花费金币强化至 +5。悬赏面板有 3 个击杀任务（击杀计数，完成后领取金币并自动进入下一轮）。
- 社交：最多 4 人组队（在线队友共享首领奖励；组队击败精英时每多一名在线队员，所有在线队员额外获得 +20% 金币，最多 +60%）；面对面交易（双方确认）；全服拍卖行（5% 手续费，48 小时有效；面板可查看最近 20 条成交记录，含买家、卖家、成交价与卖家到账）；村外/竞技场决斗（安全区不受伤，死亡不掉落）。决斗或在竞技场击败其他玩家会按 Elo 规则结算积分（初始 1000），「社交」面板显示个人积分、胜负场与积分排行榜。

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

可选触屏验收（仅本地）：安装 Python Playwright 和 Chromium，启动本地服后运行 `python3 scripts/test-touch.py`。
横竖屏实测、双指输入和截图写入 `.tmp/touch/`；可用 `CHROMIUM` 指定浏览器、`GAME_URL` 指定回环端口。

冒烟测试会在目标世界注册两个随机测试账号，并上架/买入一件初始饰品（世界金币净增 9）。不要对正式运营的世界频繁跑。

## 版本记录

- 未发布：新增触屏摇杆与独立动作区，适配手机横竖屏 HUD、菜单、聊天及弹窗。

- v0.5.0：竞技场 Elo 积分与社交面板排行榜；组队精英金币加成（每多一名在线队员 +20%，上限 +60%）；拍卖行最近 20 条成交记录。
- v0.4.0：腐沼湿地与龙眠洞窟、多阶段首领与技能预警、精英词缀、装备品质/随机词条/强化、悬赏；合并包含 v0.2/v0.3 的战斗体验与成长内容。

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
