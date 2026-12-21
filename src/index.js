// 学习资源 / Danh sách tài liệu học tập
export const RESOURCES = [
  { id: 1, name: "Pro Git", category: "tools", url: "https://git-scm.com/book/en/v2",
    description: "Git 官方免费电子书，从入门到进阶。 / Sách Git chính thức, miễn phí, từ cơ bản đến nâng cao." },
  { id: 2, name: "GitHub Docs: Get started", category: "tools", url: "https://docs.github.com/en/get-started",
    description: "学习用 Git 和 GitHub 管理代码。 / Học quản lý mã nguồn bằng Git và GitHub." },
  { id: 3, name: "Cloudflare Workers Docs", category: "tools", url: "https://developers.cloudflare.com/workers/",
    description: "Workers 开发与部署文档。 / Tài liệu phát triển và triển khai Workers." },
  { id: 4, name: "MDN Learn web development", category: "web", url: "https://developer.mozilla.org/en-US/docs/Learn_web_development",
    description: "HTML、CSS、JavaScript 系统教程。 / Khóa học HTML, CSS, JavaScript có hệ thống." },
  { id: 5, name: "web.dev Learn", category: "web", url: "https://web.dev/learn",
    description: "Google 出品的现代网页开发课程。 / Khóa học phát triển web hiện đại của Google." },
  { id: 6, name: "The Modern JavaScript Tutorial", category: "programming", url: "https://javascript.info/",
    description: "由浅入深的 JavaScript 教程。 / Hướng dẫn JavaScript từ dễ đến khó." },
  { id: 7, name: "Node.js Learn", category: "programming", url: "https://nodejs.org/en/learn",
    description: "Node.js 官方入门教程。 / Hướng dẫn nhập môn Node.js chính thức." },
  { id: 8, name: "The Python Tutorial", category: "programming", url: "https://docs.python.org/3/tutorial/",
    description: "Python 官方教程。 / Hướng dẫn Python chính thức." },
];

// 关键词和分类同时生效；没填的条件不参与筛选
// Lọc theo cả từ khóa và nhóm; bỏ qua điều kiện để trống
export function filterResources(q, category) {
  const keyword = (q ?? "").trim().toLowerCase();
  const group = (category ?? "").trim().toLowerCase();
  return RESOURCES.filter((r) =>
    (!group || r.category === group) &&
    (!keyword || `${r.name} ${r.description}`.toLowerCase().includes(keyword))
  );
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/api/resources") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    if (request.method !== "GET") {
      return Response.json({ error: "Method not allowed" }, { status: 405, headers: { Allow: "GET" } });
    }
    const items = filterResources(url.searchParams.get("q"), url.searchParams.get("category"));
    return Response.json({ count: items.length, items }, { headers: { "Cache-Control": "no-store" } });
  },
};
