"""Việc nền của kho sách (QĐ-65), đăng ký vào hàng đợi tab_job_queue ở worker/jobs/__init__.py."""

from app.modules.book import service


def run_process(session, job) -> dict:
    payload = job.payload
    return service.process_book(
        session, int(payload["book_id"]), payload.get("next_page"), keep_meta=bool(payload.get("keep_meta"))
    )


def run_summary(session, job) -> dict:
    return service.summarize_book(session, int(job.payload["book_id"]), job.user_id)


def run_digest(session, job) -> dict:
    from app.modules.book import digest

    return digest.run_stage(session, int(job.payload["book_id"]), job.payload.get("stage", "notes"))
