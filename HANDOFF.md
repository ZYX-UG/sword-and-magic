# 交接文档：剑与魔法（给下一位 AI）

> **历史交接（0.1），下文不是当前发布操作说明。** 现行版本和发布范围见 [更新日志](CHANGELOG.md)、[同版本双入口检查单](ops/pages-alternate/README.md) 和实际源码。不要在正式服运行写入型测试。


更新时间：2026-12-25（Asia/Shanghai）。项目目录：工作区下的 `sword-and-magic/`。

## 0. 先读：当前任务状态

- 用户原本要求把 v0.2「打得爽」、v0.3「有得刷」、v0.4「有得探」、v0.5「一起玩」**全部做出来**（“一起上”），但随后明确暂停开发，要求先写这份交接文档。
- **当前代码没有任何 v0.2–v0.5 的新功能实现。** `HEAD` 仍是可玩的 0.1.0 初版加三次输入修复。路线图见第 6 节。
- 用户用中文交流，游戏内文案全中文。之前会话使用 caveman 精简口吻，这只针对聊天，不影响代码和文档。
- 用户希望之后能直接接着开发和上线；下一位 AI 应先同步 Git、读本文和 `README.md`，再动手。

## 1. 项目一览

- GitHub：<https://github.com/ZYX-UG/sword-and-magic>（分支 `main`）
- 线上：<https://sword-and-magic.524889292.workers.dev>
- 当前版本：`0.1.0`；最后代码提交：`063bc6c`（`fix: 改用物理键位捕获键盘输入，修复输入法下 WASD 失灵`）。本交接文档在其后单独提交，不改变游戏代码或版本。
- 技术栈：Phaser 3 + Vite 7 + TypeScript 前端；Cloudflare Workers + Static Assets + **单个 Durable Object**（SQLite 后端，WebSocket 实时同步）。没有 D1/KV/R2/Redis，没有外部数据库。
- 玩法：2D 俯视角实时动作像素 RPG。一个共享大世界（晨风村、迷雾森林、古树秘境、远古遗迹、竞技场），注册即自动建档，装备/金币/宝箱进度持久化；包含组队（最多 4 人）、私聊/队聊、面对面交易、拍卖行、决斗与世界首领。

线上验证记录（提交本文档前）：`origin/main == 本地 HEAD == 063bc6c54bb388d8bbc9d4d8af74797f5ac6249d`；`GET /api/health` 返回 `{"ok":true,"version":"0.1.0"}`。没有 Git tag、GitHub Release、CI workflow，部署是手工执行 Wrangler。

## 2. 本机环境、凭据和命令

本机是 Windows + PowerShell，Node v24、npm 11。工作目录为 `sword-and-magic/`。

### 已有但被 gitignore 的本机资源

- `.tools/cf-config/`：Wrangler OAuth 登录态（Cloudflare 账号已授权）。调用 Wrangler 前设置 `$env:XDG_CONFIG_HOME = "$PWD\.tools\cf-config"`。**里面是凭据，不要提交、不要打印内容。**
- `.tools/gh-cli/bin/gh.exe` 和 `.tools/gh-config/`：GitHub CLI 与登录态。用 gh 时设置 `$env:GH_CONFIG_DIR = "$PWD\.tools\gh-config"`。Git 远程是 HTTPS，本机 `git push` 已成功；如推送鉴权失败，先检查 gh/Git 凭据，不要强制推送。
- `.tmp/`：上一轮临时自动化脚本和日志（未入库）。有用的是：
  - `.tmp/e2e-live.mjs`：对**线上**跑真实无头 Chrome 的 CDP 端到端测试（20 项）。
  - `.tmp/e2e-cdp.mjs`：本地 8787 版本。
  - `.tmp/gameplay-bot.mjs`：本地 WebSocket 机器人，新账号从森林宝箱一路打到首领首杀（约 2.5 分钟）。
  - `.tmp/shots-live/`：线上 E2E 截图；`.tmp/bot5.log` 等：机器人日志。
