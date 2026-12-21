# study-links · 学习资源导航站 / Danh mục tài liệu học tập

- 网站 / Website: https://study-links.hiha126.workers.dev
- 后端 / API: `src/index.js`
- 页面 / Giao diện: `public/index.html`

## 环境版本 / Phiên bản công cụ

| 工具 / Công cụ | 部署电脑 / Máy triển khai (Windows) | Claude 测试环境 / Môi trường thử của Claude (Linux) |
|---|---|---|
| Node.js | 26.15.1 | 22.23.5 |
| npm | 11.21.3 | 10.9.9 |
| Wrangler | 4.176.0 | 4.176.0 |
| Git | GitHub 网页提交 / commit trên web GitHub | 2.43.0 |

## 安装和运行 / Cài đặt và chạy

```
git clone https://github.com/hiha126/study-links.git
cd study-links
npm install
npm test
npx wrangler dev
```

## 部署 / Triển khai

```
npx wrangler login
npx wrangler deploy
```

## API

`GET /api/resources?q=git&category=tools`

- `q`：关键词，搜名称和简介，不分大小写，可不填 / từ khóa, tìm trong tên và mô tả, có thể bỏ trống
- `category`：`tools`、`web`、`programming`，可不填 / có thể bỏ trống
- 两个都填时必须同时符合 / Nếu có cả hai thì phải khớp cả hai

## 如何验证 Claude 的建议 / Cách kiểm chứng gợi ý của Claude

代码由 Claude 编写。不直接相信它，用自动测试和线上实测核对。
Mã do Claude viết. Không tin ngay mà đối chiếu bằng kiểm thử tự động và thử trên trang thật.

Claude 测试结果 / Kết quả Claude thử (21/12/2026):

| 检查 / Kiểm tra | 结果 / Kết quả |
|---|---|
| `npm test` | 7/7 |
| 不填条件 / Không lọc | 8 条 / 8 tài liệu |
| `git` + `tools` | 2 条 / 2 tài liệu |
| `git` + `web` | 没有结果 / Không có kết quả |
| `zzzz` + `tools` | 没有结果 / Không có kết quả |
| 网络请求 / Yêu cầu mạng | `/api/resources` 返回 / trả về 200 |
| v2 清空筛选 / Xóa bộ lọc | 恢复 8 条 / Hiện lại 8 tài liệu |

复测方法 / Cách tự thử lại：用无痕窗口打开网站，按 F12 → Network，重复上表各项，并点开每个链接。
Mở trang bằng cửa sổ ẩn danh, bấm F12 → Network, làm lại từng mục trong bảng và mở từng liên kết.
