# 星陨天宫与 v0.7 换新

v0.7.0 在原有世界南侧新增终章区域「星陨天宫」，同时替换角色/伙伴美术与全站 UI 主题。旧存档与旧玩法不受影响。

## 进入条件与流程

1. 在龙眠洞窟南半部击败首领「地脉守卫·泰坦」（`caveboss`）。
2. 从泰坦所在的洞窟下半区继续向南，在南墙中央直接穿过已解封的星门，进入星轨回廊，再沿星桥抵达观星台。开门是世界共享状态，过门不用按交互键。
3. 在观星台按 E 点亮三枚星盘机关（`STAR_SEALS`：`starA/starB/starC`，位置见 `src/shared/map.ts` 的 `STAR_SEAL_POS`）。服务端在 `WorldRoom` 的交互处理中记录 `next.starA/starB/starC`，每点亮一枚广播 `{t:"flags",flags}` 与进度提示（`1/3`、`2/3`、`3/3`）。
4. 三枚全部点亮时 `next.starCore = next.starA && next.starB && next.starC`，推送 `fx gate starCore` 并提示「三枚星盘同时共鸣，天宫核心的结界消散了！」，核心入口打开。
5. 进入天宫核心挑战首领「星陨守望·阿斯特拉」（`ENEMY_DEFS.starlord`：2200 生命、`kit:"star"`、`summonType:"comet"`）。血量阈值 `>66% / >33%` 分三阶段，阶段变化会重置技能节奏。
6. 首次击杀记录 `p.title = "星陨守望者"` 与 `p.cleared = true`，首杀奖励 `starfall_blade`（星陨之刃）、`starweave_robe`（星织法袍）、`astral_eye`（星界之眼）、`meteor`（陨星术）；重复击杀走金币与随机装备池。

## 阿斯特拉技能（服务端权威）

- **陨石雨**（`kit === "star"` 的砸地技能）：以目标落点为中心，一阶段落 3 发、三阶段落 5 发；每发预警圈半径 68（5 发时 76），单发伤害为 `round(dmg * 0.85)`，落点间隔 150ms，预警 900ms + `i*150ms`，金橙色 `meteor` 特效。
- **星光柱**（二阶段起）：锁定目标脚下，半径 54（三阶段 62），预警 980ms，伤害 `round(dmg * 0.95)`；三阶段追加一发侧向光柱（`+160ms` 延迟、预警 1140ms）。
- **星辉弹幕**（二阶段起）：无预警快速弹幕，二阶段 12 发、三阶段 14 发。
- **召唤**（三阶段）：召唤 `comet` 星陨兽，场上最多 4 只，间隔 12 秒。
- 基础攻击距离 72；技能与数值均在 `src/server/world.ts`。客户端 `playFx` 只负责预警圈/落点/坠星与爆炸等视觉效果，不结算伤害。

## 新奖励与成长

- `starfall_blade`：武器，星陨守望毕业兵刃，高伤害/暴击/击退，法术伤害 +15%。
- `starweave_robe`：法袍，生命 +160、法力 +60、减伤 12%、法术强度 +25%。
- `astral_eye`：饰品，暴击 +8%、吸血 +8%、法力 +40、法术强度 +15%。
- `meteor`（陨星术）：`cost` 55、冷却 8 秒、威力 70、射程 360、半径 110、减速 35% 持续 1.5 秒，落点金橙预警 900ms 后爆发；装备后原本的「火球术」槽位变为陨星术。
- 三件星陨装备（武器/护甲/饰品）可激活套装 `astral`「星陨守望」。

## 美术与 UI

- 角色/伙伴像素素材：Ninja Adventure Asset Pack（Pixel-Boy & AAA，CC0 1.0），上游工程 <https://github.com/pixel-boy/NinjaAdventure>。使用文件位于 `public/assets/ninja/`：`ninja_blue.png`、`samurai_blue.png`、`samurai_green.png`、`pig.png`、`heart.png`。上游仓库没有 LICENSE 文件，许可声明见 <https://pixel-boy.itch.io/ninja-adventure-asset-pack>（CC0）。
- `src/client/textures.ts` 负责将角色帧重绘进本项目贴图、程序化生成新首领/怪物/道具/星宫地块；`src/client/style.css` 与 `index.html` 负责深空墨绿 + 青玉 + 鎏金 UI 覆盖层与移动端布局。
- 通关纪念 `renderEnding` 展示称号、已击败首领数与竞技场积分；`localStorage` 按账号只自动弹出一次，也可从帮助再次打开。

## 验证

- `npm run typecheck` 与 `npm run build` 通过。
- 新增 `npm run test:star`（`scripts/test-star-palace.mjs`，Miniflare + workerd 隔离世界）：校验 2200 生命首领存在、逐枚点亮星盘进度、结界在未全亮前保持关闭、全亮后 `starCore=true` 且广播 `gate starCore`、通关称号与 `cleared` 跨重连持久化；结果 `ALL v0.7 WORLD CHECKS PASSED`。
- 既有回归（战斗时间线、战斗世界、翻滚/行走预测、快照编解码与成本、练习模式、五人组队、拍卖行经济、世界源）与 `npm run test:smoke`（36/36）全部通过。
- 视觉验证脚本 `.tmp/verify-v07.mjs` 覆盖桌面登录、村庄/洞窟、背包、帮助、通关纪念弹窗、390×844 移动端游戏与菜单；检查新主题、HUD、无横向溢出与无浏览器控制台报错。截图在 `.tmp/shots-v07/`（本地临时产物，不提交）。

## 已知边界

- 本地验证使用无头浏览器与本地 Miniflare 世界，不代表线上真实玩家网络延迟下的体验；命中、弹道、掉落、PK 与称号仍完全由服务端结算。
- 线上生产世界只在部署后做匿名健康/静态入口检查；星宫完整通关走本地隔离测试与世界测试夹具。
