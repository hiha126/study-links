const $ = (id) => document.getElementById(id);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* 无痕模式等 */ } } };
let lang = store.get("lang") ?? (navigator.language.startsWith("vi") ? "vi" : "zh");
const T = (zh, vi) => (lang === "zh" ? zh : vi);
let me = null, version = "", meta = null, seq = 0;
const blank = () => ({ q: "", category: "", tag: "", favorite: false });
let filter = blank(), statsFilter = null;

// ———————— 工具 / Tiện ích ————————
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  if (tag === "select" && props?.value !== undefined) el.value = props.value ?? "";
  return el;
}
async function api(method, path, data) {
  let res;
  try {
    res = await fetch("/api" + path, { method, headers: method === "POST" || method === "PUT" ? { "Content-Type": "application/json" } : {}, body: method === "POST" || method === "PUT" ? JSON.stringify(data ?? {}) : undefined });
  } catch { throw new Error(T("网络连接失败，请重试", "Mất kết nối mạng, vui lòng thử lại")); }
  const out = await res.json().catch(() => null);
  if (res.ok && out) return out;
  const e = new Error(out?.error ? T(out.error.zh, out.error.vi) : T("加载失败，请稍后重试", "Tải thất bại, vui lòng thử lại") + ` (HTTP ${res.status})`);
  e.code = out?.error?.code;
  if (e.code === "login" && me) { me = null; render(); }
  if (e.code === "must_change" && me && !me.must_change) { me.must_change = true; render(); }
  throw e;
}
let toastTimer;
function toast(text, bad = false) {
  clearTimeout(toastTimer);
  $("toast").textContent = text; $("toast").className = bad ? "on bad" : "on";
  toastTimer = setTimeout(() => { $("toast").className = ""; }, bad ? 6000 : 3000);
}
// 执行期间禁用按钮，避免重复提交 / Khóa nút khi đang gửi để tránh gửi hai lần
const act = (fn) => async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter ?? ev.currentTarget;
  btn.disabled = true;
  try { await fn(ev); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
};
const btn = (label, fn, cls = "") => h("button", { type: "button", class: cls, onclick: act(fn) }, label);
const field = (label, input, cls) => h("label", { class: cls }, label, input);
const opts = (list, first) => [first !== undefined && h("option", { value: "" }, first), list.map((x) => h("option", { value: x.id }, x.name))];
const time = (ms) => new Date(ms).toLocaleString(lang === "zh" ? "zh-CN" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const table = (heads, rows) => h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, heads.map((x) => (Array.isArray(x) ? h("th", { class: "num" }, x[0]) : h("th", {}, x))))), h("tbody", {}, rows)));
const empty = (text) => h("p", { class: "empty" }, text);
const everyone = () => T("全员", "Toàn công ty");
const scopeTag = (dept) => h("span", { class: "tag " + (dept ? "dept" : "plain") }, dept ? T("仅 ", "Chỉ ") + dept : everyone());
const STATE = () => ({ draft: T("草稿", "Bản nháp"), pending: T("待审", "Chờ duyệt"), rejected: T("已驳回", "Bị từ chối"), published: T("已发布", "Đã phát hành"), superseded: T("旧版", "Bản cũ"), discarded: T("已删除", "Đã xóa"), removed: T("已下架", "Đã gỡ"), deleted: T("已删除", "Đã xóa") });
const ACTION = () => ({ import: T("导入第一阶段资源", "Nhập từ giai đoạn 1"), draft: T("新建草稿", "Tạo bản nháp"), edit: T("修改草稿", "Sửa bản nháp"), submit: T("送审", "Gửi duyệt"), approve: T("批准发布", "Duyệt và phát hành"), reject: T("驳回", "Từ chối"), discard: T("删除草稿", "Xóa bản nháp"), takedown: T("下架", "Gỡ tài liệu"), restore: T("重新上架", "Khôi phục") });
const ROLE = () => ({ admin: T("管理员", "Quản trị viên"), editor: T("编辑", "Biên tập viên"), employee: T("员工", "Nhân viên") });
const stateTag = (s) => h("span", { class: "tag " + s }, STATE()[s]);

