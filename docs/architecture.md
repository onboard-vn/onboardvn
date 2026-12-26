# Kiến trúc

## Sơ đồ monorepo

```
┌──────────────────────┐   HTTP (fetch, cookie)  ┌─────────────┐      SQL      ┌────────────┐
│  apps/mobile (Expo)  │ ──────────────────────▶ │  apps/api   │ ────────────▶ │  Postgres  │
│  web build tĩnh = cả │                         │    Hono     │               │ (Drizzle)  │
│  website, iOS, Andr. │ ◀────────────────────── │   (:8787)   │ ◀──────────── │            │
└──────────────────────┘                         └─────────────┘               └────────────┘
            │                                           │
            └──────── packages/shared (zod schema, types, scoring) ─┘
                                    │
                         packages/config (tsconfig, eslint)
```

Từ 2026-10-02 website là bản web của `apps/mobile` (Caddy phục vụ file tĩnh ở `/`). `apps/web` (Next.js) không còn được deploy, code giữ lại tới khi owner xoá.

## Hôm nay chơi gì? (`/suggest`)

- `GET /api/suggest` trả "chồng bài" tối đa 150 game đã xáo, mỗi game kèm độ hiếm (5 bậc theo số quán có game, game nặng tăng 1 bậc) và `cafeCount`.
- Nguồn: `shelf`, `wishlist` (cần đăng nhập), `cafe` (`cafeId`), `province`/`city` (`provinceCode`), `club` (`clubId`, phải là thành viên), `friends`, `all` (API còn giữ, UI không hiện).
- Quyền riêng tư: `club` chỉ tính tủ của thành viên bật `users.club_shelf_suggest` (mặc định bật); `friends` chỉ tính bạn có hồ sơ `public`/`friends`; `city` tính quán trong tỉnh + người dùng đặt `users.province_code` và hồ sơ `public`. Người chặn nhau (hai chiều) bị loại. Ba nguồn này trả `owners` (≤5, không gồm người gọi) + `ownerCount`.
- UI mặc định nguồn `city` và luôn có một tỉnh cụ thể (thứ tự chọn và lý do: [location-and-map](location-and-map/README.md)).
- Client tự rút 5 lá từ chồng, tráo/chia kiểu poker và lật bằng `Animated`; âm thanh qua Web Audio (chỉ web).

## Club, danh tính, ván chơi, đồng bộ club ngoài

- **Club** private (owner/admin/member), mã mời lưu hash; Kèo visibility `club` chỉ member hiện tại xem/ghi.
- **`identities`** (member | guest | external) là đơn vị ngồi bàn và chơi ván. Khách: tên gọi + năm sinh tuỳ chọn, gắn người mời; nhận hồ sơ qua link hoặc yêu cầu được người mời/admin duyệt → gộp vào user trong một transaction.
- **Quán ở giữa cho kèo** (`user_areas`, `meetup_origins`, `meetup_cafe_votes`): mỗi người có một vị trí theo thứ tự ưu tiên ghim cho kèo, khu vực trong hồ sơ, vị trí người tạo kèo nhập. Quán được xếp theo người phải đi xa nhất, rồi tới khoảng cách trung bình (`packages/shared/src/midpoint.ts`). Chi tiết và quy tắc riêng tư: [location-and-map/decisions.md](location-and-map/decisions.md).
- **Ván chơi** (`plays`, `play_players`, `play_events`): pin version score template, server luôn tính lại bằng engine `packages/shared/src/scoring`; sửa theo từng ô (op id idempotent, last-write-wins từng ô), đẩy thay đổi qua SSE `/api/plays/:id/stream`. Ván đã chốt chỉ chủ bàn sửa được điểm/kết quả, và request phải kèm `editFinal: true`; ván được đánh dấu `editedAfterFinal`. `GET /api/me/play-stats` tính từ các ván đã chốt mà người dùng có tham gia, chia năm theo giờ Việt Nam (`packages/shared/src/play-stats.ts`). Presence giữ trong RAM (một node).
- **Ván nhập từ nơi khác** (`imported_plays`, `bgg_play_syncs`): lấy từ file JSON của BG Stats hoặc ván công khai trên BGG, tách khỏi `plays` và chỉ dùng cho thống kê. Khoá duy nhất theo người dùng, nguồn và mã ván ở nguồn nên nhập lại không tạo ván trùng. Khi tính thống kê, ván cùng game và cùng ngày có ở nhiều nguồn chỉ tính một lần. Đồng bộ BGG chạy nền trong tiến trình API, client hỏi trạng thái qua `GET /api/me/play-imports`.
- **Đồng bộ club ngoài**: repo public chỉ có interface `ExternalClubSource` + sync service + CLI `sync:club`; adapter cụ thể là plugin private nạp qua `EXTERNAL_CLUB_PLUGIN`/`EXTERNAL_CLUB_BASE_URL`. Dữ liệu club/BGG thô ở `data/private/` (gitignore) và bảng `game_external_metadata` (không trả cho người chưa đăng nhập; bật bằng `SHOW_EXTERNAL_METADATA`).

