// 启动本地服务，跑验收标准和边界情况 / Chạy máy chủ cục bộ, kiểm tra tiêu chí nghiệm thu và trường hợp biên
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { acceptance } from "../scripts/acceptance.mjs";
import { Client, signIn } from "../scripts/client.mjs";

const PORT = 8799, BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), "study-links-"));
let server;
async function start(version) {
  server = spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "dev", "--port", PORT, "--persist-to", join(dir, "db"), "--env-file", join(dir, ".env"), "--var", `APP_VERSION:${version}`], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await fetch(BASE + "/api/me").then((r) => r.status === 401, () => false)) return;
  }
  throw new Error("Server did not start");
}
async function stop() { const done = new Promise((r) => server.once("exit", r)); server.kill("SIGINT"); await done; }

let accounts, admin, editor, a, b;
before(async () => {
  execFileSync(process.execPath, ["scripts/accounts.mjs", dir]);
  writeFileSync(join(dir, ".env"), `SEED_ACCOUNTS='${JSON.parse(readFileSync(join(dir, "secrets.json"))).SEED_ACCOUNTS}'\n`);
  accounts = JSON.parse(readFileSync(join(dir, "accounts.json")));
  await start("2.0.0");
});
after(async () => { await stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

test("验收标准 1-3 / Tiêu chí 1-3", () => acceptance("before", BASE, dir, () => {}));
test("验收标准 4：重启并升级版本 / Tiêu chí 4", async () => { await stop(); await start("2.1.0"); await acceptance("after", BASE, dir, () => {}); });

const doc = { title: "T", summary: "S", body: "B", link: "", category_id: 1, tags: [], dept_id: null };
test("编辑权限 / Quyền biên tập viên", async () => {
  [admin, editor, a, b] = await Promise.all(["admin", "editor.a", "staff.a", "staff.b"].map((u) => signIn(BASE, accounts, u)));
  await a.post("/docs", doc, 403);
  await editor.post("/docs", { ...doc, dept_id: 2 }, 403);
  await editor.post("/docs", { ...doc, link: "javascript:alert(1)" }, 400);
  await editor.post("/docs", { ...doc, body: "" }, 400);
  await editor.post("/docs/1/revise", {}, 404);
  await editor.get("/docs/1/history", 404);
  const mine = await admin.post("/docs", doc);
  await editor.get(`/versions/${mine.version_id}`, 404);
  await editor.put(`/versions/${mine.version_id}`, doc, 404);
  await editor.del(`/versions/${mine.version_id}`, 404);
  await admin.del(`/versions/${mine.version_id}`);
  const d = await editor.post("/docs", doc);
  await admin.put(`/versions/${d.version_id}`, doc, 403);
  await editor.post(`/versions/${d.version_id}/submit`);
  await editor.put(`/versions/${d.version_id}`, doc, 409);
  await editor.del(`/versions/${d.version_id}`, 409);
  await editor.post(`/docs/${d.doc_id}/revise`, {}, 409);
  await admin.post(`/versions/${d.version_id}/approve`);
  await admin.post(`/versions/${d.version_id}/approve`, {}, 409);
  const r = await editor.post(`/docs/${d.doc_id}/revise`);
  await editor.del(`/versions/${r.version_id}`);
  assert.equal((await a.get(`/docs/${d.doc_id}`)).version, 1);
  await editor.post(`/docs/${d.doc_id}/takedown`, {}, 403);
});
test("下架冻结待审版本，可恢复 / Gỡ sẽ đóng băng bản chờ duyệt", async () => {
  const d = await editor.post("/docs", doc);
  await editor.post(`/versions/${d.version_id}/submit`); await admin.post(`/versions/${d.version_id}/approve`);
  const r = await editor.post(`/docs/${d.doc_id}/revise`);
  await editor.post(`/versions/${r.version_id}/submit`);
  await admin.post(`/docs/${d.doc_id}/takedown`);
  await admin.post(`/versions/${r.version_id}/approve`, {}, 409);
  await b.get(`/docs/${d.doc_id}`, 404); await b.put(`/docs/${d.doc_id}/favorite`, {}, 404);
  await admin.post(`/docs/${d.doc_id}/restore`);
  await b.get(`/docs/${d.doc_id}`); await admin.post(`/versions/${r.version_id}/approve`);
});
test("成员管理 / Quản lý thành viên", async () => {
  await editor.get("/admin/users", 403); await a.post("/admin/users", {}, 403);
  const u = await admin.post("/admin/users", { username: "new.one", name: "=New", role: "employee", dept_id: 2 });
  await admin.post("/admin/users", { username: "NEW.one", name: "x", role: "employee", dept_id: 2 }, 409);
  await admin.post("/admin/users", { username: "nodept", name: "x", role: "employee" }, 400);
  const c = await signIn(BASE, { x: u.password, "new.one": u.password }, "new.one");
  assert.equal((await c.get("/resources", 403)).error.code, "must_change");
  await c.post("/me/password", { current: "wrong", next: "long-enough-1" }, 400);
  await c.post("/me/password", { current: u.password, next: "short" }, 400);
  await c.post("/me/password", { current: u.password, next: "long-enough-1" });
  await c.get("/resources");
  // 调部门后权限立即变化，历史统计保留原部门 / Đổi phòng có hiệu lực ngay
  const { docA } = JSON.parse(readFileSync(join(dir, "acceptance-state.json")));
  await c.get(`/docs/${docA}`, 404);
  await admin.put(`/admin/users/${u.id}`, { name: "New", role: "employee", dept_id: 1 });
  await c.get(`/docs/${docA}`);
  await admin.put(`/admin/users/${u.id}`, { name: "New", role: "employee", dept_id: 1, active: false });
  await c.get("/resources", 401);
  const me = (await admin.get("/me")).user;
  await admin.put(`/admin/users/${me.id}`, { name: "x", role: "employee", dept_id: 1 }, 409);
  await admin.del("/admin/departments/1", 409); await admin.del("/admin/categories/1", 409);
  const d = await admin.post("/admin/departments", { name: "C" });
  await admin.post("/admin/departments", { name: "C" }, 409);
  await admin.put(`/admin/departments/${d.id}`, { name: "C2" }); await admin.del(`/admin/departments/${d.id}`);
  const k = await admin.post("/admin/categories", { name: "HR" }); await admin.del(`/admin/categories/${k.id}`);
});
test("登录保护和跨站请求 / Bảo vệ đăng nhập", async () => {
  const bad = new Client(BASE);
  for (let i = 0; i < 5; i++) await bad.post("/login", { username: "staff.b", password: "x" }, 401);
  await bad.post("/login", { username: "staff.b", password: accounts["staff.b"] }, 429);
  const res = await fetch(BASE + "/api/logout", { method: "POST", headers: { Cookie: a.cookie, Origin: "https://evil.example", "Content-Type": "application/json" }, body: "{}" });
  assert.equal(res.status, 403);
  await a.get("/me");
});
test("统计参数和 CSV 公式防护 / Tham số thống kê và CSV", async () => {
  await admin.get("/stats?from=2026-02-31", 400); await admin.get("/stats?from=2026-12-31&to=2026-01-01", 400); await admin.get("/stats?dept=99", 400);
  assert.equal((await admin.get("/stats?from=2020-01-01&to=2020-01-02")).items.length, 0);
  const d = await editor.post("/docs", { ...doc, title: '=1+1,"x"' });
  await editor.post(`/versions/${d.version_id}/submit`); await admin.post(`/versions/${d.version_id}/approve`); await a.get(`/docs/${d.doc_id}`);
  assert.match(await (await admin.raw("GET", "/stats.csv")).text(), /"'=1\+1,""x"""/);
});