function ask({ title, text, label, required, ok, danger }) {
  return new Promise((resolve) => {
    const input = label && h("textarea", { required, maxlength: 1000 });
    const d = h("dialog", {}, h("form", { class: "form", onsubmit: (e) => { e.preventDefault(); d.close("ok"); } },
      h("h2", {}, title), text && h("p", { class: "hint" }, text), input && field(label, input),
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => d.close() }, T("取消", "Hủy")), h("button", { class: danger ? "danger" : "primary" }, ok))));
    d.addEventListener("close", () => { d.remove(); resolve(d.returnValue === "ok" ? (input ? input.value.trim() : true) : null); });
    document.body.append(d); d.showModal();
  });
}
function showPassword(r) {
  const d = h("dialog", {}, h("h2", {}, T("初始密码", "Mật khẩu ban đầu")),
    h("p", {}, T("请私下发给 ", "Hãy gửi riêng cho "), h("b", {}, r.username), T("。只显示这一次，首次登录需修改。", ". Chỉ hiện một lần, phải đổi khi đăng nhập lần đầu.")),
    h("p", {}, h("code", {}, r.password)), h("div", { class: "row" }, h("button", { class: "primary", onclick: () => d.close() }, T("已记下", "Đã lưu"))));
  d.addEventListener("close", () => d.remove());
  document.body.append(d); d.showModal();
}

// ———————— 登录 / Đăng nhập ————————
function loginPage() {
  const user = h("input", { autocomplete: "username", required: true, autocapitalize: "none", name: "username" });
  const pass = h("input", { type: "password", autocomplete: "current-password", required: true, name: "password" });
  const err = h("div");
  return h("div", { class: "login panel" }, h("h1", {}, T("登录知识库", "Đăng nhập kho kiến thức")),
    h("form", { class: "form", onsubmit: act(async () => {
      try { const r = await api("POST", "/login", { username: user.value, password: pass.value }); me = r.user; version = r.version; meta = null; filter = blank(); statsFilter = null; render(); }
      catch (e) { err.replaceChildren(h("p", { class: "error", role: "alert" }, e.message)); pass.value = ""; pass.focus(); }
    }) }, field(T("用户名", "Tên đăng nhập"), user), field(T("密码", "Mật khẩu"), pass), err, h("button", { class: "primary" }, T("登录", "Đăng nhập")),
    h("p", { class: "hint" }, T("账号由管理员开通。忘记密码请联系管理员重置。", "Tài khoản do quản trị viên cấp. Quên mật khẩu hãy nhờ quản trị viên đặt lại."))));
}
function passwordPage() {
  const cur = h("input", { type: "password", autocomplete: "current-password", required: true });
  const next = h("input", { type: "password", autocomplete: "new-password", required: true, minlength: 10 });
  return h("div", { class: "login panel" }, h("h1", {}, T("修改密码", "Đổi mật khẩu")),
    h("form", { class: "form", onsubmit: act(async () => { await api("POST", "/me/password", { current: cur.value, next: next.value }); me.must_change = false; toast(T("密码已修改", "Đã đổi mật khẩu")); location.hash = "#/"; render(); }) },
      me.must_change && h("p", { class: "note" }, T("首次登录请先修改初始密码。", "Lần đầu đăng nhập, hãy đổi mật khẩu ban đầu.")),
      field(T("当前密码", "Mật khẩu hiện tại"), cur), field(T("新密码（至少 10 位）", "Mật khẩu mới (ít nhất 10 ký tự)"), next), h("button", { class: "primary" }, T("保存", "Lưu"))));
}

