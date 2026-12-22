# study-links · 企业内部知识库 / Kho kiến thức nội bộ

- 线上入口 / Website: https://study-links.hiha126.workers.dev
- 只用虚拟数据演示 / Chỉ dùng dữ liệu giả
- 代码由 Claude 编写 / Mã do Claude viết

## 角色 / Vai trò

| 角色 / Vai trò | 可以做 / Được làm |
|---|---|
| 管理员 / Quản trị viên | 管理部门、成员、分类；批准、驳回、下架、恢复；看历史、统计，导出 CSV / Quản lý phòng ban, thành viên, danh mục; duyệt, từ chối, gỡ, khôi phục; xem lịch sử, thống kê, xuất CSV |
| 编辑 / Biên tập viên | 创建、修改、删除自己的草稿并送审，不能发布 / Tạo, sửa, xóa bản nháp của mình và gửi duyệt, không tự phát hành |
| 员工 / Nhân viên | 阅读全员或本部门已发布资料，收藏 / Đọc tài liệu đã phát hành cho toàn công ty hoặc phòng mình, lưu yêu thích |

未登录者看不到任何资料。第一阶段的 8 条资源改为登录后全员可见。
Khách chưa đăng nhập không xem được tài liệu nào. 8 tài liệu giai đoạn 1 nay cần đăng nhập để xem.

## 方案 / Giải pháp

- Cloudflare Worker + Durable Object（内置 SQLite 数据库 / cơ sở dữ liệu SQLite có sẵn）。重新部署不会清空数据 / Triển khai lại không xóa dữ liệu.
- 原生 HTML/CSS/JS，没有前端框架 / HTML/CSS/JS thuần.
- 权限全部在服务器判断；没有权限的资料一律返回 404 / Mọi quyền đều kiểm tra ở máy chủ; tài liệu không có quyền luôn trả về 404.
- 密码只存加盐哈希（PBKDF2，10 万次）；连续输错会暂时锁定 / Mật khẩu chỉ lưu dạng băm có muối; nhập sai nhiều lần sẽ tạm khóa.

| 文件 / Tệp | 作用 / Vai trò |
|---|---|
| `src/store.js` | 数据表、权限、审批、版本、统计 / Bảng dữ liệu, quyền, xét duyệt, phiên bản, thống kê |
| `src/seed.js` | 两个部门、三个分类、原 8 条资源 / Hai phòng, ba danh mục, 8 tài liệu cũ |
| `public/` | 页面 / Giao diện |
| `scripts/acceptance.mjs` | 验收标准检查 / Kiểm tra tiêu chí nghiệm thu |

## 规则 / Quy tắc

- 送审后的版本不再改动；修改会另建新版本，旧版一直保留 / Bản đã gửi không sửa được; mỗi lần sửa tạo phiên bản mới, bản cũ luôn được giữ.
- 修订待审期间员工看旧版，批准后替换 / Trong lúc chờ duyệt nhân viên thấy bản cũ, duyệt xong mới thay.
- 每次打开详情计一次，刷新也算；列表不计。独立读者按所选日期范围去重 / Mỗi lần mở chi tiết (kể cả tải lại) tính một lượt; danh sách không tính. Người đọc được tính duy nhất trong khoảng ngày đã chọn.
- 管理员和编辑打开详情也计入 / Quản trị viên và biên tập viên mở chi tiết cũng được tính.
- 日期按越南时间；部门按阅读当时所在部门 / Ngày theo giờ Việt Nam; phòng ban tính tại thời điểm đọc.

## 安装、运行、测试 / Cài đặt, chạy, kiểm thử

需要 Node.js 22 或更高 / Cần Node.js 22 trở lên.

```
npm install
npm test
```

`npm test` 会启动本地服务，检查 4 条验收标准和越权、并发状态、密码、CSV 等边界情况。
`npm test` tự chạy máy chủ cục bộ, kiểm tra 4 tiêu chí nghiệm thu và các trường hợp biên.

## 部署 / Triển khai

```
node scripts/accounts.mjs private
npx wrangler login
npx wrangler deploy --secrets-file private/secrets.json
```

`private/` 里有演示账号密码，已被 Git 忽略，不要公开。之后更新只需 `npx wrangler deploy`。
Thư mục `private/` chứa mật khẩu demo, đã được Git bỏ qua, không công khai. Các lần cập nhật sau chỉ cần `npx wrangler deploy`.

线上验收 / Kiểm tra trên trang thật:

```
node scripts/acceptance.mjs before https://study-links.hiha126.workers.dev private
npx wrangler deploy
node scripts/acceptance.mjs after https://study-links.hiha126.workers.dev private
```

第二步部署前请先改 `wrangler.jsonc` 里的 `APP_VERSION` / Trước bước 2, đổi `APP_VERSION` trong `wrangler.jsonc`.

## 私下验收 / Nghiệm thu riêng

演示账号 / Tài khoản demo: `admin`、`editor.a`、`staff.a`、`staff.b`。密码由提交人私下发送，不写在仓库或评论里。验收后请在页面修改密码或停用账号。
Mật khẩu do người nộp gửi riêng, không ghi trong kho mã hay bình luận. Nghiệm thu xong hãy đổi mật khẩu hoặc khóa tài khoản.
