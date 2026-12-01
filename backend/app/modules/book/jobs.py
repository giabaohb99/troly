"""Việc nền của kho sách (QĐ-65), đăng ký vào hàng đợi tab_job_queue ở worker/jobs/__init__.py."""

from app.modules.book import service


def run_process(session, job) -> dict:
    return service.process_book(session, int(job.payload["book_id"]), job.payload.get("next_page"))


def run_summary(session, job) -> dict:
    return service.summarize_book(session, int(job.payload["book_id"]), job.user_id)