// ———————— 资料列表 / Danh sách ————————
function star(r, done) {
  const el = h("button", { type: "button", class: "star" });
  const draw = () => { el.textContent = r.favorite ? "★" : "☆"; el.setAttribute("aria-pressed", String(r.favorite)); el.setAttribute("aria-label", T("收藏", "Yêu thích")); el.title = r.favorite ? T("取消收藏", "Bỏ yêu thích") : T("收藏", "Yêu thích"); };
  el.addEventListener("click", act(async () => { r.favorite = (await api(r.favorite ? "DELETE" : "PUT", `/docs/${r.id}/favorite`)).favorite; draw(); toast(r.favorite ? T("已收藏", "Đã lưu yêu thích") : T("已取消收藏", "Đã bỏ yêu thích")); done?.(); }));
  draw();
  return el;
}
async function libraryPage() {
  meta = await api("GET", "/meta");
  if (!meta.tags.includes(filter.tag)) filter.tag = "";
  const status = h("p", { class: "status", role: "status" }), list = h("ul", { class: "cards" }), none = h("div");
  let latest = 0, timer;
  const load = async () => {
    clearTimeout(timer);
    const id = ++latest;
    const p = new URLSearchParams();
    for (const k of ["q", "category", "tag"]) if (filter[k].trim()) p.set(k, filter[k].trim());
    if (filter.favorite) p.set("favorite", "1");
    try {
      const r = await api("GET", "/resources?" + p);
      if (id !== latest) return;
      status.className = "status"; status.textContent = T(`共 ${r.count} 条`, `${r.count} tài liệu`) + (r.unavailable ? T(`，另有 ${r.unavailable} 条收藏已不可用`, `, ${r.unavailable} mục yêu thích không còn xem được`) : "");
      list.replaceChildren(...r.items.map((x) => h("li", {},
        h("div", { class: "head" }, h("a", { href: `#/doc/${x.id}` }, x.name), star(x, () => { if (filter.favorite) load(); })),
        h("p", {}, x.description),
        h("div", { class: "tags" }, h("span", { class: "tag" }, x.category_name), scopeTag(x.dept), x.tags.map((t) => h("span", { class: "tag plain" }, "#" + t))))));
      none.replaceChildren(...(r.count ? [] : [empty(p.size ? T("没有找到结果，换个条件或清空筛选。", "Không có kết quả, hãy đổi điều kiện hoặc xóa bộ lọc.") : T("还没有资料。", "Chưa có tài liệu."))]));
    } catch (e) { if (id === latest) { list.replaceChildren(); none.replaceChildren(); status.className = "error"; status.textContent = e.message; } }
  };
  const q = h("input", { type: "search", placeholder: "git", value: filter.q, autocomplete: "off", oninput: () => { filter.q = q.value; clearTimeout(timer); timer = setTimeout(load, 250); } });
  const cat = h("select", { onchange: () => { filter.category = cat.value; load(); } }, h("option", { value: "" }, T("全部", "Tất cả")), meta.categories.map((c) => h("option", { value: c.slug }, c.name)));
  const tag = h("select", { onchange: () => { filter.tag = tag.value; load(); } }, h("option", { value: "" }, T("全部", "Tất cả")), meta.tags.map((t) => h("option", { value: t }, t)));
  const fav = h("button", { type: "button", onclick: () => { filter.favorite = !filter.favorite; sync(); load(); } });
  const sync = () => { q.value = filter.q; cat.value = filter.category; tag.value = filter.tag; fav.className = filter.favorite ? "primary" : ""; fav.setAttribute("aria-pressed", String(filter.favorite)); fav.textContent = T("★ 我的收藏", "★ Yêu thích"); };
  sync(); load();
  return h("div", {}, h("h1", {}, T("资料库", "Kho tài liệu")),
    h("form", { class: "filters", onsubmit: (e) => { e.preventDefault(); load(); } }, field(T("关键词", "Từ khóa"), q, "wide"), field(T("分类", "Danh mục"), cat), field(T("标签", "Thẻ"), tag), fav,
      h("button", { type: "button", onclick: () => { filter = blank(); sync(); load(); q.focus(); } }, T("清空筛选", "Xóa bộ lọc"))),
    status, list, none);
}
const linkOut = (url) => url && h("p", {}, h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url));
async function docPage(id) {
  const d = await api("GET", "/docs/" + id); // 打开一次计一次 / mở một lần tính một lượt
  return h("div", {}, h("p", {}, h("a", { href: "#/" }, T("← 返回资料库", "← Về kho tài liệu"))),
    h("article", { class: "panel" }, h("div", { class: "row between" }, h("h1", {}, d.name), star(d)),
      h("div", { class: "tags" }, h("span", { class: "tag" }, d.category_name), scopeTag(d.dept), d.tags.map((t) => h("span", { class: "tag plain" }, "#" + t))),
      h("p", { class: "body" }, d.description), d.body && h("div", { class: "body" }, d.body), linkOut(d.url),
      h("p", { class: "hint" }, T(`第 ${d.version} 版 · ${time(d.updated_at)} 发布`, `Phiên bản ${d.version} · phát hành ${time(d.updated_at)}`))));
}

