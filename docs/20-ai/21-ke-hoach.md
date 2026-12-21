# Kế hoạch (QĐ-75)

Kế hoạch dài hạn theo kiểu dự án: mỗi kế hoạch có các mốc, mỗi mốc có các việc. Người dùng chủ yếu làm qua chat: trợ lý lập kế hoạch, đánh dấu xong, báo tiến độ. App chỉ có một màn gọn để nhìn tổng thể. Kế hoạch đầu tiên: tiếng Anh B1 (đầu vào thạc sĩ ĐH Cần Thơ).

## Dữ liệu (module `plan`, migration 0033)

| Bảng | Cột chính | Ghi chú |
|---|---|---|
| `tab_plan` | `title`, `goal`, `due_date`, `status` (`active`, `paused`, `done`, `archived`) | Một người nhiều kế hoạch |
| `tab_plan_milestone` | `plan_id`, `title`, `note`, `target_date`, `status` (`todo`, `doing`, `done`), `position`, `done_at` | Mốc theo thứ tự `position` |
| `tab_plan_item` | `plan_id`, `milestone_id`, `title`, `note`, `url`, `due_date`, `status` (`todo`, `doing`, `done`), `position`, `done_at` | Việc của mốc; `url` cho tài liệu, đề ôn |

- Việc của kế hoạch nằm ở bảng riêng, không dùng `tab_task`: không đẩy sang Google Tasks, module `task` không phải sửa. Việc hằng ngày vẫn ở `tab_task`, đồng bộ Google như cũ.
- Xóa kế hoạch, mốc thì xóa luôn các con (khóa ngoại `ON DELETE CASCADE`).

## Tiến độ và trạng thái mốc

- Đơn vị tính: mỗi việc là một đơn vị; mốc chưa có việc thì chính mốc là một đơn vị. Phần trăm kế hoạch = đơn vị xong / tổng đơn vị.
- Mốc xong khi người dùng đánh dấu, hoặc tự xong khi mọi việc của nó xong.
- Sức khỏe mốc chưa xong: `tre` khi đã qua `target_date`; `nguy_co` khi còn từ 3 ngày trở xuống mà mốc chưa xong quá 70%; còn lại `dung_han`. Mốc không có ngày đích thì không xét.
- Mốc hiện tại là mốc chưa xong đầu tiên theo `position`.

## Công cụ chat (nhóm `plan`)

`list_plans`, `view_plan`, `create_plan` (tạo cả mốc và việc trong một lần gọi), `update_plan`, `save_milestone`, `save_plan_item`, `remove_plan_entry`. Kết quả công cụ có sẵn phần trăm, mốc hiện tại, sức khỏe, việc tiếp theo để trợ lý báo đủ ý mà không phải tự tính.

Báo cáo tiến độ: đủ thông tin (mốc hiện tại, đúng hạn hay trễ và trễ bao nhiêu, đã xong gì, việc tiếp theo), viết như báo cáo bình thường, không cắt cụt.

## API

`GET/POST /plans`, `GET/PATCH/DELETE /plans/{id}`, `POST /plans/{id}/milestones`, `PATCH/DELETE /plan-milestones/{id}`, `POST /plan-milestones/{id}/items`, `PATCH/DELETE /plan-items/{id}`. Phong bì `{success, message, data}` như mọi API.

## App

Màn `/ke-hoach`: danh sách kế hoạch, mỗi cái có thanh phần trăm và mốc hiện tại; bấm vào thì thấy các mốc (ngày đích, sức khỏe, phần trăm), mỗi mốc có các việc bấm để đánh dấu xong. Không có biểu đồ Gantt. Mục *Kế hoạch* nằm trong menu.

## Báo cáo chủ động

Job `plan_morning_brief` 06:30 giờ Việt Nam mỗi ngày, khóa 7501, không gọi AI: với mỗi người có kế hoạch đang chạy, gửi vào phiên chat *Kế hoạch* (dùng `chat.open_report_conversation` và `chat.post_report`, có thông báo) một bản tin: việc tới hạn hôm nay và quá hạn, mốc tới hạn trong 7 ngày, mốc trễ hoặc có nguy cơ trễ. Không có gì để báo thì không gửi. Id phiên lưu ở cài đặt `plan.report_conversation_id`.

## Bước sau: agent con chạy nền

Trợ lý chính vẫn là đầu mối duy nhất (QĐ-57). Agent con chỉ chạy nền theo lịch hoặc khi trợ lý giao, không chen vào lượt chat (độ trễ). Ví dụ: tối chủ nhật rà kế hoạch và đề xuất dời mốc; tìm tài liệu ôn từ nguồn chính thức miễn phí (Cambridge B1 Preliminary, đề minh họa VSTEP), chỉ lưu đường dẫn; ra đề đúng dạng B1 và chấm. Trợ lý chính nắm trạng thái các việc giao và báo lại kết quả. Nền có sẵn: Claude worker trên VPS (QĐ-60).