- `.gitignore` 已忽略：`node_modules/`、`dist/`、`.wrangler/`、`.dev.vars`、`.env`、`.tmp/`、`.tools/`、`*.log`、`admin-token.txt`。
- 本机之前沙箱禁止子进程时，`npm install` 会报 `EPERM spawn`；用 `npm install --ignore-scripts` 后依赖可用。当前 `node_modules` 已装好；新机器直接 `npm install` 即可。
- 在本机跑 Vite 构建前，如遇临时目录权限问题，可先设置 `$env:TMP = "$PWD\.tmp"; $env:TEMP = "$PWD\.tmp"`（确保 `.tmp/` 存在）。

### 常用命令

```powershell
npm run typecheck          # 前端 + Worker 类型检查，改完必跑
npm run build              # 仅构建前端到 dist/client；Phaser 导致 >500kB 警告，正常
npm run dev                # 先 vite build 再 wrangler dev --port 8787（本地 http://127.0.0.1:8787）
npm run test:smoke         # 对 http://127.0.0.1:8787 的联机冒烟（36 项）
$env:GAME_URL="https://sword-and-magic.524889292.workers.dev"; npm run test:smoke
npm run admin -- <用户名> <新密码>   # 需同时设置 GAME_URL 与 ADMIN_TOKEN
```

本地 `dev` 没有自动 `${env.ADMIN_TOKEN}` 绑定；如需测密码重置，在项目根建 `.dev.vars`（如 `ADMIN_TOKEN=local-test-token`），不要提交，测完删除。本地 Durable Object 数据在 `.wrangler/state/`；要干净世界可停服务后删该目录。

### 手工构建、部署与验证

```powershell
$env:TMP = "$PWD\.tmp"; $env:TEMP = "$PWD\.tmp"
$env:XDG_CONFIG_HOME = "$PWD\.tools\cf-config"
$env:GH_CONFIG_DIR = "$PWD\.tools\gh-config"
git fetch --all --prune --tags
npm run typecheck
npm run build
npx wrangler deploy        # 每次部署会用本地 dist/client 上传静态资源和 Worker
node -e "fetch('https://sword-and-magic.524889292.workers.dev/api/health').then(r=>r.json()).then(console.log)"
```

部署成功会打印 Version ID 和 URL；Worker 名称/绑定/兼容日期在 `wrangler.jsonc`。`run_worker_first` 为 `/api/*`、`/ws`，其余走静态资源。线上 HTML 带 `Cache-Control: public, max-age=0, must-revalidate`；部署后客户端如仍旧版，先强制刷新（Ctrl+F5）。

### 版本与发布规则

- 版本号目前有**两处**：`package.json` 的 `version` 和 `src/server/index.ts` 的 `const VERSION = "0.1.0"`，必须同步改，否则 `/api/health` 和包版本不一致。`README.md` 没写版本号。没有 `CHANGELOG.md`，下次发版时新建。
- 发布流程（遵循 `github-game-release` skill）：先 `git fetch` 并确认远端没有新提交；改代码 → 更新两处版本和 CHANGELOG → `typecheck`/构建/测试 → commit → 打附注 tag `vX.Y.Z` 并 push commit 和 tag → 构建并 `wrangler deploy` → 验证 `git ls-remote origin refs/heads/main`、健康接口版本、线上页面/测试。禁止 `git push --force`、`git reset --hard`、`git clean -fd`。
- 之前版本没有 tag；不要重写历史。可考虑从下一个版本（建议 `v0.2.0`）开始打 tag。

### 线上凭据与生产数据

- 线上 Worker secret `ADMIN_TOKEN` 已设置过；值不在仓库、本文和 `.dev.vars` 中。需要重置密码时让项目所有者提供，或用 `npx wrangler secret put ADMIN_TOKEN` 重新设置（会替换旧的）。管理员重置接口：`POST /api/admin/reset-password`，`Authorization: Bearer <ADMIN_TOKEN>`，JSON `{username,newPassword}`。**不要把管理员令牌写进代码、文档、聊天或提交。**
- 线上世界被冒烟测试和 E2E 注册过随机测试账号（如 `smokeA_*`、`smokeB_*`、`e2e_*`），并有一件初始饰品交易导致的少量金币变化（净增 9）。不要对正式世界频繁跑 `test:smoke` 或 E2E，它们会建新账号、改变世界金币/拍卖数据。

## 3. 代码地图

