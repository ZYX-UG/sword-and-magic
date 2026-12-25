// 重置玩家密码（忘记密码时由管理员执行）
// 用法: ADMIN_TOKEN=xxx GAME_URL=https://你的域名 npm run admin -- <用户名> <新密码>
const [username, newPassword] = process.argv.slice(2);
const base = (process.env.GAME_URL || "http://127.0.0.1:8787").replace(/\/$/, "");
const token = process.env.ADMIN_TOKEN || "";

if (!username || !newPassword || !token) {
  console.error("用法: ADMIN_TOKEN=... GAME_URL=https://你的域名 npm run admin -- <用户名> <新密码>");
  process.exit(1);
}

const res = await fetch(`${base}/api/admin/reset-password`, {
  method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
  body: JSON.stringify({ username, newPassword }),
});
const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`失败 (${res.status}): ${data.error || "未知错误"}`);
  process.exit(1);
}
console.log(`已重置 ${username} 的密码`);
