# 登录入口与弱网验收

适用于浏览器**已经取得本站 HTML** 的情况。若域名无法解析、TLS 无法建立或整站不可达，前端连提示和重试按钮也无法送达；本改动不解决这类网络问题，也不更换域名。

## 入口行为

- 原登录卡的关键样式随 HTML 返回；在入口脚本尚未就绪时表单不可提交，有原生刷新链接。禁用 JavaScript 时显示启用提示。
- 原账号表单先绑定，再并行检查已有的 HttpOnly 会话。访客不下载游戏 JS/CSS，不建画布或 WebSocket；版本随构建显示，不额外请求 `/api/health`。
- 确认登录后，再加载 Phaser、游戏界面和样式。下载、世界连接、场景启动有独立可见提示；初始快照和场景均就绪后才切换游戏画面。资源过慢（20 秒）可以继续等待，也可以手动「重新加载游戏」。资源错误会立即给出重试。
- 注册和登录只接受一次在途提交。认证网络超时（12 秒）或结果不明确时，先用原 `/api/me` 核对，**绝不自动重复 POST**。重新加载游戏走页面 GET 并复用会话，避免重复注册；账号协议、密码、Cookie、WebSocket 与服务端不变。

## 可复跑的观测

一次 Chromium 触屏视口 390×844、本机 HTTP + gzip、全新浏览器上下文的样本；**不是目标手机或运营商的实测**。旧包取自此前网站静态副本；候选基于 c3dc5a2。数字会受机器与浏览器波动影响。

| 条件 | 旧入口：首个内容绘制 / 表单绑定 | 新入口：首个内容绘制 / 表单绑定 |
|---|---:|---:|
| 正常回环 | 172 / 351 ms | 48 / 52 ms |
| 游戏 CSS 延迟 5 秒 | 5,260 / 5,231 ms | 28 / 33 ms |
| JS 输出限速 48 KiB/s | 96 / 7,644 ms | 36 / 72 ms |

限速场景中登录前下载的 JS：**367,767 → 2,897 字节**（测试服务器 gzip 级别 6）。构建统计的小入口为 6,015 字节原始 / 约 2.93 kB gzip。引擎没有变小：第一次真正进入世界时，仍要下载约 1.31 MB 原始 / 370 kB gzip 的游戏包。登录阶段没有新增动态 Worker 或 DO 调用。

```sh
npm ci && npm run typecheck && npm run build
# Python 3.10+，可选：python3 -m pip install playwright && playwright install chromium
python3 scripts/bench-entry.py                    # 当前 dist/client；自动起仅 GET 的本地静态服务器
python3 scripts/bench-entry.py ../old/dist/client  # 同环境对照另一已构建版本
# 以下需要另一个终端先 npm run dev；会在一次性本地世界建号
python3 scripts/test-entry.py                     # JS 禁用、入口/游戏包错误、重试、已有会话、超时、横竖屏
python3 scripts/test-touch.py                     # 实际 WS 双指移动+四种动作
npm run test:smoke                                # 原账号/经济/联机回归
```

`CHROMIUM` 可指定已有浏览器路径。优先在独立本地 Wrangler 数据目录上跑；不要拿真实世界作写入型测试。