```
src/shared/map.ts       地图瓦片、碰撞、宝箱/神龛/藤蔓/巨岩/竞技场/首领房定义（双端共用）
src/shared/items.ts     装备、法术、初始装备、属性合成 deriveStats（双端共用）
src/server/index.ts     Worker 入口：账号/会话 API、管理员重置、/ws 鉴权、静态资源
src/server/world.ts     World Durable Object：世界 tick、战斗、怪物 AI、掉落、社交、SQLite
src/client/main.ts      DOM UI/认证/HUD/背包/社交/交易/拍卖/帮助/输入桥接
src/client/game.ts      Phaser 场景：地图渲染、实体平滑、特效、目标/提示、键盘/鼠标动作
src/client/textures.ts  程序生成像素纹理与物品图标
src/client/audio.ts     合成音效（无音频资源文件）
src/client/style.css    全部界面样式
scripts/smoke.mjs       联机冒烟测试
scripts/admin.mjs       管理员重置密码 CLI
index.html / vite.config.ts / tsconfig*.json / wrangler.jsonc
```

### 服务端入口 `src/server/index.ts`

- 导出 `World`；入口 `fetch`：
  - `/api/*` → `handleApi`：`GET /api/health`、`POST /api/register`、`POST /api/login`、`GET /api/me`、`POST /api/logout`、`POST /api/admin/reset-password`。
  - `/ws` → 校验 Origin host 与请求 host 一致（如带 Origin）、用 `sm_session` Cookie 查会话，然后转发给 `env.WORLD.idFromName("world")` 的 `fetch`（设置内部头 `x-user`）。
  - 其余 → `env.ASSETS.fetch`。
- 密码 PBKDF2-SHA256、50000 次迭代、16 字节随机盐；会话 token 是 32 字节随机十六进制，数据库存 SHA-256 哈希，有效期 7 天。Cookie 实际名是 `sm_session`：`HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`，非 localhost 的 HTTPS 追加 `Secure`。
- **文档与实现不一致**：`README.md` 第 105 行写会话有 `__Host-` 前缀，但代码没加；改 Cookie 名会踢掉所有现有登录并影响测试，不要为文案随意改代码，修文档时再斟酌。
- 用户名规则：代码实际是 2–16 位中文/字母/数字/下划线（`USERNAME_RE`）；密码 6–72 位。注册/登录请求体上限 4096 字符。（README 写的用户名 3–16 与代码不一致，与 Cookie 前缀同属文档陈旧，见第 5 节。）

### 世界 Durable Object `src/server/world.ts`（约 1560 行，核心）

SQLite 表（构造函数里 `CREATE TABLE IF NOT EXISTS`）：

- `users(username PK, salt, hash, created_at)`：账号。
- `sessions(token_hash PK, username, expires_at)`：会话。
- `players(username PK, data TEXT)`：整个 `PlayerData` 存 JSON。
- `market(id INTEGER PK AUTOINCREMENT, seller, uid, item_id, price, expires_at, created_at)`：拍卖行。
- `meta(key PK, value)`：世界级状态，当前只有 `flags`（`{vines, boulder}`）。

`PlayerData`（`world.ts` 第 10–19 行）：`x, y, inventory: {uid,itemId}[], equipped: Partial<Record<slot,uid>>, gold, opened: string[]（已开宝箱 id）, checkpoint: {x,y}, bossKills`。`starterData()` 给 3 件初始装备（铁剑、学徒布袍、旅者护符）、30 金币、空 `opened`、神龛存档点，武器/护甲/饰品默认穿上，法术槽空。在线玩家在内存 `players: Map<string, P>`，掉线/定时落盘；离线玩家用 `withData()` 直接读改写 DB JSON。**新增持久字段必须同时照顾 `starterData`、`loadPlayer` 的默认值、`savePlayer` 写回、`withData` 的离线读写；旧存档要向后兼容。**

循环与同步：