// ———————— 编辑 / Biên tập ————————
const revise = async (id) => { location.hash = `#/edit/${(await api("POST", `/docs/${id}/revise`)).version_id}`; };
async function minePage() {
  const r = await api("GET", "/my/docs");
  const rows = r.items.map((d) => {
    const own = d.author_id === me.id, active = d.status === "active";
    return h("tr", {}, h("td", { class: "title" }, d.title, d.state === "rejected" && h("p", { class: "note" }, T("驳回原因：", "Lý do từ chối: ") + d.reason),
      d.live_no && d.live_no !== d.no && active && h("p", { class: "hint" }, T(`员工目前看到第 ${d.live_no} 版`, `Nhân viên đang thấy phiên bản ${d.live_no}`))),
      h("td", {}, scopeTag(d.dept)), h("td", {}, stateTag(active ? d.state : d.status)), h("td", { class: "num" }, d.no), h("td", { class: "time" }, time(d.updated_at)),
      h("td", {}, h("div", { class: "row" },
        active && own && d.state === "draft" && [h("a", { class: "btn small", href: `#/edit/${d.version_id}` }, T("修改", "Sửa")), btn(T("送审", "Gửi duyệt"), async () => { await api("POST", `/versions/${d.version_id}/submit`); toast(T("已送审", "Đã gửi duyệt")); render(); }, "small primary")],
        active && ["published", "rejected"].includes(d.state) && btn(d.state === "rejected" ? T("修改重提", "Sửa và gửi lại") : T("修订", "Sửa bản mới"), () => revise(d.id), "small"),
        active && own && ["draft", "rejected"].includes(d.state) && btn(T("删除", "Xóa"), async () => { if (await ask({ title: T("删除这个草稿？", "Xóa bản nháp này?"), text: d.live_no ? T("已发布的版本不受影响。", "Phiên bản đã phát hành không bị ảnh hưởng.") : d.title, ok: T("删除", "Xóa"), danger: true })) { await api("DELETE", `/versions/${d.version_id}`); toast(T("已删除", "Đã xóa")); render(); } }, "small danger"),
        (active || me.role === "admin") && h("a", { class: "btn small", href: `#/history/${d.id}` }, T("历史", "Lịch sử")))));
  });
  return h("div", {}, h("div", { class: "row between" }, h("h1", {}, T("我的资料", "Tài liệu của tôi")), h("a", { class: "btn primary", href: "#/new" }, T("新建资料", "Tạo tài liệu"))),
    rows.length ? table([T("标题", "Tiêu đề"), T("可见范围", "Phạm vi"), T("状态", "Trạng thái"), [T("版本", "Phiên bản")], T("更新时间", "Cập nhật"), T("操作", "Thao tác")], rows) : empty(T("还没有资料，点“新建资料”开始。", "Chưa có tài liệu, bấm “Tạo tài liệu” để bắt đầu.")));
}
async function editPage(id) {
  const [m, v] = await Promise.all([api("GET", "/meta"), id ? api("GET", "/versions/" + id) : { title: "", summary: "", body: "", link: "", category_id: "", tags: [], dept_id: null }]);
  if (id && (v.state !== "draft" || v.author_id !== me.id)) throw new Error(T("这个版本不能修改。", "Không thể sửa phiên bản này."));
  const prior = id && v.no > 1 ? (await api("GET", `/docs/${v.doc_id}/history`)).versions.find((x) => x.no < v.no && x.state !== "discarded") : null;
  const f = {
    title: h("input", { required: true, maxlength: 200, value: v.title }), summary: h("textarea", { required: true, maxlength: 1000, value: v.summary }),
    body: h("textarea", { class: "big", maxlength: 50000, value: v.body }), link: h("input", { type: "url", maxlength: 2000, placeholder: "https://", value: v.link }),
    category: h("select", { required: true, value: v.category_id }, opts(m.categories, T("请选择", "Hãy chọn"))), tags: h("input", { value: v.tags.join(", "), placeholder: "git, onboarding" }),
    scope: h("select", { value: v.dept_id ?? "" }, opts(me.role === "admin" ? m.departments : m.departments.filter((d) => d.id === me.dept_id), everyone())),
  };
  const save = async () => {
    const data = { title: f.title.value, summary: f.summary.value, body: f.body.value, link: f.link.value, category_id: Number(f.category.value), tags: f.tags.value.split(/[,，、]/).map((s) => s.trim()).filter(Boolean), dept_id: f.scope.value ? Number(f.scope.value) : null };
    if (id) await api("PUT", "/versions/" + id, data); else id = (await api("POST", "/docs", data)).version_id;
  };
  return h("div", {}, h("h1", {}, v.no ? T(`修改草稿（第 ${v.no} 版）`, `Sửa bản nháp (phiên bản ${v.no})`) : T("新建资料", "Tạo tài liệu")),
    h("form", { class: "panel form", onsubmit: act(async (e) => {
      const send = e.submitter?.value === "submit";
      await save(); if (send) await api("POST", `/versions/${id}/submit`);
      toast(send ? T("已送审，等管理员批准", "Đã gửi, chờ quản trị viên duyệt") : T("草稿已保存", "Đã lưu bản nháp")); location.hash = "#/mine";
    }) },
      prior?.state === "rejected" && h("p", { class: "note" }, T("上一版驳回原因：", "Lý do từ chối bản trước: ") + prior.reason),
      field(T("标题", "Tiêu đề"), f.title), field(T("摘要", "Tóm tắt"), f.summary), field(T("正文（正文和链接至少填一项）", "Nội dung (cần nội dung hoặc liên kết)"), f.body), field(T("链接", "Liên kết"), f.link),
      h("div", { class: "two" }, field(T("分类", "Danh mục"), f.category), field(T("标签（用逗号分开）", "Thẻ (cách nhau bằng dấu phẩy)"), f.tags), field(T("可见范围", "Phạm vi đọc"), f.scope)),
      h("div", { class: "row" }, h("button", { value: "save" }, T("保存草稿", "Lưu nháp")), h("button", { class: "primary", value: "submit" }, T("保存并送审", "Lưu và gửi duyệt")), h("a", { class: "btn", href: "#/mine" }, T("返回", "Quay lại")))));
}
const versionView = (v, label) => h("section", { class: "panel" }, h("div", { class: "row between" }, h("strong", {}, label ?? T(`第 ${v.no} 版`, `Phiên bản ${v.no}`)), stateTag(v.state)),
  h("h2", {}, v.title), h("div", { class: "tags" }, h("span", { class: "tag" }, v.category_name), scopeTag(v.dept), v.tags.map((t) => h("span", { class: "tag plain" }, "#" + t))),
  h("p", { class: "body" }, v.summary), v.body && h("div", { class: "body" }, v.body), linkOut(v.link), v.reason && h("p", { class: "note" }, T("驳回原因：", "Lý do từ chối: ") + v.reason),
  h("p", { class: "hint" }, `${v.author} · ${time(v.updated_at)}`));
