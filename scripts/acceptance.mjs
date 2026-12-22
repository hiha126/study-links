// 按任务的 4 条验收标准逐项检查 / Kiểm tra theo 4 tiêu chí nghiệm thu
// node scripts/acceptance.mjs before|after <URL> <thư mục riêng tư>
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Client, signIn } from "./client.mjs";

export async function acceptance(stage, base, dir, log = console.log) {
  const accounts = JSON.parse(readFileSync(join(dir, "accounts.json"), "utf8"));
  const stateFile = join(dir, "acceptance-state.json");
  let n = 0;
  const ok = (text) => log(`  OK ${++n}. ${text}`);
  const guest = new Client(base);
  // 刚部署完可能要等几秒才生效 / Vừa triển khai xong có thể phải chờ vài giây
  const wait = async (ready) => { for (let i = 0; i < 40; i++) { if (await ready().catch(() => false)) return; await new Promise((r) => setTimeout(r, 3000)); } throw new Error("Trang chua cap nhat, hay chay lai sau"); };
  await wait(async () => (await guest.raw("GET", "/me")).status === 401);
  const login = async () => {
    const out = [];
    for (const u of ["admin", "editor.a", "staff.a", "staff.b"]) out.push(await signIn(base, accounts, u));
    return out;
  };
  const [admin, editor, a, b] = await login();
  const ids = (r) => r.items.map((x) => x.id);
  const enc = encodeURIComponent;

  // 用来比较更新前后的完整数据 / Toàn bộ dữ liệu để so sánh trước và sau khi cập nhật
  const snapshot = async (s) => ({
    a: await a.get("/resources"), b: await b.get("/resources"), favorites: await a.get("/resources?favorite=1"),
    history: await Promise.all([s.docA, s.docR, s.docAll].map((id) => admin.get(`/docs/${id}/history`))),
    stats: await admin.get(`/stats?from=${s.day}&to=${s.day}`), users: await admin.get("/admin/users"),
    departments: await admin.get("/admin/departments"), categories: await admin.get("/admin/categories"),
  });
  const permissions = async (s) => {
    assert.ok(!ids(await b.get("/resources")).includes(s.docA));
    for (const id of [s.docA, s.docR]) { await b.get(`/docs/${id}`, 404); await guest.get(`/docs/${id}`, 401); }
    await a.get(`/docs/${s.docR}`, 404);
    for (const c of [a, b, editor]) { await c.get("/stats", 403); assert.equal((await c.raw("GET", "/stats.csv")).status, 403); }
    assert.equal((await guest.raw("GET", "/stats.csv")).status, 401);
  };
  const phase1 = async () => {
    const eight = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const c of [a, b]) assert.deepEqual(ids(await c.get("/resources")).filter((i) => i <= 8), eight);
    assert.deepEqual(ids(await b.get("/resources?q=git&category=tools")).filter((i) => i <= 8), [1, 2]);
    assert.equal((await b.get("/resources?q=zzzz")).count, 0);
  };

  if (stage === "after") {
    log("Tieu chi 4: dang nhap lai sau khi cap nhat");
    const s = JSON.parse(readFileSync(stateFile, "utf8"));
    await wait(async () => (await admin.get("/me")).version !== s.version);
    const { version } = await admin.get("/me");
    assert.notEqual(version, s.version); ok(`Phien ban da doi: ${s.version} -> ${version}`);
    assert.deepEqual(await snapshot(s), s.snapshot); ok("Tai lieu, lich su, yeu thich, thong ke, thanh vien giu nguyen");
    await permissions(s); ok("Phan quyen van dung");
    await phase1(); ok("Chuc nang giai doan 1 van dung");
    return s;
  }

  if (existsSync(stateFile)) throw new Error("Da chay buoc nay roi / already done");
  log("Tieu chi 1: hai phong, 8 tai lieu cu, tai lieu rieng phong A");
  assert.ok((await admin.get("/admin/departments")).items.length >= 2);
  await phase1(); ok("8 tai lieu cu hien cho ca phong A va B");
  await guest.get("/resources", 401); ok("Khach chua dang nhap khong doc duoc");

  const deptA = (await a.get("/me")).user.dept_id;
  const doc = { title: "A 部门入职手册（演示） / Sổ tay nhập môn phòng A (demo)", summary: "虚拟数据：A 部门新人第一周安排。 / Dữ liệu giả: lịch tuần đầu cho người mới phòng A.",
    body: "第一天：领取设备。\nNgày 1: nhận thiết bị.", link: "", category_id: 1, tags: ["onboarding", "demo"], dept_id: deptA };
  const d1 = await editor.post("/docs", doc);
  await editor.post(`/versions/${d1.version_id}/approve`, {}, 403); ok("Bien tap vien khong tu phat hanh duoc");
  await editor.post(`/versions/${d1.version_id}/submit`);
  await admin.post(`/versions/${d1.version_id}/reject`, {}, 400); ok("Tu choi phai co ly do");
  await admin.post(`/versions/${d1.version_id}/reject`, { reason: "请补充第二天的安排 / Hãy bổ sung lịch ngày thứ hai" });
  assert.match((await editor.get("/my/docs")).items.find((x) => x.id === d1.doc_id).reason, /第二天/);
  const fix = await editor.post(`/docs/${d1.doc_id}/revise`);
  await editor.put(`/versions/${fix.version_id}`, { ...doc, body: doc.body + "\n第二天：认识团队。\nNgày 2: gặp gỡ nhóm." });
  await editor.post(`/versions/${fix.version_id}/submit`);
  await a.get(`/docs/${d1.doc_id}`, 404);
  await admin.post(`/versions/${fix.version_id}/approve`); ok("Tu choi, sua, gui lai, phat hanh");
  const combo = `/resources?q=${enc("入职")}&category=tools&tag=onboarding`;
  assert.deepEqual(ids(await a.get(combo)), [d1.doc_id]);
  await a.put(`/docs/${d1.doc_id}/favorite`);
  assert.ok(ids(await a.get("/resources?favorite=1")).includes(d1.doc_id)); ok("Nhan vien A tim bang bo loc ket hop va luu yeu thich");
  assert.equal((await b.get(combo)).count, 0);
  await b.get(`/docs/${d1.doc_id}`, 404); await guest.get(`/docs/${d1.doc_id}`, 401); await guest.get(combo, 401);
  ok("Nhan vien B va khach khong doc duoc qua tim kiem hoac lien ket");

  log("Tieu chi 2: sua ban moi, giu ban cu, go tai lieu");
  const v1 = { ...doc, title: "A 部门报销流程（演示） / Quy trình thanh toán phòng A (demo)", summary: "虚拟数据：报销步骤。 / Dữ liệu giả: các bước thanh toán.", body: "旧版 / BẢN CŨ", tags: ["expense", "demo"] };
  const d2 = await editor.post("/docs", v1);
  await editor.post(`/versions/${d2.version_id}/submit`); await admin.post(`/versions/${d2.version_id}/approve`);
  await a.put(`/docs/${d2.doc_id}/favorite`);
  const r = await editor.post(`/docs/${d2.doc_id}/revise`);
  await editor.put(`/versions/${r.version_id}`, { ...v1, body: "新版 / BẢN MỚI" });
  await editor.post(`/versions/${r.version_id}/submit`);
  assert.equal((await a.get(`/docs/${d2.doc_id}`)).body, "旧版 / BẢN CŨ"); ok("Dang cho duyet: nhan vien van thay ban cu");
  await admin.post(`/versions/${r.version_id}/approve`);
  assert.ok(ids(await a.get("/resources?favorite=1")).includes(d2.doc_id));
  assert.equal((await a.get(`/docs/${d2.doc_id}`)).body, "新版 / BẢN MỚI"); ok("Da duyet: muc yeu thich mo ban moi");
  await admin.post(`/docs/${d2.doc_id}/takedown`, { reason: "演示下架 / Gỡ để minh họa" });
  assert.equal((await a.get("/resources?tag=expense")).count, 0);
  assert.ok(!ids(await a.get("/resources?favorite=1")).includes(d2.doc_id));
  await a.get(`/docs/${d2.doc_id}`, 404); await editor.get(`/docs/${d2.doc_id}`, 404); await editor.get(`/versions/${r.version_id}`, 404);
  ok("Da go: tim kiem, yeu thich, lien ket cu deu khong doc duoc");
  const h = await admin.get(`/docs/${d2.doc_id}/history`);
  assert.equal(h.versions.length, 2);
  assert.ok(["submit", "approve", "takedown"].every((x) => h.events.some((e) => e.action === x && e.actor_name && e.at))); ok("Quan tri vien van xem duoc lich su, nguoi thao tac, thoi gian");

  log("Tieu chi 3: thong ke va CSV");
  const d3 = await editor.post("/docs", { ...doc, title: "全员通知：年终活动（演示） / Thông báo toàn công ty: tiệc cuối năm (demo)", summary: "虚拟数据：活动时间地点。 / Dữ liệu giả: thời gian, địa điểm.", body: "演示内容 / Nội dung minh họa", tags: ["notice", "demo"], dept_id: null });
  await editor.post(`/versions/${d3.version_id}/submit`); await admin.post(`/versions/${d3.version_id}/approve`);
  await a.get("/resources"); await b.get("/resources"); // 列表不计 / Danh sách không tính
  const { today } = await admin.get("/meta");
  await a.get(`/docs/${d3.doc_id}`); await a.get(`/docs/${d3.doc_id}`); await b.get(`/docs/${d3.doc_id}`);
  const row = async (q) => { const x = (await admin.get(`/stats?from=${today}&to=${today}${q}`)).items.find((i) => i.id === d3.doc_id); return [x.views, x.readers]; };
  assert.deepEqual(await row(""), [3, 2]); ok("Trong ngay: 3 luot, 2 nguoi");
  assert.deepEqual(await row(`&dept=${deptA}`), [2, 1]); ok("Loc phong A: 2 luot, 1 nguoi");
  for (const [q, name] of [["", "bao-cao-tat-ca.csv"], [`&dept=${deptA}`, "bao-cao-phong-A.csv"]]) {
    const page = await admin.get(`/stats?from=${today}&to=${today}${q}`);
    const res = await admin.raw("GET", `/stats.csv?from=${today}&to=${today}${q}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    const lines = bytes.toString("utf8").replace("\uFEFF", "").trim().split("\r\n").slice(1).map((l) => l.slice(1, -1).split('","'));
    assert.deepEqual(lines.map((l) => [+l[1], +l[6], +l[7]]), page.items.map((i) => [i.id, i.views, i.readers]));
    writeFileSync(join(dir, name), bytes);
  }
  ok("CSV khop voi trang thong ke");
  const s = { docA: d1.doc_id, docR: d2.doc_id, docAll: d3.doc_id, day: today, version: (await admin.get("/me")).version };
  await permissions(s); ok("Nhan vien thuong va bien tap vien khong xem, khong xuat duoc thong ke");
  // 权限检查里打开失败的不计数 / Lần mở bị từ chối không tính lượt
  assert.deepEqual(await row(""), [3, 2]);
  s.snapshot = await snapshot(s);
  writeFileSync(stateFile, JSON.stringify(s));
  for (const c of [admin, editor, a, b]) { await c.post("/logout"); await c.get("/resources", 401); } ok("Dang xuat xong khong doc duoc nua");
  return s;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [stage, base, dir] = process.argv.slice(2);
  try { await acceptance(stage, base.replace(/\/$/, ""), dir); console.log("DAT TAT CA"); }
  catch (e) { console.error("KHONG DAT:", e.message); process.exitCode = 1; }
}
