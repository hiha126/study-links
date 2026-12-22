// 极简客户端，自带登录 Cookie / Trình gọi API tối giản, tự giữ cookie
export class Client {
  constructor(base) { this.base = base; this.cookie = ""; }
  async raw(method, path, data) {
    const headers = this.cookie ? { Cookie: this.cookie } : {};
    if (method === "POST" || method === "PUT") headers["Content-Type"] = "application/json";
    const res = await fetch(this.base + "/api" + path, { method, headers, body: headers["Content-Type"] ? JSON.stringify(data ?? {}) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0];
    return res;
  }
  async call(method, path, data, expected = 200) {
    const res = await this.raw(method, path, data);
    const body = await res.json();
    if (res.status !== expected) throw new Error(`${method} ${path}: ${res.status}, cần ${expected} — ${JSON.stringify(body)}`);
    return body;
  }
  get(p, s) { return this.call("GET", p, null, s); }
  post(p, d, s) { return this.call("POST", p, d, s); }
  put(p, d, s) { return this.call("PUT", p, d, s); }
  del(p, s) { return this.call("DELETE", p, null, s); }
}
export async function signIn(base, accounts, username) {
  const c = new Client(base);
  await c.post("/login", { username, password: accounts[username] });
  return c;
}
