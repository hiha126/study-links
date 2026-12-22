import { DurableObject } from "cloudflare:workers";
import { CATEGORIES, DEPARTMENTS, RESOURCES } from "./seed.js";
import { hashPassword, randomHex, randomPassword, sameText, sha256 } from "./security.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS departments (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','editor','employee')), dept_id INTEGER REFERENCES departments(id),
  active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0,
  salt TEXT NOT NULL, hash TEXT NOT NULL, iter INTEGER NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS attempts (key TEXT NOT NULL, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS docs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER NOT NULL REFERENCES users(id),
  live_id INTEGER, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','removed','deleted')), created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL REFERENCES docs(id), no INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('draft','pending','rejected','published','superseded','discarded')),
  title TEXT NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL, link TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id), tags TEXT NOT NULL,
  dept_id INTEGER REFERENCES departments(id),
  author_id INTEGER NOT NULL REFERENCES users(id), reason TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
  UNIQUE (doc_id, no));
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL, version_no INTEGER, actor_id INTEGER NOT NULL,
  actor_name TEXT NOT NULL, action TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS events_doc ON events(doc_id);
CREATE TABLE IF NOT EXISTS favorites (user_id INTEGER NOT NULL, doc_id INTEGER NOT NULL, PRIMARY KEY (user_id, doc_id));
CREATE TABLE IF NOT EXISTS views (
  id INTEGER PRIMARY KEY AUTOINCREMENT, doc_id INTEGER NOT NULL, user_id INTEGER NOT NULL, dept_id INTEGER, day TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS views_day ON views(day, dept_id);
`;
// versions.dept_id 为空 = 全员可见 / dept_id trống = toàn công ty

const WEEK = 7 * 86400e3;
const COOKIE = "__Host-sid";
const DUMMY = { salt: "00".repeat(16), iter: 100000 };

class Fail extends Error {
  constructor(status, zh, vi, code) { super(zh); this.status = status; this.body = { error: { zh, vi, code } }; }
}
const notFound = () => new Fail(404, "资料不存在或无权查看", "Tài liệu không tồn tại hoặc bạn không có quyền xem", "not_found");
const forbidden = () => new Fail(403, "没有权限", "Bạn không có quyền", "forbidden");
const conflict = (zh, vi) => new Fail(409, zh, vi, "conflict");
const invalid = (zh, vi) => new Fail(400, zh, vi, "invalid");

// 统计日期按越南时间 / Ngày thống kê theo giờ Việt Nam (UTC+7)
export const dayOf = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(0, 10);
const norm = (s) => String(s ?? "").normalize("NFC").trim().toLowerCase();

function text(value, max, zh, vi, required = true) {
  const s = typeof value === "string" ? value.normalize("NFC").trim() : "";
  if (required && !s) throw invalid(`请填写${zh}`, `Hãy nhập ${vi}`);
  if (s.length > max) throw invalid(`${zh}最多 ${max} 字`, `${vi} tối đa ${max} ký tự`);
  return s;
}

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => { this.sql.exec(SCHEMA); });
  }

  all(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  get(q, ...a) { return this.all(q, ...a)[0]; }
  insert(q, ...a) { return this.sql.exec(q + " RETURNING id", ...a).one().id; }
  tx(fn) { return this.ctx.storage.transactionSync(fn); }

  // 首次启动：写入账号和原有 8 条资源 / Lần đầu: tạo tài khoản và 8 tài liệu cũ
  seed() {
    if (this.get("SELECT 1 AS x FROM users LIMIT 1")) return;
    if (!this.env.SEED_ACCOUNTS) throw new Fail(503, "系统尚未初始化", "Hệ thống chưa được khởi tạo", "not_ready");
    const accounts = JSON.parse(this.env.SEED_ACCOUNTS);
    const now = Date.now();
    this.tx(() => {
      for (const d of DEPARTMENTS) this.sql.exec("INSERT INTO departments (id, name) VALUES (?, ?)", d.id, d.name);
      for (const c of CATEGORIES) this.sql.exec("INSERT INTO categories (id, slug, name) VALUES (?, ?, ?)", c.id, c.slug, c.name);
      for (const u of accounts) {
        this.sql.exec("INSERT INTO users (username, name, role, dept_id, salt, hash, iter, created_at) VALUES (?,?,?,?,?,?,?,?)",
          u.username, u.name, u.role, DEPARTMENTS.find((d) => d.code === u.dept)?.id ?? null, u.salt, u.hash, u.iter, now);
      }
      const admin = this.get("SELECT id, name FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
      for (const r of RESOURCES) {
        const cat = CATEGORIES.find((c) => c.slug === r.category).id;
        this.sql.exec("INSERT INTO docs (id, owner_id, created_at) VALUES (?, ?, ?)", r.id, admin.id, now);
        const v = this.insert(`INSERT INTO versions (doc_id, no, state, title, summary, body, link, category_id, tags, dept_id, author_id, updated_at)
          VALUES (?, 1, 'published', ?, ?, '', ?, ?, ?, NULL, ?, ?)`, r.id, r.name, r.description, r.url, cat, JSON.stringify(r.tags), admin.id, now);
        this.sql.exec("UPDATE docs SET live_id = ? WHERE id = ?", v, r.id);
        this.log(r.id, 1, admin, "import");
      }
    });
  }

  log(docId, no, actor, action, note = "") {
    this.sql.exec("INSERT INTO events (doc_id, version_no, actor_id, actor_name, action, note, at) VALUES (?,?,?,?,?,?,?)",
      docId, no, actor.id, actor.name, action, note, Date.now());
  }

  async fetch(request) {
    try {
      const url = new URL(request.url);
      const { method } = request;
      if (method !== "GET" && method !== "HEAD") {
        const origin = request.headers.get("Origin");
        if (origin && new URL(origin).host !== url.host) throw forbidden();
      }
      this.seed();
      const res = await this.route(method, url, request);
      if (res instanceof Response) return res;
      return this.json(res ?? { ok: true });
    } catch (e) {
      if (e instanceof Fail) return this.json(e.body, e.status);
      console.error(e);
      return this.json({ error: { zh: "服务器出错，请稍后重试", vi: "Máy chủ gặp lỗi, vui lòng thử lại", code: "server" } }, 500);
    }
  }

  json(data, status = 200, headers = {}) {
    return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
  }

  async body(request) {
    if (!(request.headers.get("Content-Type") ?? "").startsWith("application/json")) throw invalid("请求格式不对", "Yêu cầu sai định dạng");
    const data = await request.json().catch(() => null);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid("请求格式不对", "Yêu cầu sai định dạng");
    return data;
  }

  async route(method, url, request) {
    const path = url.pathname.slice(4);
    const is = (m, re) => (method === m ? path.match(re) : null);
    let m;
    if (is("POST", /^\/login$/)) return this.login(request, await this.body(request));

    // —— 以下都要登录 / Từ đây trở đi đều cần đăng nhập ——
    const token = (request.headers.get("Cookie") ?? "").match(/(?:^|;\s*)__Host-sid=([0-9a-f]{64})/)?.[1];
    const tokenHash = token ? await sha256(token) : "";
    // 请求体必须在验证身份之前读完，之后全部同步执行，避免并发时权限过期
    // Đọc xong dữ liệu trước khi kiểm tra quyền; phần sau chạy liền mạch
    const hasBody = method === "POST" || method === "PUT";
    const data = hasBody ? await this.body(request) : {};
    const user = this.session(tokenHash);

    if (is("POST", /^\/logout$/)) {
      this.sql.exec("DELETE FROM sessions WHERE token = ?", tokenHash);
      return this.json({ ok: true }, 200, { "Set-Cookie": `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` });
    }
    if (is("GET", /^\/me$/)) return { user: this.publicUser(user), version: this.env.APP_VERSION };
    if (is("POST", /^\/me\/password$/)) return this.changePassword(user, data, tokenHash);
    if (user.must_change) throw new Fail(403, "请先修改初始密码", "Hãy đổi mật khẩu ban đầu trước", "must_change");

    if (is("GET", /^\/meta$/)) return this.meta(user);
    if (is("GET", /^\/resources$/)) return this.list(user, url.searchParams);
    if ((m = is("GET", /^\/docs\/(\d+)$/))) return this.open(user, +m[1]);
    if ((m = is("PUT", /^\/docs\/(\d+)\/favorite$/))) return this.favorite(user, +m[1], true);
    if ((m = is("DELETE", /^\/docs\/(\d+)\/favorite$/))) return this.favorite(user, +m[1], false);

    if (user.role === "employee") throw forbidden();
    if (is("GET", /^\/my\/docs$/)) return this.docRows("d.owner_id = ? AND d.status != 'deleted'", user.id);
    if (is("POST", /^\/docs$/)) return this.create(user, data);
    if ((m = is("POST", /^\/docs\/(\d+)\/revise$/))) return this.revise(user, +m[1]);
    if ((m = is("GET", /^\/docs\/(\d+)\/history$/))) return this.history(user, +m[1]);
    if ((m = is("GET", /^\/versions\/(\d+)$/))) return this.versionOut(this.version(user, +m[1]).v);
    if ((m = is("PUT", /^\/versions\/(\d+)$/))) return this.saveDraft(user, +m[1], data);
    if ((m = is("DELETE", /^\/versions\/(\d+)$/))) return this.discard(user, +m[1]);
    if ((m = is("POST", /^\/versions\/(\d+)\/submit$/))) return this.submit(user, +m[1]);

    if (user.role !== "admin") throw forbidden();
    if (is("GET", /^\/reviews$/)) return this.reviews();
    if ((m = is("POST", /^\/versions\/(\d+)\/approve$/))) return this.approve(user, +m[1]);
    if ((m = is("POST", /^\/versions\/(\d+)\/reject$/))) return this.reject(user, +m[1], data);
    if (is("GET", /^\/admin\/docs$/)) return this.docRows("1 = 1");
    if ((m = is("POST", /^\/docs\/(\d+)\/takedown$/))) return this.takedown(user, +m[1], data);
    if ((m = is("POST", /^\/docs\/(\d+)\/restore$/))) return this.restore(user, +m[1]);
    if (is("GET", /^\/admin\/users$/)) return this.users();
    if (is("POST", /^\/admin\/users$/)) return this.addUser(data);
    if ((m = is("PUT", /^\/admin\/users\/(\d+)$/))) return this.editUser(user, +m[1], data);
    if ((m = is("POST", /^\/admin\/users\/(\d+)\/reset$/))) return this.resetUser(user, +m[1]);
    if ((m = path.match(/^\/admin\/(departments|categories)(?:\/(\d+))?$/))) return this.taxonomy(method, m[1], m[2] && +m[2], data);
    if (is("GET", /^\/stats$/)) return this.stats(url.searchParams);
    if (is("GET", /^\/stats\.csv$/)) return this.csv(url.searchParams);
    throw notFound();
  }

  // ———————— 账号 / Tài khoản ————————
  session(tokenHash) {
    const user = tokenHash && this.get(`SELECT u.*, d.name AS dept FROM sessions s JOIN users u ON u.id = s.user_id
      LEFT JOIN departments d ON d.id = u.dept_id WHERE s.token = ? AND s.expires_at > ? AND u.active = 1`, tokenHash, Date.now());
    if (!user) throw new Fail(401, "请先登录", "Vui lòng đăng nhập", "login");
    return user;
  }

  publicUser(u) {
    return { id: u.id, username: u.username, name: u.name, role: u.role, dept_id: u.dept_id, dept: u.dept ?? null, active: !!u.active, must_change: !!u.must_change };
  }

  async login(request, data) {
    const username = norm(data.username);
    const password = typeof data.password === "string" ? data.password : "";
    if (!username || !password || username.length > 40 || password.length > 200) throw invalid("请填写用户名和密码", "Hãy nhập tên đăng nhập và mật khẩu");
    const ip = request.headers.get("CF-Connecting-IP") ?? "local";
    const now = Date.now();
    this.sql.exec("DELETE FROM attempts WHERE at < ?", now - 15 * 60e3);
    this.sql.exec("DELETE FROM sessions WHERE expires_at < ?", now);
    const key = `${ip}|${username}`;
    const count = (k) => this.get("SELECT COUNT(*) AS n FROM attempts WHERE key = ?", k).n;
    if (count(key) >= 5 || count(ip) >= 30) throw new Fail(429, "尝试次数过多，请 15 分钟后再试", "Thử quá nhiều lần, hãy đợi 15 phút", "slow_down");
    // 先记一次失败，成功后再删除 / Ghi nhận trước, đăng nhập đúng thì xóa
    this.sql.exec("INSERT INTO attempts (key, at) VALUES (?, ?), (?, ?)", key, now, ip, now);
    const user = this.get("SELECT * FROM users WHERE username = ?", username);
    const { hash } = await hashPassword(password, (user ?? DUMMY).salt, (user ?? DUMMY).iter);
    const fresh = user && this.get("SELECT * FROM users WHERE id = ?", user.id);
    if (!fresh || !fresh.active || !sameText(hash, fresh.hash)) throw new Fail(401, "用户名或密码不正确", "Sai tên đăng nhập hoặc mật khẩu", "bad_login");
    this.sql.exec("DELETE FROM attempts WHERE key = ?", key);
    this.sql.exec("DELETE FROM attempts WHERE rowid IN (SELECT rowid FROM attempts WHERE key = ? AND at = ? LIMIT 1)", ip, now);
    const cookie = await this.newSession(user.id);
    return this.json({ user: this.publicUser({ ...fresh, dept: this.get("SELECT name FROM departments WHERE id = ?", fresh.dept_id)?.name }), version: this.env.APP_VERSION }, 200, { "Set-Cookie": cookie });
  }

  async newSession(userId) {
    const token = randomHex(32);
    const hash = await sha256(token);
    this.sql.exec("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)", hash, userId, Date.now() + WEEK);
    return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${WEEK / 1000}`;
  }

  async changePassword(user, data, tokenHash) {
    const next = typeof data.next === "string" ? data.next : "";
    if (next.length < 10 || next.length > 200) throw invalid("新密码至少 10 位", "Mật khẩu mới cần ít nhất 10 ký tự");
    const key = `pw|${user.id}`;
    const now = Date.now();
    this.sql.exec("DELETE FROM attempts WHERE at < ?", now - 15 * 60e3);
    if (this.get("SELECT COUNT(*) AS n FROM attempts WHERE key = ?", key).n >= 5) throw new Fail(429, "尝试次数过多，请 15 分钟后再试", "Thử quá nhiều lần, hãy đợi 15 phút", "slow_down");
    this.sql.exec("INSERT INTO attempts (key, at) VALUES (?, ?)", key, now);
    const old = await hashPassword(String(data.current ?? "").slice(0, 200), user.salt, user.iter);
    if (!sameText(old.hash, user.hash)) throw invalid("当前密码不正确", "Mật khẩu hiện tại không đúng");
    if (next === data.current) throw invalid("新密码不能与当前密码相同", "Mật khẩu mới phải khác mật khẩu hiện tại");
    const p = await hashPassword(next);
    // 期间如被管理员重置，以管理员为准 / Nếu quản trị viên vừa đặt lại thì giữ của quản trị viên
    const done = this.sql.exec("UPDATE users SET salt = ?, hash = ?, iter = ?, must_change = 0 WHERE id = ? AND hash = ?", p.salt, p.hash, p.iter, user.id, user.hash).rowsWritten;
    if (!done) throw conflict("密码刚被重置，请重新登录", "Mật khẩu vừa được đặt lại, hãy đăng nhập lại");
    this.sql.exec("DELETE FROM attempts WHERE key = ?", key);
    this.sql.exec("DELETE FROM sessions WHERE user_id = ? AND token != ?", user.id, tokenHash);
  }

  // ———————— 阅读 / Đọc ————————
  // 唯一的阅读权限判断 / Nơi duy nhất quyết định ai được đọc
  readable(user) {
    const base = `FROM docs d JOIN versions v ON v.id = d.live_id JOIN categories c ON c.id = v.category_id
      LEFT JOIN departments p ON p.id = v.dept_id WHERE d.status = 'active'`;
    return user.role === "admin" ? [base, []] : [`${base} AND (v.dept_id IS NULL OR v.dept_id = ?)`, [user.dept_id]];
  }

  card(r, fav) {
    return { id: r.doc_id, name: r.title, category: r.slug, url: r.link, description: r.summary,
      category_name: r.category_name, tags: JSON.parse(r.tags), scope: r.dept_id ? "dept" : "all", dept: r.dept, favorite: fav.has(r.doc_id), version: r.no, updated_at: r.updated_at };
  }

  favs(user) { return new Set(this.all("SELECT doc_id FROM favorites WHERE user_id = ?", user.id).map((r) => r.doc_id)); }

  list(user, params) {
    const q = norm(params.get("q")), category = norm(params.get("category")), tag = norm(params.get("tag"));
    const [from, args] = this.readable(user);
    const fav = this.favs(user);
    const rows = this.all(`SELECT v.*, c.slug, c.name AS category_name, p.name AS dept ${from} ORDER BY d.id`, ...args);
    const onlyFav = params.get("favorite") === "1";
    const items = rows.filter((r) => {
      const tags = JSON.parse(r.tags);
      return (!onlyFav || fav.has(r.doc_id)) && (!category || r.slug === category) && (!tag || tags.some((t) => norm(t) === tag))
        && (!q || norm([r.title, r.summary, r.body, ...tags].join("\n")).includes(q));
    }).map((r) => this.card(r, fav));
    const out = { count: items.length, items };
    if (onlyFav) { const ok = new Set(rows.map((r) => r.doc_id)); out.unavailable = [...fav].filter((id) => !ok.has(id)).length; }
    return out;
  }

  meta(user) {
    const [from, args] = this.readable(user);
    const tags = new Map();
    for (const r of this.all(`SELECT v.tags ${from}`, ...args)) for (const t of JSON.parse(r.tags)) tags.set(norm(t), t);
    return { categories: this.all("SELECT id, slug, name FROM categories ORDER BY id"), tags: [...tags.values()].sort(),
      departments: user.role === "employee" ? [] : this.all("SELECT id, name FROM departments ORDER BY id"), today: dayOf(Date.now()) };
  }

  live(user, id) {
    const [from, args] = this.readable(user);
    const r = this.get(`SELECT v.*, c.slug, c.name AS category_name, p.name AS dept ${from} AND d.id = ?`, ...args, id);
    if (!r) throw notFound();
    return r;
  }

  // 每次打开详情记一次阅读 / Mỗi lần mở chi tiết tính một lượt
  open(user, id) {
    const r = this.live(user, id);
    const now = Date.now();
    this.sql.exec("INSERT INTO views (doc_id, user_id, dept_id, day, at) VALUES (?, ?, ?, ?, ?)", id, user.id, user.dept_id, dayOf(now), now);
    return { ...this.card(r, this.favs(user)), body: r.body };
  }

  favorite(user, id, on) {
    if (on) { this.live(user, id); this.sql.exec("INSERT OR IGNORE INTO favorites VALUES (?, ?)", user.id, id); }
    else this.sql.exec("DELETE FROM favorites WHERE user_id = ? AND doc_id = ?", user.id, id);
    return { favorite: on };
  }

  // ———————— 编辑 / Biên tập ————————
  fields(user, d) {
    const out = {
      title: text(d.title, 200, "标题", "tiêu đề"), summary: text(d.summary, 1000, "摘要", "tóm tắt"),
      body: text(d.body, 50000, "正文", "nội dung", false), link: text(d.link, 2000, "链接", "liên kết", false),
    };
    if (!out.body && !out.link) throw invalid("正文和链接至少填一项", "Cần nhập nội dung hoặc liên kết");
    if (out.link) {
      let u; try { u = new URL(out.link); } catch { /* 下面统一报错 */ }
      if (!u || !["http:", "https:"].includes(u.protocol)) throw invalid("链接必须以 http:// 或 https:// 开头", "Liên kết phải bắt đầu bằng http:// hoặc https://");
    }
    out.category_id = Number(d.category_id);
    if (!this.get("SELECT id FROM categories WHERE id = ?", out.category_id || 0)) throw invalid("请选择分类", "Hãy chọn danh mục");
    const tags = new Map();
    for (const t of Array.isArray(d.tags) ? d.tags : []) { const s = text(t, 30, "标签", "thẻ", false); if (s) tags.set(norm(s), s); }
    if (tags.size > 10) throw invalid("标签最多 10 个", "Tối đa 10 thẻ");
    out.tags = JSON.stringify([...tags.values()]);
    out.dept_id = d.dept_id ? Number(d.dept_id) : null;
    if (out.dept_id !== null && !this.get("SELECT id FROM departments WHERE id = ?", out.dept_id || 0)) throw invalid("请选择部门", "Hãy chọn phòng ban");
    this.checkScope(user, out.dept_id);
    return out;
  }

  checkScope(user, deptId) {
    if (user.role !== "admin" && deptId !== null && deptId !== user.dept_id) throw new Fail(403, "只能选择全员或本部门", "Chỉ được chọn toàn công ty hoặc phòng của bạn", "forbidden");
  }

  addVersion(user, docId, f) {
    const no = this.get("SELECT COALESCE(MAX(no), 0) + 1 AS n FROM versions WHERE doc_id = ?", docId).n;
    const id = this.insert(`INSERT INTO versions (doc_id, no, state, title, summary, body, link, category_id, tags, dept_id, author_id, updated_at)
      VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`, docId, no, f.title, f.summary, f.body, f.link, f.category_id, f.tags, f.dept_id, user.id, Date.now());
    this.log(docId, no, user, "draft");
    return id;
  }

  create(user, data) {
    const f = this.fields(user, data);
    return this.tx(() => {
      const docId = this.insert("INSERT INTO docs (owner_id, created_at) VALUES (?, ?)", user.id, Date.now());
      return { doc_id: docId, version_id: this.addVersion(user, docId, f) };
    });
  }

  // 编辑只能碰自己的资料；下架期间只有管理员能查看
  // Biên tập viên chỉ thao tác tài liệu của mình; khi bị gỡ chỉ quản trị viên xem được
  doc(user, id) {
    const d = this.get("SELECT * FROM docs WHERE id = ?", id);
    if (!d) throw notFound();
    if (user.role !== "admin" && (d.owner_id !== user.id || d.status !== "active")) throw notFound();
    return d;
  }

  version(user, id) {
    const v = this.get("SELECT * FROM versions WHERE id = ?", id);
    if (!v) throw notFound();
    return { v, d: this.doc(user, v.doc_id) };
  }

  mine(user, id, states) {
    const { v, d } = this.version(user, id);
    if (v.author_id !== user.id) throw forbidden();
    if (d.status !== "active") throw conflict("资料已下架，不能操作", "Tài liệu đã bị gỡ, không thể thao tác");
    if (!states.includes(v.state)) throw conflict("当前状态不能进行此操作，请刷新", "Trạng thái hiện tại không cho phép, hãy tải lại trang");
    return { v, d };
  }

  // 已提交的版本不再改动，修改时另存为新版本 / Bản đã gửi không bị sửa; mỗi lần sửa tạo phiên bản mới
  revise(user, id) {
    const d = this.doc(user, id);
    if (d.status !== "active") throw conflict("资料已下架，不能操作", "Tài liệu đã bị gỡ, không thể thao tác");
    if (this.get("SELECT 1 AS x FROM versions WHERE doc_id = ? AND state IN ('draft','pending')", id)) throw conflict("已有草稿或待审版本", "Đã có bản nháp hoặc bản chờ duyệt");
    const base = this.get("SELECT * FROM versions WHERE doc_id = ? AND state IN ('rejected','published') ORDER BY no DESC LIMIT 1", id);
    if (!base) throw notFound();
    return this.tx(() => ({ doc_id: id, version_id: this.addVersion(user, id, base) }));
  }

  saveDraft(user, id, data) {
    const { v } = this.mine(user, id, ["draft"]);
    const f = this.fields(user, data);
    this.tx(() => {
      this.sql.exec("UPDATE versions SET title=?, summary=?, body=?, link=?, category_id=?, tags=?, dept_id=?, updated_at=? WHERE id=?",
        f.title, f.summary, f.body, f.link, f.category_id, f.tags, f.dept_id, Date.now(), id);
      this.log(v.doc_id, v.no, user, "edit");
    });
  }

  discard(user, id) {
    const { v, d } = this.mine(user, id, ["draft", "rejected"]);
    this.tx(() => {
      this.sql.exec("UPDATE versions SET state = 'discarded', updated_at = ? WHERE id = ?", Date.now(), id);
      // 从未发布过且没有其他进行中的版本，整篇删除 / Chưa từng phát hành thì xóa cả tài liệu
      if (!d.live_id && !this.get("SELECT 1 AS x FROM versions WHERE doc_id = ? AND state IN ('draft','pending')", d.id)) {
        this.sql.exec("UPDATE docs SET status = 'deleted' WHERE id = ?", d.id);
      }
      this.log(d.id, v.no, user, "discard");
    });
  }

  submit(user, id) {
    const { v } = this.mine(user, id, ["draft"]);
    this.checkScope(user, v.dept_id);
    this.tx(() => {
      this.sql.exec("UPDATE versions SET state = 'pending', updated_at = ? WHERE id = ?", Date.now(), id);
      this.log(v.doc_id, v.no, user, "submit");
    });
  }

  versionOut(v) {
    const x = this.get(`SELECT c.name AS category_name, p.name AS dept, u.name AS author FROM versions v JOIN categories c ON c.id = v.category_id
      JOIN users u ON u.id = v.author_id LEFT JOIN departments p ON p.id = v.dept_id WHERE v.id = ?`, v.id);
    return { ...v, ...x, tags: JSON.parse(v.tags) };
  }

  docRows(where, ...args) {
    const items = this.all(`SELECT d.id, d.status, d.live_id, u.name AS owner, v.id AS version_id, v.no, v.state, v.title, v.reason, v.updated_at, v.author_id,
        p.name AS dept, l.no AS live_no
      FROM docs d JOIN users u ON u.id = d.owner_id
      JOIN versions v ON v.id = COALESCE((SELECT id FROM versions WHERE doc_id = d.id AND state != 'discarded' ORDER BY no DESC LIMIT 1), (SELECT MAX(id) FROM versions WHERE doc_id = d.id))
      LEFT JOIN versions l ON l.id = d.live_id LEFT JOIN departments p ON p.id = v.dept_id
      WHERE ${where} ORDER BY v.updated_at DESC, d.id DESC`, ...args);
    return { count: items.length, items };
  }

  history(user, id) {
    const d = this.doc(user, id);
    return { id, status: d.status, live_id: d.live_id,
      versions: this.all("SELECT * FROM versions WHERE doc_id = ? ORDER BY no DESC", id).map((v) => this.versionOut(v)),
      events: this.all("SELECT id, version_no, actor_name, action, note, at FROM events WHERE doc_id = ? ORDER BY id DESC", id) };
  }

  // ———————— 审批 / Xét duyệt ————————
  reviews() {
    const items = this.all("SELECT v.*, d.live_id FROM versions v JOIN docs d ON d.id = v.doc_id WHERE v.state = 'pending' AND d.status = 'active' ORDER BY v.updated_at")
      .map((v) => ({ ...this.versionOut(v), live: v.live_id ? this.versionOut(this.get("SELECT * FROM versions WHERE id = ?", v.live_id)) : null }));
    return { count: items.length, items };
  }

  pending(user, id) {
    const { v, d } = this.version(user, id);
    if (v.state !== "pending" || d.status !== "active") throw conflict("该版本已处理，请刷新", "Phiên bản này đã được xử lý, hãy tải lại trang");
    return { v, d };
  }

  approve(user, id) {
    const { v, d } = this.pending(user, id);
    this.tx(() => {
      if (d.live_id) this.sql.exec("UPDATE versions SET state = 'superseded' WHERE id = ?", d.live_id);
      this.sql.exec("UPDATE versions SET state = 'published', updated_at = ? WHERE id = ?", Date.now(), id);
      this.sql.exec("UPDATE docs SET live_id = ? WHERE id = ?", id, d.id);
      this.log(d.id, v.no, user, "approve");
    });
  }

  reject(user, id, data) {
    const reason = text(data.reason, 1000, "驳回原因", "lý do từ chối");
    const { v, d } = this.pending(user, id);
    this.tx(() => {
      this.sql.exec("UPDATE versions SET state = 'rejected', reason = ?, updated_at = ? WHERE id = ?", reason, Date.now(), id);
      this.log(d.id, v.no, user, "reject", reason);
    });
  }

  takedown(user, id, data) {
    const d = this.doc(user, id);
    if (d.status !== "active" || !d.live_id) throw conflict("只有已发布的资料可以下架", "Chỉ gỡ được tài liệu đã phát hành");
    const note = text(data.reason, 1000, "下架原因", "lý do gỡ", false);
    this.tx(() => {
      this.sql.exec("UPDATE docs SET status = 'removed' WHERE id = ?", id);
      this.log(id, this.get("SELECT no FROM versions WHERE id = ?", d.live_id).no, user, "takedown", note);
    });
  }

  restore(user, id) {
    const d = this.doc(user, id);
    if (d.status !== "removed") throw conflict("该资料未下架", "Tài liệu này chưa bị gỡ");
    this.tx(() => {
      this.sql.exec("UPDATE docs SET status = 'active' WHERE id = ?", id);
      this.log(id, this.get("SELECT no FROM versions WHERE id = ?", d.live_id).no, user, "restore");
    });
  }

  // ———————— 成员、部门、分类 / Thành viên, phòng ban, danh mục ————————
  users() {
    const items = this.all("SELECT u.*, d.name AS dept FROM users u LEFT JOIN departments d ON d.id = u.dept_id ORDER BY u.id").map((u) => this.publicUser(u));
    return { count: items.length, items };
  }

  userFields(d) {
    const f = { name: text(d.name, 60, "姓名", "họ tên"), role: d.role, dept_id: d.dept_id ? Number(d.dept_id) : null };
    if (!["admin", "editor", "employee"].includes(f.role)) throw invalid("请选择角色", "Hãy chọn vai trò");
    if (f.dept_id !== null && !this.get("SELECT id FROM departments WHERE id = ?", f.dept_id || 0)) throw invalid("请选择部门", "Hãy chọn phòng ban");
    if (f.role !== "admin" && f.dept_id === null) throw invalid("编辑和员工必须属于一个部门", "Biên tập viên và nhân viên phải thuộc một phòng");
    return f;
  }

  async addUser(d) {
    const username = norm(d.username);
    if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw invalid("用户名用 3–40 位字母、数字或 . _ -", "Tên đăng nhập gồm 3–40 chữ cái, số hoặc . _ -");
    const f = this.userFields(d);
    const password = randomPassword();
    const p = await hashPassword(password);
    if (this.get("SELECT 1 AS x FROM users WHERE username = ?", username)) throw conflict("用户名已存在", "Tên đăng nhập đã tồn tại");
    this.userFields(d); // 等待期间部门可能被删 / Phòng ban có thể vừa bị xóa
    const id = this.insert("INSERT INTO users (username, name, role, dept_id, must_change, salt, hash, iter, created_at) VALUES (?,?,?,?,1,?,?,?,?)",
      username, f.name, f.role, f.dept_id, p.salt, p.hash, p.iter, Date.now());
    return { id, username, password };
  }

  editUser(me, id, d) {
    const u = this.get("SELECT * FROM users WHERE id = ?", id);
    if (!u) throw notFound();
    const f = this.userFields(d);
    const active = d.active === false ? 0 : 1;
    if (id === me.id && (f.role !== "admin" || !active)) throw conflict("不能停用自己或取消自己的管理员身份", "Không thể tự khóa hoặc tự bỏ quyền quản trị của mình");
    this.sql.exec("UPDATE users SET name = ?, role = ?, dept_id = ?, active = ? WHERE id = ?", f.name, f.role, f.dept_id, active, id);
    if (!active) this.sql.exec("DELETE FROM sessions WHERE user_id = ?", id);
  }

  async resetUser(me, id) {
    if (id === me.id) throw conflict("请用“修改密码”改自己的密码", "Hãy dùng “Đổi mật khẩu” cho tài khoản của bạn");
    const u = this.get("SELECT * FROM users WHERE id = ?", id);
    if (!u) throw notFound();
    const password = randomPassword();
    const p = await hashPassword(password);
    this.sql.exec("UPDATE users SET salt = ?, hash = ?, iter = ?, must_change = 1 WHERE id = ?", p.salt, p.hash, p.iter, id);
    this.sql.exec("DELETE FROM sessions WHERE user_id = ?", id);
    return { username: u.username, password };
  }

  taxonomy(method, table, id, d) {
    const dept = table === "departments";
    if (method === "GET" && !id) return { items: this.all(`SELECT * FROM ${table} ORDER BY id`) };
    if (id && !this.get(`SELECT id FROM ${table} WHERE id = ?`, id)) throw notFound();
    if (method === "DELETE" && id) {
      const used = dept
        ? this.get("SELECT 1 AS x FROM users WHERE dept_id = ?1 UNION SELECT 1 FROM versions WHERE dept_id = ?1 UNION SELECT 1 FROM views WHERE dept_id = ?1", id)
        : this.get("SELECT 1 AS x FROM versions WHERE category_id = ? LIMIT 1", id);
      if (used) throw conflict("仍有成员、资料或历史记录在使用，不能删除", "Vẫn còn thành viên, tài liệu hoặc lịch sử sử dụng, không thể xóa");
      this.sql.exec(`DELETE FROM ${table} WHERE id = ?`, id);
      return;
    }
    if (!(method === "POST" && !id) && !(method === "PUT" && id)) throw notFound();
    const name = text(d.name, 60, "名称", "tên");
    if (this.get(`SELECT 1 AS x FROM ${table} WHERE name = ? AND id != ?`, name, id ?? 0)) throw conflict("名称已存在", "Tên đã tồn tại");
    if (id) this.sql.exec(`UPDATE ${table} SET name = ? WHERE id = ?`, name, id);
    else if (dept) return { id: this.insert("INSERT INTO departments (name) VALUES (?)", name) };
    else return { id: this.insert("INSERT INTO categories (slug, name) VALUES (?, ?)", "c" + randomHex(4), name) };
  }

  // ———————— 统计 / Thống kê ————————
  // 页面和 CSV 共用这一个函数，数字必然一致 / Trang và CSV dùng chung hàm này nên số liệu luôn khớp
  stats(params) {
    const today = dayOf(Date.now());
    const from = params.get("from") || today, to = params.get("to") || today;
    const ok = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
    if (!ok(from) || !ok(to) || from > to) throw invalid("日期范围不正确", "Khoảng ngày không hợp lệ");
    const deptId = params.get("dept") ? Number(params.get("dept")) : null;
    const dept = deptId === null ? null : this.get("SELECT id, name FROM departments WHERE id = ?", deptId || 0);
    if (dept === undefined) throw invalid("请选择部门", "Hãy chọn phòng ban");
    const where = "x.day BETWEEN ? AND ?" + (dept ? " AND x.dept_id = ?" : "");
    const args = dept ? [from, to, dept.id] : [from, to];
    const items = this.all(`SELECT d.id, v.title, c.name AS category, p.name AS scope, d.status, COUNT(*) AS views, COUNT(DISTINCT x.user_id) AS readers
      FROM views x JOIN docs d ON d.id = x.doc_id JOIN versions v ON v.id = d.live_id JOIN categories c ON c.id = v.category_id
      LEFT JOIN departments p ON p.id = v.dept_id WHERE ${where} GROUP BY d.id ORDER BY views DESC, readers DESC, d.id`, ...args);
    const total = this.get(`SELECT COUNT(*) AS views, COUNT(DISTINCT x.user_id) AS readers FROM views x WHERE ${where}`, ...args);
    return { from, to, dept: dept?.name ?? null, total, items };
  }

  csv(params) {
    const s = this.stats(params);
    // 防止 Excel 把内容当公式执行 / Tránh Excel hiểu nội dung là công thức
    const cell = (v) => { let t = String(v); if (typeof v === "string" && /^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replaceAll('"', '""')}"`; };
    const head = ["排名 / Hạng", "编号 / Mã", "标题 / Tiêu đề", "分类 / Danh mục", "可见范围 / Phạm vi", "状态 / Trạng thái", "阅读次数 / Lượt đọc", "独立读者 / Người đọc", "开始日期 / Từ ngày", "结束日期 / Đến ngày", "读者部门 / Phòng của người đọc"];
    const rows = s.items.map((r, i) => [i + 1, r.id, r.title, r.category, r.scope ?? "全员 / Toàn công ty", r.status === "active" ? "已发布 / Đã phát hành" : "已下架 / Đã gỡ", r.views, r.readers, s.from, s.to, s.dept ?? "全部 / Tất cả"]);
    return new Response("\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n", {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="stats_${s.from}_${s.to}.csv"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
}
