// 生成演示账号：密码只写进本机文件，上传到 Cloudflare 的只有加盐哈希
// Tạo tài khoản demo: mật khẩu chỉ nằm trong tệp trên máy, Cloudflare chỉ nhận bản băm
// node scripts/accounts.mjs <thư mục riêng tư>
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hashPassword, randomPassword } from "../src/security.js";

const dir = process.argv[2];
if (!dir) { console.error("Thieu thu muc / Missing folder"); process.exit(1); }
if (existsSync(join(dir, "accounts.json"))) { console.log("Da co tai khoan, giu nguyen."); process.exit(0); }
mkdirSync(dir, { recursive: true });
const list = [
  { username: "admin", name: "演示管理员 / Quản trị demo", role: "admin", dept: null },
  { username: "editor.a", name: "演示编辑 A / Biên tập A", role: "editor", dept: "A" },
  { username: "staff.a", name: "演示员工 A / Nhân viên A", role: "employee", dept: "A" },
  { username: "staff.b", name: "演示员工 B / Nhân viên B", role: "employee", dept: "B" },
].map((u) => ({ ...u, password: randomPassword() }));
const seed = [];
for (const { password, ...u } of list) seed.push({ ...u, ...(await hashPassword(password)) });
writeFileSync(join(dir, "secrets.json"), JSON.stringify({ SEED_ACCOUNTS: JSON.stringify(seed) }));
writeFileSync(join(dir, "TAI-KHOAN.txt"), "\uFEFF" + ["勿公开，仅私下发给验收人 / KHÔNG công khai, chỉ gửi riêng cho người nghiệm thu", "",
  ...list.map((u) => `${u.username}\t${u.password}\t${u.name}`)].join("\r\n") + "\r\n");
writeFileSync(join(dir, "accounts.json"), JSON.stringify(Object.fromEntries(list.map((u) => [u.username, u.password]))));
console.log("Da tao tai khoan demo.");
