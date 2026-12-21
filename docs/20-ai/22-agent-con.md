# Agent con (QĐ-76)

Trợ lý chính là đầu mối duy nhất của người dùng. Agent con làm việc lặp lại hoặc theo yêu cầu; trợ lý chính tạo, sửa, điều khiển và nắm tình hình của chúng, rồi báo lại.

## Dữ liệu

Bảng `tab_agent` (migration 0034, module `agent`): tên, nhiệm vụ (`instructions`, tối đa 4000 ký tự), nơi chạy, lịch, trạng thái `active`/`paused`, đoạn chat riêng (`conversation_id`), lần chạy kế (`next_run_at`), kết quả lần gần nhất (`last_status`, `last_summary`, `last_job_id`), số lần chạy. Tối đa 20 agent mỗi người.

Lịch: `manual` (chỉ chạy khi gọi), `daily` (giờ HH:MM theo múi giờ người dùng, các thứ trong tuần, rỗng là mọi ngày), `interval` (mỗi 1 tới 168 giờ).

## Nơi chạy

- `tro_ly`: một lượt chat của trợ lý trong đoạn chat *Agent: tên*, tin người dùng là `[Agent tên]` + nhiệm vụ. Dùng đủ công cụ app (thư, lịch, việc, web, kế hoạch). Việc cần duyệt vẫn ra thẻ. Tin trả lời bật thông báo.
- `vps`: một việc Claude Code trên VPS (QĐ-60, toàn quyền: sudo, docker), lệnh là nhiệm vụ đã duyệt, ghi chú kèm số lượt và kết quả lượt trước. Kết quả báo vào đoạn chat của agent. Lượt trước chưa xong thì bỏ lượt này. Chỉ chủ tài khoản.

## An toàn

Nhiệm vụ do trợ lý soạn, nên tạo, sửa, xóa agent qua chat luôn đi thẻ duyệt (thẻ agent VPS tô đỏ). Đã duyệt thì agent chạy theo lịch không hỏi lại (người dùng chọn toàn quyền như QĐ-60). Tạm dừng, bật lại, chạy ngay không cần duyệt.

## Công cụ chat

`list_agents` (tình hình agent và 5 việc Claude VPS gần nhất), `create_agent`, `update_agent`, `delete_agent` (thẻ duyệt), `control_agent` (`pause`, `resume`, `run_now`).

## Chạy nền

Job `run_due_agents` (khóa 7601) mỗi phút: dời lịch trước rồi mới chạy, nên lỗi không làm chạy lặp. Agent trợ lý chạy tuần tự trong worker.

## App

Màn `/agent` (mục *Agent* trong Các mục khác): thẻ mỗi agent với lịch, lần tới, kết quả gần nhất; nút Chạy ngay, Tạm dừng hoặc Bật lại, Đoạn chat, Xóa. API `GET /agents`, `PATCH /agents/{id}` (status), `POST /agents/{id}/run`, `DELETE /agents/{id}`.
