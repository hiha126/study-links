export { Store } from "./store.js";

// 静态页面由 Cloudflare 直接返回，这里只处理 /api
// Trang tĩnh do Cloudflare trả về, ở đây chỉ xử lý /api
export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith("/api/")) {
      return new Response("Not found", { status: 404 });
    }
    return env.STORE.getByName("main").fetch(request);
  },
};
