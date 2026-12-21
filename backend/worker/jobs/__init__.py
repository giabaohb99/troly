"""Danh sách job duy nhất của worker (10 mục 3.9). Số khóa tư vấn cố định, không đổi khi đã chạy thật."""

from datetime import timedelta

from app.core.config import get_settings
from app.core.scheduler import DailyAt, Every, Job


def build_jobs() -> list[Job]:
    from app.integrations.google import jobs as google_jobs
    from app.modules.chat import jobs as chat_jobs
    from app.modules.file import jobs as file_jobs
    from app.registry import _import_if_exists, feature_enabled
    from worker.jobs import backup, cleanup, device_events, disk, queue

    s = get_settings()
    queue.HANDLERS["google_initial_sync"] = google_jobs.run_initial_sync
    # Module trip (4-01) có jobs.py thì nhận việc nền nhập, đánh giá lịch trình và lấy tọa độ
    # OpenStreetMap (Nominatim 1 yêu cầu mỗi giây nên không chạy trong lượt chat).
    trip_jobs = _import_if_exists("app.modules.trip.jobs")
    if trip_jobs is not None:
        queue.HANDLERS["trip_import"] = trip_jobs.run_import
        queue.HANDLERS["trip_evaluate"] = trip_jobs.run_evaluate
        queue.HANDLERS["trip_geocode"] = trip_jobs.run_geocode

    # Kho sách (QĐ-65): đọc chữ từng trang, gợi ý thông tin, tóm tắt cả sách.
    book_jobs = _import_if_exists("app.modules.book.jobs")
    if book_jobs is not None:
        queue.HANDLERS["book_process"] = book_jobs.run_process
        queue.HANDLERS["book_summary"] = book_jobs.run_summary
        queue.HANDLERS["book_digest"] = book_jobs.run_digest

    zalo_jobs = None
    if feature_enabled("zalo"):  # QĐ-52 sau cờ FEATURE_ZALO_BRIDGE
        from app.modules.zalo import jobs as zalo_jobs

    def extract_unless_disk_full() -> int:
        return 0 if disk.heavy_jobs_paused() else file_jobs.extract_file_text()

    def sync_gmail_unless_disk_full() -> int:
        return 0 if disk.heavy_jobs_paused() else google_jobs.sync_due_gmail()

    jobs = [
        Job("run_queued_jobs", 7001, None, queue.run_queued_jobs),
        Job("extract_file_text", 7002, None, extract_unless_disk_full),
        Job("process_device_events", 7003, None, device_events.process_device_events),
        Job("push_google_outbox", 7004, None, google_jobs.push_outbox),
        # Hai job đồng bộ tự xét next_sync_at nên chạy mỗi vòng; nút Đồng bộ ngay đặt về bây giờ.
        Job("sync_google_calendar", 7005, None, google_jobs.sync_due_calendars),
        Job("pull_google_tasks_status", 7302, None, google_jobs.pull_due_tasks),
        # Gmail hộp Chính (QĐ-43): tự xét next_sync_at, quét 5 phút một lần.
        Job("sync_gmail", 7006, None, sync_gmail_unless_disk_full),
        Job("renew_google_watch", 7301, DailyAt(3, 0), google_jobs.renew_watches),
        # QĐ-51: tóm phiên ngủ quá 6 giờ hoặc quá dài (không còn tóm theo ngày lúc 04:05); giữ khóa 7101.
        Job(
            "summarize_idle_conversations",
            7101,
            Every(timedelta(hours=1)),
            chat_jobs.summarize_idle_conversations,
        ),
        Job("expire_pending_actions", 7102, Every(timedelta(minutes=5)), chat_jobs.expire_pending_actions),
        Job(
            "backup_database",
            7201,
            DailyAt(s.backup_hour, s.backup_minute, weekday=s.backup_weekday),
            backup.backup_database,
        ),
        Job("cleanup_old_data", 7202, DailyAt(3, 30), cleanup.cleanup_old_data),
        Job("disk_check", 7203, Every(timedelta(minutes=15)), disk.disk_check, run_on_start=True),
        Job("recover_stuck_items", 7204, Every(timedelta(minutes=5)), queue.recover_stuck_items),
    ]
    # Kế hoạch (QĐ-75): bản tin sáng vào phiên Kế hoạch, không gọi AI.
    from app.modules.plan import jobs as plan_jobs

    jobs.append(Job("plan_morning_brief", 7501, DailyAt(6, 30), plan_jobs.send_morning_briefs))
    # Agent con (QĐ-76): mỗi phút xét agent tới giờ chạy.
    from app.modules.agent import jobs as agent_jobs

    jobs.append(Job("run_due_agents", 7601, Every(timedelta(minutes=1)), agent_jobs.run_due_agents))
    if zalo_jobs is not None:
        # Ảnh, video, tệp của tin Zalo về R2 ngay (link CDN Zalo hết hạn sau vài giờ).
        jobs.append(Job("fetch_zalo_media", 7009, None, zalo_jobs.fetch_media_due))
        jobs.append(Job("watch_zalo_listener", 7010, Every(timedelta(minutes=10)), zalo_jobs.watch_listener))
    if feature_enabled("stock"):  # sau cờ FEATURE_STOCK
        from app.modules.stock import jobs as stock_jobs

        # Lệnh mới của bot chứng khoán giả lập thành tín hiệu, báo vào chat; tín hiệu quá 5 ngày thì hết hạn.
        jobs.append(
            Job("poll_stock_signals", 7401, Every(timedelta(minutes=2)), stock_jobs.poll_stock_signals)
        )
        # Mốc canh giá người dùng đặt (dừng lỗ, chốt lời, bám đỉnh): giá chạm mốc thì báo vào chat.
        jobs.append(
            Job("check_stock_alerts", 7402, Every(timedelta(minutes=2)), stock_jobs.check_stock_alerts)
        )
    return jobs
