// 第一阶段的 8 条资源，编号保持不变 / 8 tài liệu của giai đoạn 1, giữ nguyên mã số
export const CATEGORIES = [
  { id: 1, slug: "tools", name: "工具 / Công cụ" },
  { id: 2, slug: "web", name: "网页 / Web" },
  { id: 3, slug: "programming", name: "编程 / Lập trình" },
];
export const DEPARTMENTS = [
  { id: 1, code: "A", name: "A 部门 / Phòng A" },
  { id: 2, code: "B", name: "B 部门 / Phòng B" },
];
export const RESOURCES = [
  { id: 1, name: "Pro Git", category: "tools", url: "https://git-scm.com/book/en/v2", tags: ["git"],
    description: "Git 官方免费电子书，从入门到进阶。 / Sách Git chính thức, miễn phí, từ cơ bản đến nâng cao." },
  { id: 2, name: "GitHub Docs: Get started", category: "tools", url: "https://docs.github.com/en/get-started", tags: ["git", "github"],
    description: "学习用 Git 和 GitHub 管理代码。 / Học quản lý mã nguồn bằng Git và GitHub." },
  { id: 3, name: "Cloudflare Workers Docs", category: "tools", url: "https://developers.cloudflare.com/workers/", tags: ["cloudflare"],
    description: "Workers 开发与部署文档。 / Tài liệu phát triển và triển khai Workers." },
  { id: 4, name: "MDN Learn web development", category: "web", url: "https://developer.mozilla.org/en-US/docs/Learn_web_development", tags: ["html", "css", "javascript"],
    description: "HTML、CSS、JavaScript 系统教程。 / Khóa học HTML, CSS, JavaScript có hệ thống." },
  { id: 5, name: "web.dev Learn", category: "web", url: "https://web.dev/learn", tags: ["html", "css"],
    description: "Google 出品的现代网页开发课程。 / Khóa học phát triển web hiện đại của Google." },
  { id: 6, name: "The Modern JavaScript Tutorial", category: "programming", url: "https://javascript.info/", tags: ["javascript"],
    description: "由浅入深的 JavaScript 教程。 / Hướng dẫn JavaScript từ dễ đến khó." },
  { id: 7, name: "Node.js Learn", category: "programming", url: "https://nodejs.org/en/learn", tags: ["javascript", "nodejs"],
    description: "Node.js 官方入门教程。 / Hướng dẫn nhập môn Node.js chính thức." },
  { id: 8, name: "The Python Tutorial", category: "programming", url: "https://docs.python.org/3/tutorial/", tags: ["python"],
    description: "Python 官方教程。 / Hướng dẫn Python chính thức." },
];