- 有玩家在线时 `alarm()` 约每 50ms 触发 `step(now)`；`dt < 40ms` 直接跳过，`dt` 上限 250ms。`step` 顺序：`updatePlayers`（移动/翻滚/回血蓝/复活/决斗中止）→ `updateEnemies` → `updateProjectiles` → `updateTrades` → 清过期邀请 → 每 10s 存所有在线玩家 → 每 30s 清过期拍卖 → 每 60s 清过期会话 → `broadcast(snapshot)`。每轮广播都给全部 WebSocket 发全量快照，是免费套餐下的主要流量来源，加内容时别随意加高频广播。
- 新 WebSocket 连接会踢掉同账号旧连接（close 4001）。连接后依次发：`welcome`（you/now/flags/opened/inventory/equipped/gold/stats/checkpoint/bossKills）、`sync`（含 party）、`marketList`、`s` 快照，再广播 online。
- 服务端权威：客户端只发意图，伤害、掉落、金币全部服务端算。

客户端→服务端 WS 消息（`handleMessage`，第 983 行起）：

- `input {keys:{up,down,left,right}, aim}`：移动方向与瞄准角（弧度），服务器直接存并用于移动/翻滚方向。
- `attack {aim}` / `cast {aim}` / `dash {aim?}` / `interact`：普攻、施法、翻滚、交互（开箱/神龛）。
- `equip {slot, uid|null}`：槽位 `weapon|armor|trinket|spell`；空 uid 表示卸下。
- `chat {text, to?}`：公开/私聊/`/p` 队聊（由 `handleChat` 解析）。
- `social`、`party`、`trade`、`market`、`duel`：动作型消息，实现在 `handleSocial`/`handleParty`/`handleTrade`/`handleMarket`/`handleDuel`；具体 action 字段看源码和 `scripts/smoke.mjs`。

服务端→客户端 WS 消息（客户端 `main.ts onMessage` + `game.ts applySnapshot/playFx` 消费）：

- `welcome`、`sync`（inventory/equipped/gold/opened/stats/hp/mp/checkpoint/bossKills/party）、`marketList`、`online`、`toast`、`s` 快照（`now, players[{name,x,y,hp,maxHp,mp,maxMp,aim,dead,w}], enemies[{id,type,x,y,hp,maxHp,dead}], projectiles[{id,kind,x,y,enemy}], flags`）、`flags`、`fx`（`kind`: swing/cast/heal/blink/dash/chest/shrine/enemySwing/nova/hit/miss/death/gate/equip/duelStart 等）、邀请类消息（partyInvite/tradeReq/trade/tradeView/tradeDone/duelInvite 等）、`respawn`。
- 想加 Boss 预警/新特效/新状态：通常要扩展快照字段（如预警实体）或加新的 `fx.kind`，并同步改 `game.ts` 的渲染/清理，旧客户端要能忽略未知字段。

战斗与数值现状：

- `ENEMY_DEFS` 4 种：`slime`（森林史莱姆）、`skeleton`（遗迹骷髅兵）、`troll`（森林巨魔，精英，掉裂岩巨剑+血饮吊坠+40 金币）、`boss`（遗迹守卫·摩洛克）。`ENEMY_SPAWNS` 共 11 个刷新点，在 `map.ts`。
- 怪物 AI 目前很朴素：最近玩家进入 `aggro` 且不在村庄、未超过 `leash` 就追；近身按 `cd` 打一下；离出生点太远/无目标时回家并回血。Boss 只在玩家进入 `BOSS_ROOM` 时选目标；所有怪物有击退/互相分离。**Boss 已有二阶段雏形**：血量 ≤50% 后约每 3.2 秒放 12 发 `orb` 弹幕（`updateEnemies` 第 677–689 行）。v0.2 应在此基础上扩展，不要说“目前没有二阶段”。
- 普攻（`tryAttack`）：近战扇形（`range`/`arc`）或 `projectile:"bolt"` 远程；可同时命中多个敌人；巨剑 `breaksCrack` 可击碎巨岩。PvP 仅在双方同意决斗且不在安全区，或双方都在竞技场时生效（`canPvp`）。
- 法术（`tryCast`）：`fireball` 投射物，烧藤蔓；`heal` 回血；`blink` 朝瞄准方向找可站立位置瞬移。`tryCast` 当前用白名单 `["fireball","heal","blink"]`，加新法术要改这里和 `items.ts` 的 `SpellDef.type` 及客户端特效。
- 伤害：`hurtEnemy` 负责对怪伤害、暴击、吸血、低血增伤、Boss 人数缩放；`hurtPlayer` 负责闪避/减伤/决斗/死亡。死亡 2.2 秒后在 `checkpoint` 复活（不掉落），附近无敌 2.2 秒。无掉落装备/金币。
- 掉落与宝箱：`tryInteract` 里硬编码 3 个宝箱奖励；`grantItem` 按 `itemId` **全账号唯一**，已有同一物品自动换 50 金币（`已拥有...转化为 50 金币`）。**做随机词条/可重复刷装备前必须改这个模型**，否则同底材永远无法多件持有。
- 世界机关：`openVines`（火球烧藤蔓，全服永久）与 `breakBoulder`（裂岩巨剑击碎巨岩，全服永久），存 `meta.flags` 并广播 `flags`/`fx gate`。