async function historyPage(id) {
  const r = await api("GET", `/docs/${id}/history`);
  return h("div", {}, h("div", { class: "row between" }, h("h1", {}, T("历史记录", "Lịch sử") + `: ${r.versions[0].title}`), r.status !== "active" && stateTag(r.status)),
    h("h2", {}, T("操作记录", "Nhật ký thao tác")),
    table([T("时间", "Thời gian"), T("操作人", "Người thao tác"), T("操作", "Thao tác"), [T("版本", "Phiên bản")], T("说明", "Ghi chú")], r.events.map((e) => h("tr", {}, h("td", { class: "time" }, time(e.at)), h("td", {}, e.actor_name), h("td", {}, ACTION()[e.action]), h("td", { class: "num" }, e.version_no), h("td", {}, e.note)))),
    h("h2", {}, T("各版本内容", "Nội dung từng phiên bản")), r.versions.map((v) => versionView(v)));
}

// ———————— 管理 / Quản trị ————————
async function reviewPage() {
  const r = await api("GET", "/reviews");
  return h("div", {}, h("h1", {}, T(`待审批（${r.count}）`, `Chờ duyệt (${r.count})`)), !r.count && empty(T("没有待审资料。", "Không có tài liệu chờ duyệt.")),
    r.items.map((v) => h("div", { class: "panel" },
      h("div", { class: "two" }, v.live && versionView(v.live, T(`当前发布版（第 ${v.live.no} 版）`, `Bản đang phát hành (${v.live.no})`)), versionView(v, T(`送审版（第 ${v.no} 版）`, `Bản chờ duyệt (${v.no})`))),
      h("div", { class: "row" }, btn(T("批准发布", "Duyệt và phát hành"), async () => { await api("POST", `/versions/${v.id}/approve`); toast(T("已发布", "Đã phát hành")); render(); }, "primary"),
        btn(T("驳回", "Từ chối"), async () => { const reason = await ask({ title: T("驳回资料", "Từ chối tài liệu"), label: T("驳回原因（必填）", "Lý do từ chối (bắt buộc)"), required: true, ok: T("驳回", "Từ chối"), danger: true }); if (reason === null) return; await api("POST", `/versions/${v.id}/reject`, { reason }); toast(T("已驳回", "Đã từ chối")); render(); }, "danger"),
        h("a", { class: "btn", href: `#/history/${v.doc_id}` }, T("历史", "Lịch sử"))))));
}
async function docsPage() {
  const r = await api("GET", "/admin/docs");
  return h("div", {}, h("h1", {}, T("全部资料", "Tất cả tài liệu")), table([[T("编号", "Mã")], T("标题", "Tiêu đề"), T("可见范围", "Phạm vi"), T("状态", "Trạng thái"), T("负责人", "Phụ trách"), T("操作", "Thao tác")],
    r.items.map((d) => h("tr", {}, h("td", { class: "num" }, d.id), h("td", { class: "title" }, d.title), h("td", {}, scopeTag(d.dept)), h("td", {}, stateTag(d.status === "active" ? d.state : d.status)), h("td", {}, d.owner),
      h("td", {}, h("div", { class: "row" }, h("a", { class: "btn small", href: `#/history/${d.id}` }, T("历史", "Lịch sử")),
        d.status === "active" && d.live_no && !["draft", "pending"].includes(d.state) && btn(T("修订", "Sửa bản mới"), () => revise(d.id), "small"),
        d.status === "active" && d.live_no && btn(T("下架", "Gỡ"), async () => { const reason = await ask({ title: T("下架这篇资料？", "Gỡ tài liệu này?"), text: T("员工将无法再搜索、打开或从收藏读取。历史会保留。", "Nhân viên sẽ không tìm, mở hoặc đọc từ yêu thích được nữa. Lịch sử vẫn được giữ."), label: T("原因（可选）", "Lý do (không bắt buộc)"), ok: T("下架", "Gỡ"), danger: true }); if (reason === null) return; await api("POST", `/docs/${d.id}/takedown`, { reason }); toast(T("已下架", "Đã gỡ")); render(); }, "small danger"),
        d.status === "removed" && btn(T("重新上架", "Khôi phục"), async () => { await api("POST", `/docs/${d.id}/restore`); toast(T("已重新上架", "Đã khôi phục")); render(); }, "small")))))));
}
async function peoplePage() {
  const [users, depts, cats] = await Promise.all([api("GET", "/admin/users"), api("GET", "/admin/departments"), api("GET", "/admin/categories")]);
  const roles = () => Object.entries(ROLE()).map(([id, name]) => ({ id, name }));
  const userDialog = (u) => {
    const f = { username: h("input", { required: true, value: u?.username ?? "", disabled: !!u, autocapitalize: "none" }), name: h("input", { required: true, maxlength: 60, value: u?.name ?? "" }), role: h("select", { value: u?.role ?? "employee" }, opts(roles())), dept: h("select", { value: u?.dept_id ?? "" }, opts(depts.items, T("无", "Không có"))), active: h("select", { value: u && !u.active ? "0" : "1" }, h("option", { value: "1" }, T("启用", "Hoạt động")), h("option", { value: "0" }, T("停用", "Khóa"))) };
    const d = h("dialog", {}, h("form", { class: "form", onsubmit: act(async () => {
      const data = { username: f.username.value, name: f.name.value, role: f.role.value, dept_id: f.dept.value ? Number(f.dept.value) : null, active: f.active.value === "1" };
      const r = await (u ? api("PUT", `/admin/users/${u.id}`, data) : api("POST", "/admin/users", data));
      d.close(); render(); if (r.password) showPassword(r); else toast(T("已保存", "Đã lưu"));
    }) }, h("h2", {}, u ? T("修改成员", "Sửa thành viên") : T("添加成员", "Thêm thành viên")), field(T("用户名", "Tên đăng nhập"), f.username), field(T("姓名", "Họ tên"), f.name), field(T("角色", "Vai trò"), f.role), field(T("部门", "Phòng ban"), f.dept), u && field(T("状态", "Trạng thái"), f.active),
      h("div", { class: "row" }, h("button", { type: "button", onclick: () => d.close() }, T("取消", "Hủy")), h("button", { class: "primary" }, T("保存", "Lưu")))));
    d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal();
  };
  const names = (title, path, items) => {
    const add = h("input", { required: true, maxlength: 60, placeholder: T("新名称", "Tên mới"), "aria-label": title });
    return h("section", {}, h("h2", {}, title), h("div", { class: "panel form" }, items.map((x) => {
      const i = h("input", { required: true, maxlength: 60, value: x.name, "aria-label": title });
      return h("form", { class: "row", onsubmit: act(async () => { await api("PUT", `/admin/${path}/${x.id}`, { name: i.value }); toast(T("已保存", "Đã lưu")); render(); }) }, h("div", { class: "grow" }, i), h("button", { class: "small" }, T("改名", "Đổi tên")),
        btn(T("删除", "Xóa"), async () => { if (await ask({ title: T("删除？", "Xóa?"), text: x.name, ok: T("删除", "Xóa"), danger: true })) { await api("DELETE", `/admin/${path}/${x.id}`); toast(T("已删除", "Đã xóa")); render(); } }, "small danger"));
    }), h("form", { class: "row", onsubmit: act(async () => { await api("POST", `/admin/${path}`, { name: add.value }); toast(T("已添加", "Đã thêm")); render(); }) }, h("div", { class: "grow" }, add), h("button", { class: "small primary" }, T("添加", "Thêm")))));
  };
  return h("div", {}, h("div", { class: "row between" }, h("h1", {}, T("成员与设置", "Thành viên và cài đặt")), btn(T("添加成员", "Thêm thành viên"), async () => userDialog(), "primary")),
    table([T("用户名", "Tên đăng nhập"), T("姓名", "Họ tên"), T("角色", "Vai trò"), T("部门", "Phòng ban"), T("状态", "Trạng thái"), T("操作", "Thao tác")], users.items.map((u) => h("tr", {}, h("td", {}, u.username), h("td", {}, u.name), h("td", {}, ROLE()[u.role]), h("td", {}, u.dept ?? "–"), h("td", {}, h("span", { class: "tag " + (u.active ? "" : "removed") }, u.active ? T("启用", "Hoạt động") : T("停用", "Đã khóa"))),
      h("td", {}, h("div", { class: "row" }, btn(T("修改", "Sửa"), async () => userDialog(u), "small"), u.id !== me.id && btn(T("重置密码", "Đặt lại mật khẩu"), async () => { if (await ask({ title: T("重置密码？", "Đặt lại mật khẩu?"), text: T("该成员会被退出登录。", "Thành viên này sẽ bị đăng xuất.") + " " + u.name, ok: T("重置", "Đặt lại"), danger: true })) showPassword(await api("POST", `/admin/users/${u.id}/reset`)); }, "small")))))),
    h("div", { class: "two" }, names(T("部门", "Phòng ban"), "departments", depts.items), names(T("分类", "Danh mục"), "categories", cats.items)));
}
async function statsPage() {
  const m = await api("GET", "/meta");
  statsFilter ??= { from: m.today, to: m.today, dept: "" };
  const p = new URLSearchParams(Object.entries(statsFilter).filter(([, v]) => v));
  const from = h("input", { type: "date", required: true, value: statsFilter.from, max: m.today }), to = h("input", { type: "date", required: true, value: statsFilter.to, max: m.today }), dept = h("select", { value: statsFilter.dept }, opts(m.departments, T("全部部门", "Tất cả phòng ban")));
  const apply = () => { if (from.value && to.value) { statsFilter = { from: from.value, to: to.value, dept: dept.value }; render(); } };
  for (const x of [from, to, dept]) x.addEventListener("change", apply);
  const form = h("form", { class: "two", onsubmit: (e) => { e.preventDefault(); apply(); } }, field(T("开始日期", "Từ ngày"), from), field(T("结束日期", "Đến ngày"), to), field(T("读者部门", "Phòng của người đọc"), dept));
  let r; try { r = await api("GET", "/stats?" + p); } catch (e) { return h("div", {}, h("h1", {}, T("阅读统计", "Thống kê lượt đọc")), form, h("p", { class: "error" }, e.message)); }
  return h("div", {}, h("div", { class: "row between" }, h("h1", {}, T("阅读统计", "Thống kê lượt đọc")), h("a", { class: "btn primary", href: "/api/stats.csv?" + p, download: `stats_${r.from}_${r.to}.csv` }, T("导出 CSV", "Xuất CSV"))), form,
    h("div", { class: "totals" }, h("span", {}, h("b", {}, r.total.views), T("次阅读", "lượt đọc")), h("span", {}, h("b", {}, r.total.readers), T("名独立读者", "người đọc"))),
    r.items.length ? table([[T("排名", "Hạng")], T("资料", "Tài liệu"), T("分类", "Danh mục"), T("可见范围", "Phạm vi"), T("状态", "Trạng thái"), [T("阅读次数", "Lượt đọc")], [T("独立读者", "Người đọc")]], r.items.map((x, i) => h("tr", {}, h("td", { class: "num" }, i + 1), h("td", { class: "title" }, x.title), h("td", {}, x.category), h("td", {}, scopeTag(x.scope)), h("td", {}, stateTag(x.status === "active" ? "published" : x.status)), h("td", { class: "num" }, x.views), h("td", { class: "num" }, x.readers)))) : empty(T("所选范围内没有阅读记录。", "Không có lượt đọc trong khoảng đã chọn.")),
    h("p", { class: "hint" }, T("每次打开详情计一次；同一人读同一篇只算一名读者。日期按越南时间，部门按阅读时所在部门。", "Mỗi lần mở chi tiết tính một lượt; mỗi người chỉ tính một lần cho mỗi tài liệu. Ngày theo giờ Việt Nam, phòng ban tính tại thời điểm đọc.")));
}