## Vì sao Hono thay vì NestJS

Chọn **Hono** làm backend framework thay vì NestJS:

- Ít boilerplate hơn NestJS (không cần decorator/module/DI container cho một API quy mô vừa).
- `hono/client` cho typed RPC end-to-end: `apps/web` và `apps/mobile` (Expo) gọi API với type an toàn, không cần codegen riêng.
- Đánh đổi: mất DI container và cấu trúc module chuẩn hoá của NestJS — nhóm tự quản lý ranh giới module bằng convention (xem bên dưới) thay vì framework ép buộc.

## Layout module API (apps/api)

```
src/
  routes/    Hono route handlers — parse input, gọi service, format response
  service/   Business logic, không phụ thuộc HTTP
  repo/      Truy cập dữ liệu (Drizzle), không chứa business logic
```

Luồng gọi: `routes → service → repo`. Route không gọi thẳng repo; service không import Hono context.

## Tài khoản & email

- Better Auth (`apps/api/src/auth/better-auth.ts`): username/email + mật khẩu (bắt buộc xác minh email), mã OTP qua email, Google (tùy chọn).
- Mail qua `apps/api/src/lib/mailer/` (SMTP ở production, console ở dev/test); gửi nền để thời gian phản hồi sign-up/reset không lộ email đã đăng ký.
- Quy tắc hồ sơ ngoài plugin (display handle khớp username, BGG username unique không phân biệt hoa/thường, không tự đặt ảnh) ở `auth/profile-guard.ts`.
- Hồ sơ công khai `GET /api/users/:username` chỉ trả cột an toàn (không email).

## SEO & API công khai

- Frontend công khai Expo: API trả HTML ban đầu với metadata Open Graph/X Cards, canonical, JSON-LD và nội dung công khai; Caddy giữ asset tĩnh. `MOBILE_WEB_DIR` mount export; robots/sitemap được tạo lúc request, sitemap phân trang 1000 URL. Chuyển trang SPA đồng bộ metadata qua endpoint ẩn danh, không dùng session/invite code. Xem [deployment](deployment.md#seo-cho-frontend-expo-công-khai).
- Phần Next.js cũ vẫn có robots/sitemap/llms riêng nhưng không phải nguồn HTML của site Expo production.
- JSON-LD `Game` / `EntertainmentBusiness` trên trang chi tiết; `/developers` hướng dẫn API + dataset.
- `GET /api/openapi.json`: OpenAPI 3.0 cho route đọc công khai. Response ẩn danh có `Cache-Control: public` + `Vary: Cookie`.

## Secrets chỉ nằm ở API

Frontend (`apps/web`, `apps/mobile`) không bao giờ giữ API key của bên thứ ba. Mọi request tới dịch vụ ngoài đi qua `apps/api` làm proxy giữ secret:

- **GameUPC key** — dùng cho lookup/submit barcode ↔ game (xem [nguồn tham khảo](references.md#gameupc)).
- **BGG token proxy** — nếu tích hợp BoardGameGeek XML API v2 (cần Bearer token phía server, không public free-for-all nữa).

## Data provenance

Mọi bản ghi dữ liệu import từ nguồn ngoài (game, quán café...) cần các field:

| Field            | Ý nghĩa                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------ |
| `source_url`     | URL nguồn gốc của dữ liệu (BGG, GameUPC, do người dùng nhập...)                                        |
| `consent_status` | Trạng thái xin phép sử dụng (`granted`, `pending`, `public_info_only`; `pending` không hiện công khai) |
| `consent_note`   | Ghi chú ngữ cảnh xin phép (ai, khi nào, phạm vi)                                                       |

Mục tiêu: minh bạch nguồn gốc, tránh vi phạm bản quyền/điều khoản của nguồn dữ liệu bên thứ ba (xem `docs/references.md`).

## Admin units (tỉnh/xã)

Việt Nam chuyển sang mô hình **2 cấp** (tỉnh → xã/phường) từ 07/2025, bỏ cấp huyện. Schema admin units theo mô hình 2 cấp mới, nhưng giữ field `legacy_district` để:

- Truy vết dữ liệu cũ (địa chỉ quán café nhập trước 07/2025 có thể còn ghi theo quận/huyện cũ).
- Hỗ trợ tra cứu/hiển thị lịch sử khi cần đối chiếu địa chỉ cũ ↔ mới.

`legacy_district` là trường tham chiếu lịch sử, không dùng cho logic định tuyến/lọc hiện hành.