社交/经济（都有冒烟覆盖，改装备实例格式时全都要跟着改）：

- 聊天、私聊、队聊；组队 `MAX_PARTY=4`，队长离开自动转移；离线清理邀请/交易/决斗/队伍。
- 面对面交易 `Trade` 存双方物品 uid 与金币，双方确认后 `executeTrade`（物品 uid 在双方背包转移，检查锁定/金币）。
- 拍卖行：`market` 表；上架要求物品未装备且不在交易；48 小时过期自动退回；成交扣 5% 手续费；不能买自己的；同一 uid 在背包/拍卖中互斥。加词条后 `market` 表目前只存 `item_id`，需要迁移（加列或存实例 JSON）并处理旧行。
- 决斗邀请/接受，村内拒绝，死亡不掉落；竞技场可自由 PvP。尚无积分/排行榜。

### 共享定义 `src/shared/items.ts` 与 `map.ts`

- 4 个装备槽：`weapon / armor / trinket / spell`。当前共 13 件：武器 `iron_sword, great_sword, twin_daggers, ember_staff`；护甲 `cloth_robe, shadow_cloak, iron_armor`；饰品 `traveler_charm, blood_amulet, mana_crystal, berserker_ring`；法术 `fireball, heal, blink`。
- `ItemInstance = {uid, itemId}`；`deriveStats(inventory, equipped)` 直接从槽位物品定义汇总属性（maxHp/maxMp/speed/manaRegen/dr/dodge/lifesteal/lowHpBonus/crit/dmg/cd/range/arc/knockback/projectile/spellPower/breaksCrack）。没有品质、词条、强化等级、套装。加随机词条时 `deriveStats`、所有显示名（`itemName`）、背包/交易/拍卖/同步都必须使用实例而不仅是 `itemId`。
- `map.ts`：`TILE=32`、`MAP_W=48`、`MAP_H=36`，`buildMap()` 生成固定地图；`T` 瓦片：Grass/Dirt/Stone/Water/Tree/Wall/Vine/Crack/Sand/Flower；`isBlockingTile`（Water/Tree/Wall 实心，Vine 未烧/ Crack 未碎时实心）；`canStand` 查圆形四角点。区域矩形：`VILLAGE (4,4)-(16,13)` 安全区、`ARENA (18,2)-(23,7)`、`BOSS_ROOM (39,5)-(45,19)`。`CHESTS`：`forest1 (8,25)`→火球+30 金币；`ruins (34,6)`→影牙双匕+回响水晶+60；`grove (22,32)`→影纹斗篷+治愈之光+80。存档神龛 `(8,8)`，出生点 `(10,11)`。**目前只有一张 48×36 地图**，扩展区域前先设计玩家 `zone` 或扩大地图，不能只改客户端。

### 客户端（`src/client/`）