// ———————— 导航 / Điều hướng ————————
const NAV = () => [["#/", T("资料库", "Kho tài liệu"), "employee editor admin"], ["#/mine", T("我的资料", "Tài liệu của tôi"), "editor admin"], ["#/review", T("审批", "Xét duyệt"), "admin"], ["#/docs", T("全部资料", "Tất cả tài liệu"), "admin"], ["#/people", T("成员与设置", "Thành viên"), "admin"], ["#/stats", T("统计", "Thống kê"), "admin"]];
const PAGES = [[/^#\/doc\/(\d+)$/, docPage], [/^#\/mine$/, minePage], [/^#\/new$/, () => editPage()], [/^#\/edit\/(\d+)$/, editPage], [/^#\/history\/(\d+)$/, historyPage], [/^#\/review$/, reviewPage], [/^#\/docs$/, docsPage], [/^#\/people$/, peoplePage], [/^#\/stats$/, statsPage], [/^#\/password$/, passwordPage]];
function drawTop() {
  const hash = location.hash || "#/";
  const toggle = h("button", { type: "button", class: "small", onclick: () => { lang = lang === "zh" ? "vi" : "zh"; store.set("lang", lang); render(true); } }, lang === "zh" ? "Tiếng Việt" : "中文");
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "vi";
  $("top").replaceChildren(h("div", { class: "bar" }, h("a", { class: "brand", href: "#/" }, T("企业内部知识库", "Kho kiến thức nội bộ")),
    h("nav", {}, me && !me.must_change && NAV().filter((n) => n[2].split(" ").includes(me.role)).map(([href, label]) => h("a", { href, "aria-current": href === hash && "page" }, label))),
    h("div", { class: "who" }, me && [h("span", {}, me.name, " · ", ROLE()[me.role]), h("a", { href: "#/password" }, T("改密码", "Đổi mật khẩu")), btn(T("退出", "Đăng xuất"), async () => { await api("POST", "/logout"); me = null; location.hash = "#/"; render(); }, "small")], toggle)));
}
let lastKey = "";
async function render(langOnly = false) {
  const id = ++seq, hash = location.hash || "#/";
  drawTop();
  let page;
  if (!me) page = loginPage();
  else if (me.must_change) page = passwordPage();
  else {
    const hit = PAGES.find(([re]) => re.test(hash));
    // 切换语言不重新打开详情，避免多计一次阅读 / Đổi ngôn ngữ không tính thêm lượt đọc
    if (langOnly === true && /^#\/(doc|new|edit)/.test(hash)) return;
    if (hash !== lastKey) $("main").replaceChildren(h("p", { class: "status" }, T("加载中…", "Đang tải…")));
    try { page = await (hit ? hit[1](...hash.match(hit[0]).slice(1)) : libraryPage()); }
    catch (e) { page = h("div", {}, h("p", { class: "error", role: "alert" }, e.message), h("p", {}, h("a", { href: "#/" }, T("← 返回资料库", "← Về kho tài liệu")))); }
  }
  if (id !== seq) return;
  if (hash !== lastKey) scrollTo(0, 0);
  lastKey = hash;
  $("main").replaceChildren(page, h("footer", {}, version && "v" + version));
}
addEventListener("hashchange", () => render());
try { const r = await api("GET", "/me"); me = r.user; version = r.version; } catch (e) { if (e.code !== "login") toast(e.message, true); }
render();
