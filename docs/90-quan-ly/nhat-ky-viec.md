# Nhật ký việc

Mỗi mục ghi một việc đã xong, viết cho người không đọc mã cũng hiểu. Mới nhất ở trên.

## 04/12/2026

- Viết xong tính năng **Chứng khoán** (QĐ-70, QĐ-71). Trợ lý đọc số liệu của bot giả lập (các bot giao dịch chứng khoán Việt Nam bằng tiền giả lập trên giá thật) qua một cổng chỉ đọc có khóa; mỗi lệnh của bot thành một tín hiệu, tín hiệu của các bot được chọn báo vào phiên chat *Chứng khoán* kèm nút *Đã làm theo*, *Bỏ qua*, *Hỏi thêm*; có sổ danh mục thật do người dùng tự ghi sau khi tự đặt lệnh trên app công ty chứng khoán, trợ lý tính giá vốn, tiền mặt, lời lỗ. App thêm màn Chứng khoán (Tín hiệu, Bảng giá, Danh mục, Bot) và màn một mã có biểu đồ nến; hỏi trong chat được về thị trường, một mã, tín hiệu, danh mục. Trợ lý không đặt lệnh, không nối tài khoản chứng khoán, không khuyên mua bán; chỉ chủ tài khoản thấy.
- Đã kiểm: bài kiểm backend của phần chứng khoán và phần gọi cổng số liệu đạt; `npm run check` của app đạt; chạy thử cả chuỗi ở máy cá nhân (bot giả lập, máy chủ trợ lý, ghi sổ danh mục).
- Còn lại: chưa commit; chưa triển khai lên VPS (chờ người dùng duyệt việc đặt thêm container bot giả lập lên VPS dùng chung, `50-ha-tang-trien-khai.md` mục 3.16); chưa cài bản app mới lên điện thoại. Tính năng đang tắt mặc định sau cờ `FEATURE_STOCK`.

## 18/11/2026

- Thử thật trên S25+: kết nối Google thành công (5 quyền, webhook Calendar tới 25/11, danh sách Tasks *Trợ lý*), kéo về sự kiện có sẵn; nhắn trợ lý *thêm lịch 9h sáng mai họp nhóm* thì sự kiện lên Google Calendar (outbox `done`). Chat, Hộp tin, Lịch, Chi tiêu, Báo cáo, Lịch trình đều chạy trên máy thật. Lỗi tìm thấy: bản thử hiện dải cập nhật của bản chính thức, chi phí AI làm tròn 0,00, tin Zalo cũ chưa bóc tách lại, khóa ký debug đổi mỗi lần build (đã sửa).

- Thử thật trên Galaxy S25+: thông báo MoMo *Nhận tiền* tự thành khoản thu 35.000 đ; tin Zalo, Telegram vào hộp tin. Sửa lỗi worker (kết nối LISTEN autocommit lọt vào pool làm `begin_nested` lỗi trên VPS, bài kiểm cũ không bắt được). Deploy 7d8ab23. Phase 4 phần mã xong (lịch trình bóc tách thật tệp Phước Hải – Trà Vinh: 3 ngày, 31 điểm), còn chờ khóa Maps để chạy tìm địa điểm và thời gian chạy thật.

- **Xong Phase 1 (v0.1).** Chat với Claude thật (Haiku cho việc thường, Sonnet cho research có nguồn), ghi và hỏi chi tiêu qua chat, tìm toàn văn, hồ sơ lõi. Chạy trên VPS ở `assistant.baohuynh.io.vn` (bản 721480a), game và gym không ảnh hưởng. Sao lưu thật lên R2 bằng `pg_dump` 16. APK 1.0.0 đã đăng lên R2, trang `/tai-app` có bản. 267 bài kiểm backend xanh. Lỗi chỉ lộ khi chạy thật đã sửa: tin hệ thống sai chỗ, quá nhiều tham số kiểu hợp, mã quốc gia VN của tìm web, tìm web không trả nguồn, `pg_dump` 17 không khôi phục được vào Postgres 16.

- Vòng 3 gọn hóa xong (QĐ-27, QĐ-28): một người dùng, bỏ khóa vân tay, chia model Haiku, Sonnet, Opus, tìm toàn văn thay RAG, tự quyết kỹ thuật. Tài liệu từ khoảng 8.600 dòng còn khoảng 4.650 dòng (chưa tính báo cáo rà soát). Lập bảng việc chung, lộ trình theo phase. Bỏ báo cáo tổng hợp cũ vì đã lỗi thời; bức tranh chung xem `01-thiet-ke-tong-the.md`.

- Năm agent nộp bản 2 sau rà chéo lần 1; đã commit. Rà chéo lần 2: 61 trên 86 chỗ vênh cũ đã khớp, còn 43 chỗ (5 nặng). Viết báo cáo tổng hợp toàn bộ tài liệu (`03-bao-cao-tong-hop.md`).

- Chia thư mục `docs/` thành thư mục con theo mảng (00 tổng quan, 10 backend, 20 AI, 30 app, 40 Google, 50 hạ tầng, 60 bảo mật, 70 kiểm thử, 80 rà soát, 90 quản lý). Tên tệp giữ nguyên, liên kết giữa các tài liệu đã sửa theo đường dẫn mới.
- Năm agent nộp bản 1 của 11 tài liệu kỹ thuật. Rà chéo lần 1 tìm ra 86 chỗ vênh và 34 câu hỏi mở.

- Dựng thư mục `docs/` làm nơi chứa mọi tài liệu. Viết kế hoạch tổng (lộ trình V1.0 tới V3, tích hợp Google đầy đủ, cách chia việc cho 5 agent), cấu trúc mã nguồn, sổ quyết định. Chuyển bản thiết kế tổng thể vào `docs/00-tong-quan/01-thiet-ke-tong-the.md`.
- Viết bản thiết kế tổng thể đầu tiên và đẩy lên kho.