- `main.ts`：DOM 认证界面（登录/注册）、`boot()`、`bindUI()`、`connect()` 建立 WS、`onMessage` 分发、`applySync`/`updateHud`/`renderGearMini`/`updateCooldowns`/`renderParty`、五个弹窗 `renderInventory/renderSocial/renderTrade/renderMarket/renderHelp`、聊天/私聊/队聊、`send()` 与 `refreshEnabled()`（当未登录/断线/弹窗开启/聊天聚焦/死亡输入等时禁用游戏输入）。输入 bridge：`bridge.enabled` 由 `refreshEnabled` 控制；窗口指针位置写入 `bridge.pointer`；屏幕方向按钮写 `bridge.pad`；`bridge.opened`、`bridge.flags`、`bridge.snapshot` 缓存给场景初始化。
- `game.ts`（约 700 行）：`GameBridge`（scene、send、localName、enabled、opened、flags、snapshot、pointer、pad）；`GameScene` 用 Phaser 创建，贴图由 `textures.ts` 运行时 canvas 绘制。地图固定 1.25 倍缩放，相机跟随本地玩家并限制在地图边界。玩家/敌人/投射物用服务器快照目标坐标做插值（`tx,ty` → 精灵平滑）；`setOpened`、`applyFlags`、`applySnapshot`、`respawn`、`playFx` 处理服务器消息。键盘在 `create()` 里直接监听 `window` 的 `keydown/keyup/blur`：用物理 `e.code`（`KeyW/A/S/D`、方向键、`KeyJ/Q/E/Space`），不依赖输入法 keyCode；聊天输入框/弹窗/禁用时直接忽略；`update()` 合成键盘+方向按钮状态，约每 100ms 或按键变化时发 `{t:"input"}`；动作键用 `actionQueue` 去重后发送对应意图；`bridge.enabled` 变 false 时发一次全假输入并清空状态。**不要退回 Phaser `addKeys`/`JustDown`；用户就栽在输入法 keyCode 上。** 屏幕方向键和 toasts 位置等 CSS 细节见 `style.css`（`#movePad` 右下 14px/bottom 78px，#toasts` bottom 186px；1366×860 下不与 chat/actionBar 重叠，有 E2E 检查）。
- `textures.ts`：全部程序生成——地面瓦片（`grass/dirt/stone/sand/water/wall` 多变体、`flower/vine/boulder/chest/shrine`）、玩家 `PALETTES` 配色、史莱姆/骷髅/巨魔/Boss 精灵、投射物、`itemIcon(itemId)` 的 dataURL 图标。没有外部美术素材，也没有帧动画系统，玩家/敌人主要是单帧图片加位移/旋转/缩放/色调反馈。升级 32×32 多方向行走/攻击动画需要自行生成帧或换素材管线。
- `audio.ts`：WebAudio 合成音效 `sfx.play(name)`；首次 pointerdown/keydown 解锁。没有背景音乐。
- `index.html`/`style.css`：界面是暗色面板 + 金色点缀；HUD 左上血蓝条和装备小图标，顶部 Boss 条（目前一直显示）、任务提示条；左下功能坞（背包/社交/交易/拍卖行）、聊天框；底部动作提示（左键/J、Q/右键、空格、E、翻滚/法术冷却）；右下方向按钮。

## 4. 已完成的验证（交接前）

- `npm run typecheck` 与 `npm run build` 在最后提交前的代码上通过（16 个文件构建，Phaser chunk 约 1.27MB，只有体积警告）。
- `scripts/smoke.mjs`：本地与线上各通过 **36/36**（覆盖：health、未登录 401、注册/重复注册/短密码/错密码/登录/me、注册后 WS welcome/sync/snapshot、初始装备与金币、Boss 存在、flags、移动、聊天/私聊、在线列表、组队/队长转移、交易邀请/视图/双确认成交/取消、村内决斗被拒、拍卖上架/购买/税费、远处 interact 无效、登出会话失效）。该脚本会注册随机 `smokeA_*`/`smokeB_*` 并交易一件饰品（世界金币净增 9），是它改变了世界数据。
- 线上无头 Chrome E2E（`.tmp/e2e-live.mjs`）：**20/20** 通过——页面加载/health 版本、认证界面显隐、注册进入世界、HUD 初始值（金币 30、80/80、100/100、未装备法术、3 件初始装备图标）、画布尺寸、按住 `D` 移动、`ArrowUp` 移动、模拟输入法 `key="Process"`+`keyCode=229` 的 `S` 仍能移动、同样 keyCode 的 `Q` 触发“尚未装备法术”提示、方向按钮布局不重叠、鼠标按住右方向键移动且按下高亮、聊天广播、打开背包/社交/交易/拍卖行/帮助弹窗且内容存在、登出回认证页、忽略预期 `/api/me` 401 后控制台零错误。
- 本地玩法机器人（`.tmp/gameplay-bot.mjs`）：新账号完整通关流程 **PASS**（森林宝箱→火球→烧藤蔓→遗迹宝箱→击杀巨魔→裂岩巨剑→击碎巨岩→秘境宝箱→治愈之光→击杀 Boss→首杀三件奖励+bossKills=1）。该次运行在 0.1.0 服务端逻辑上，之后三次提交只改客户端输入，未改服务端。
- 线上当前部署版本：`0.1.0`，健康接口已验证。更早的部署流水和版本号仅为记录，不是待办。

## 5. 已知坑和约束

1. **WASD 被浏览器扩展拦截**：用户 Edge 的 `Global Speed: 视频速度控制` 扩展用全局快捷键抢走 `W/A/S/D`，左上角会弹 1.0/0.9/1.1/1.2 的速度提示；这不是游戏 bug，任何游戏代码都拦不住。已告知用户关闭/禁用该扩展或改用方向键/屏幕按钮。游戏自身已用 `e.code` + `preventDefault` 处理 IME，并保留方向键和屏幕方向按钮；不要把 `e.code` 改回 `e.keyCode`。
2. README 有两处与代码不一致：写了 `__Host-` Cookie 前缀但实际 Cookie 名是 `sm_session`；写了用户名 3–16 位但代码是 2–16 位。不要直接改 Cookie 名或收紧用户名规则，以免踢掉现有登录/破坏兼容；修文档即可。
3. 版本号有 `package.json` 和 `src/server/index.ts` 两处；必须同步。
4. 单 Durable Object + 每 50ms 全量快照广播：加入更多玩家/怪物/特效/区域时，注意 Workers 与 DO 免费额度（请求数、CPU/GB-s、SQLite 读写行数），避免高频 DB 写入和超大快照；任何在线玩家都持续驱动 alarm。
5. 所有线上玩家共享一个 `"world"` 实例和一张地图、一套全局 flags；没有房间/分流/副本。
6. 物品是账号唯一底材（`grantItem` 去重转金币），实例只有 `{uid,itemId}`，交易/拍卖只存 `uid`/`item_id`；随机词条、品质、强化、可重复掉落都要求先改实例模型、持久化和交易/拍卖结构，并考虑旧数据迁移。
7. Boss 已有半血弹幕二阶段，其它 AI 往往不知道；先读 `world.ts` 再改战斗。
8. 机器人/E2E/冒烟都有测试副作用（建号、开世界机关、打 Boss、改金币/拍卖、可能留 `.tmp` 截图）；不要对正式世界随意重复跑。`.tmp/gameplay-bot.mjs` 依赖 Node 24 直接运行 TS 源导入（`../src/shared/*.ts`）并且只在本地 8787 跑，不属于仓库。
9. 改服务端或共享类型后要同时跑 `npm run typecheck`、`npm run build`；改界面/输入时重跑 `.tmp/e2e-live.mjs`（若它因账号/缓存失败先看截图和 CDP 日志）；改玩法时跑本地 `gameplay-bot.mjs` 与冒烟。
10. 本机 `wrangler` 必须带 `XDG_CONFIG_HOME` 才能复用登录态；`gh` 必须带 `GH_CONFIG_DIR`。`.tools/` 不随仓库走，换机器需重新登录或提供 `CLOUDFLARE_API_TOKEN`。
11. 用户当前在 Edge 浏览器玩线上；部署后需 Ctrl+F5，并先点一下游戏画面再按键。

## 6. 用户已确认的路线图（尚未实现；“一起上”）

以下为上一轮给用户的方案，用户回复“一起上”，随后暂停以写交接文档。下一位 AI 应按此范围实现；建议拆成可独立上线的 v0.2→v0.5 多次发布（每次跑测试、打 tag、部署验证），而不是憋一个巨型提交。开始前如遇到与用户偏好冲突的重大取舍（如是否新增副本实例），再问用户；不要重新要用户确认已经批准的范围。

### v0.2「打得爽」

- Boss 改为更完整的多阶段：在现有半血弹幕之外，增加带地面预警的技能（砸地 AoE、扇形喷吐、召唤骷髅），并让预警/阶段变化在客户端清晰可见、可躲避；注意组队人数缩放和已有 50% 二阶段逻辑。
- 精英怪词缀（如狂暴、护盾、召唤）+ 2 种新敌人，让森林/遗迹不换皮（`ENEMY_DEFS`、`initEnemies`、`updateEnemies` 与客户端贴图/血条）。
- 打击反馈：伤害数字（`fx hit` 已有，增强）、命中闪白、短硬直、屏幕震动、Boss 技能报警和更清楚的音效（`game.ts playFx`、`audio.ts`、可能新 `fx.kind`）。
- 玩家与敌人升级为 32×32 四方向行走/攻击动画，Boss 加受击/施法动作（`textures.ts` 目前是程序生成单帧；需要帧生成/动画状态机）。
- HUD 清理：Boss 血条只在进入 Boss 房/相关战斗时显示，增加小地图与当前任务进度（`main.ts updateHud`、`style.css`、新增 DOM）。

### v0.3「有得刷」

- 装备保持 4 槽（武器/护甲/饰品/法术），加入随机词条（暴击、吸血、冷却缩减、元素伤害、移速等）、品质（普通/稀有/史诗）与 6–8 件新装备、2 个新法术、2 套有玩法差异的套装（例如攻速暴击流、冷却/技能流）。不要只堆数值。
- 村庄铁匠：金币强化装备（有上限），并加入金币消耗出口。
- 悬赏板：可重复目标（击杀指定精英、通关遗迹、拍卖成交等），奖励金币/材料；宝箱保持首通奖励。
- 关键改造点：`ItemInstance` 扩展词条/品质/强化等级；`deriveStats`、`itemName` 展示、`grantItem` 当前唯一底材逻辑、`sync`/背包 UI、`trade`/`market` 存储与校验、旧存档默认迁移。先定数据模型再下笔。

### v0.4「有得探」

- 新增 2 个区域（例如腐沼、晶洞），各有独立敌人、环境机制和一个小 Boss；遗迹 Boss 作为阶段终点。当前单地图架构需要先设计区域/传送（共享 `map.ts`、服务端位置与碰撞、客户端渲染/相机、快照过滤，或把地图扩大并分区）。
- 区域按顺序解锁；加入传送石碑/路标检查点，死亡回到最近存档点，保留装备和已开宝箱（扩展 `PlayerData.checkpoint`，可能新增 `zone` 与解锁字段，注意旧存档默认值）。
- 支线任务链、隐藏房间、钥匙机关，把当前约 4 步主线扩成完整章节（任务状态可持久化，任务进度 UI）。

### v0.5「一起玩」（可选但用户说一起上）

- 竞技场积分/排行榜（前 10 展示在面板里）；组队打精英额外掉落或更快刷新；拍卖行成交记录。
- 明确不做副本实例、公会（会显著增加单 DO 架构复杂度）；如以后要做，重新评估。

### 不要做的事

- 不新增引擎、服务器、外部数据库或重依赖（继续 Phaser 3 + Workers + 单 DO SQLite）。
- 不做全掉落 PvP、程序生成开放世界、内购/支付、公会/副本实例（当前范围外）。
- 不重写现有登录、社交、交易、拍卖、存档去“顺手重构”；先保住已有 36 项冒烟和 20 项 E2E。

## 7. 建议的下一步

1. `git fetch --all --prune --tags && git status -sb` 确认干净且远端无新提交；读 `README.md` 和本文。
2. 起本地 dev（带 TMP/TEMP 环境），跑 `npm run typecheck` 和 `npm run test:smoke` 确认基线。
3. 先做数据模型设计：随机词条/实例、区域或 zone 字段、任务/石板存档、竞技场积分，决定 SQLite 兼容策略（只存 JSON 扩展 vs 新列/新表）。
4. 按 v0.2 → v0.5 分阶段实现；每阶段补测试（服务端战斗/掉落/存档迁移、客户端关键交互），更新 README/CHANGELOG，发版打 tag，部署后用 `/api/health` 和线上 E2E 验证。
5. 发布报告必须包含：部署前远端状态（ahead/behind、tip SHA、tag/线上版本）→ 新版本 + commit SHA + tag → 部署状态 + 线上版本/提交验证；未验证项如实说明。
