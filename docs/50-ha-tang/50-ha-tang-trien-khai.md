# Hạ tầng và triển khai

Ngày lập: 18/11/2026. Người giữ: agent hạ tầng. Trạng thái: bản 3, gọn hóa theo QĐ-27 và sửa theo `81-ra-cheo-lan-2.md`; cập nhật QĐ-29 (để Gamebar chạy), QĐ-31 (một bucket R2), QĐ-32 (build APK trên máy, GitHub không giữ secret), QĐ-33 (tên miền) và số đo VPS ngày 18/11.

Nguồn chuẩn (QĐ-25): tệp này là nguồn chuẩn cho **mạng, cổng, compose**. Biến môi trường và danh sách job theo `10-kien-truc-backend.md` (mục 3.6, 3.9); đường dẫn API và giới hạn theo `12-api.md`; bảng theo `11-co-so-du-lieu.md`.

Liên quan: [60-bao-mat-rieng-tu.md](../60-bao-mat/60-bao-mat-rieng-tu.md); [70-kiem-thu.md](../70-kiem-thu/70-kiem-thu.md).

## 1. Mục tiêu

- Chạy api, worker, db của troly trên VPS chung, không làm hỏng gymcanhan; không mở cổng web nào ra Internet, mọi lưu lượng qua Cloudflare Tunnel sẵn có.
- Thử trên VPS hiện tại (2 vCPU, 4 GB RAM). Chạy ổn thì người dùng mua VPS mạnh hơn và chuyển sang bằng bản sao lưu (mục 3.9).
- Build, ký, đăng APK ngay trên máy cá nhân bằng Docker (QĐ-32); GitHub Actions chỉ chạy bài kiểm.
- Deploy một lệnh, quay lui một lệnh, sao lưu trước mỗi lần chạy migration.

## 2. Phạm vi

Trong tệp: Phase 0, mạng và cổng, compose, tài nguyên, Cloudflare, CI, deploy, sao lưu, giám sát, môi trường phát triển, build APK trên máy, Gamebar, trang tĩnh. V3 (Claude CLI) chỉ ghi hướng.

Ngoài tệp: bảo mật ở `60`, kiểm thử ở `70`, mã backend ở `10`, cập nhật APK phía app ở `30-app-android.md`.

Thông tin VPS lấy từ tài liệu và script của gymcanhan và Gamebar, đọc ngày 18/11/2026. Agent không SSH, không chạy lệnh nào lên VPS; mọi lệnh trên VPS trong tệp này do người dùng chạy.

## 3. Thiết kế

### 3.1 VPS hiện tại và Phase 0

| Mục | Hiện trạng |
|---|---|
| Máy | Ubuntu 24.04, 2 vCPU, RAM 3,9 GB (còn dùng được 2,8 GB), swap 8 GB, ổ 22 GB còn 15 GB; tường lửa chỉ mở cổng 22 (đo 18/11) |
| `cloudflared` | Nằm trong compose của Gamebar (`/opt/gamebar`), `network_mode: host`; gymcanhan dùng chung |
| Gamebar | Container `core-game`, `127.0.0.1:8080`, dùng 51 MB. **Để chạy** (QĐ-29) |
| gymcanhan | Container `gymcanhan`, `127.0.0.1:8100`, dùng 40 MB; giữ nguyên |

**Phase 0, trước Phase 1 (V1.0, V1.1):**

| Bước | Việc | Ai |
|---|---|---|
| 1 | Kiểm VPS (xong 18/11: cổng 8200 trống, RAM và ổ đủ) | điều phối |
| 2 | Cloudflare: Public Hostname `assistant.baohuynh.io.vn` trỏ `http://localhost:8200` vào tunnel đang có (mục 3.5) | người dùng |
| 3 | R2: bucket `assistant` của tài khoản Gamebar, dùng chung mã R2 của Gamebar (QĐ-31, xong 18/11) | điều phối |
| 4 | Khóa Anthropic: dùng chung khóa của gym ở V1 (QĐ-32) | |
| 5 | Khóa ký APK: `bash scripts/make-keystore.sh` sinh vào `D:/giabao/troly-secrets/` (xong 18/11); người dùng chép hai bản dự phòng | agent hạ tầng, người dùng |

`.env` trên VPS do `scripts/vps-init-env.sh` tạo ở lần deploy đầu: sinh mới mật khẩu DB, `JWT_SECRET`, `TOKEN_ENCRYPTION_KEYS`; chép các dòng `R2_*` từ `/opt/gamebar/.env` rồi đặt `R2_BUCKET=assistant`; khóa Anthropic `scripts/deploy.sh` đọc từ `D:/giabao/keyapiclaude.txt` trên máy và gửi qua stdin của SSH (không in giá trị, không nằm trong lệnh).

Google Cloud (OAuth, Maps) để tới Phase 3 (V1.4).

### 3.2 Mạng và cổng

```
 Cloudflare ── tunnel ── cloudflared (của Gamebar, mạng host)
                            ├─ gym.baohuynh.io.vn    -> 127.0.0.1:8100  gymcanhan
                            ├─ game.baohuynh.io.vn   -> 127.0.0.1:8080  core-game
                            └─ assistant.baohuynh.io.vn  -> 127.0.0.1:8200  troly-api
 Dự án compose "troly" (/opt/troly)
   troly_edge (bridge): troly-api, troly-worker  -> ra Internet (Claude, Google, R2)
   troly_core (internal): troly-api, troly-worker, troly-db (không cổng)
```

| Luật | Cách làm |
|---|---|
| Thư mục | Chỉ ghi `/opt/troly`; không đụng `/opt/gamebar`, `/opt/gymcanhan` |
| Tên | Dự án compose `troly`; container `troly-api`, `troly-worker`, `troly-db`, `troly-migrate`; volume `troly-pgdata` |
| Cổng | Chỉ `127.0.0.1:8200` ra máy. 8080, 8100 là của app khác; DB không mở cổng |
| Dọn đĩa | Chỉ dọn ảnh nhãn `com.troly.image=1` và bộ đệm build cũ hơn 3 ngày; cấm `docker system prune -a`, `docker volume prune` |

Máy cá nhân: api 8200, Vite 5190, DB dev `127.0.0.1:55432`.

### 3.3 Docker Compose

| Tệp | Dùng ở | Nội dung |
|---|---|---|
| `docker-compose.yml` | VPS; nền ở máy cá nhân | db, api, worker, migrate |
| `docker-compose.dev.yml` | Máy cá nhân, ghép đè | Mã gắn volume, tự nạp lại, DB mở cổng, `web`, S3 giả (mục 3.10) |
| `infra/docker-compose.test.yml` | Máy cá nhân và CI, đứng riêng | `db-test` trên tmpfs, `test`, `web-test`, `android-test` (`70` mục 3.2) |

`backend/Dockerfile` ba đích: `base` (`python:3.12-slim`, phụ thuộc chạy thật, `postgresql-client-16` lấy từ apt.postgresql.org vì bản 17 của Debian ghi bản sao lưu mà máy chủ 16 không khôi phục được), `dev` (thêm pytest, ruff, watchfiles; mã gắn volume), `prod` (chép mã, user không phải root). Ảnh nền chốt cho mọi nơi: `postgres:16-alpine`, `python:3.12-slim`, `node:24-alpine`.

```yaml
name: troly

x-backend: &backend
  image: troly-backend:${TROLY_IMAGE_TAG:-latest}
  env_file: .env
  restart: unless-stopped
  stop_grace_period: 30s
  labels: { com.troly.image: "1" }
  logging: { driver: json-file, options: { max-size: "10m", max-file: "3" } }

services:
  db:
    image: postgres:16-alpine
    container_name: troly-db
    environment: { POSTGRES_DB: "${POSTGRES_DB}", POSTGRES_USER: "${POSTGRES_USER}", POSTGRES_PASSWORD: "${POSTGRES_PASSWORD}", TZ: UTC }
    command: postgres -c shared_buffers=128MB -c max_connections=30 -c log_min_duration_statement=1000
    volumes: [troly-pgdata:/var/lib/postgresql/data]
    networks: [troly_core]
    healthcheck: { test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER}"], interval: 10s, retries: 5 }
    deploy: { resources: { limits: { cpus: "0.75", memory: 512M } } }
    restart: unless-stopped

  migrate:
    <<: *backend
    container_name: troly-migrate
    command: ["alembic", "upgrade", "head"]
    restart: "no"
    networks: [troly_core]
    depends_on: { db: { condition: service_healthy } }
    profiles: ["migrate"]

  api:
    <<: *backend
    container_name: troly-api
    command: ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1",
              "--proxy-headers", "--forwarded-allow-ips", "*"]
    ports: ["${API_BIND:-127.0.0.1}:${API_PORT:-8200}:8000"]
    networks: [troly_core, troly_edge]
    depends_on: { db: { condition: service_healthy } }
    healthcheck: { test: ["CMD", "python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"], interval: 30s, retries: 3 }
    deploy: { resources: { limits: { cpus: "0.75", memory: 448M } } }

  worker:
    <<: *backend
    container_name: troly-worker
    command: ["python", "-m", "worker.main"]
    networks: [troly_core, troly_edge]
    depends_on: { db: { condition: service_healthy } }
    deploy: { resources: { limits: { cpus: "0.5", memory: 384M } } }

volumes: { troly-pgdata: {} }
networks: { troly_core: { internal: true }, troly_edge: {} }
```

- `--forwarded-allow-ips "*"` an toàn vì cổng chỉ nghe `127.0.0.1`; IP thật lấy từ `CF-Connecting-IP`.
- Một tiến trình uvicorn để bộ đếm giới hạn trong bộ nhớ đúng (`12` mục 3.7).
- Migration chạy bằng dịch vụ `migrate` lúc deploy, không tự chạy khi api khởi động.

### 3.4 Tài nguyên

Số đo 18/11 (`cloudflared` 19 MB, `core-game` 51 MB, `gymcanhan` 40 MB, máy còn 2,8 GB) cộng phần ước của troly:

| Thành phần | RAM | Trần |
|---|---|---|
| Hệ điều hành, Docker | phần đã dùng ngoài các container dưới | |
| `cloudflared`, `core-game`, `gymcanhan` | khoảng 110 MB (đo) | của app khác |
| troly-db | 150 tới 300 MB (ước) | 512 MB |
| troly-api | 150 tới 250 MB (ước) | 448 MB |
| troly-worker | 120 tới 200 MB (ước) | 384 MB |
| **Còn trống sau khi bật troly** | **khoảng 2 GB** | trần troly 1,34 GB |

Build ảnh với `nice -n 10`; `pg_dump` với `nice`, `ionice -c3`; nhật ký 3 x 10 MB mỗi container. Job `disk_check` cảnh báo khi ổ trống dưới 15 phần trăm, dưới 8 phần trăm thì dừng việc ghi nhiều. Ổ còn 15 GB: giữ 3 thẻ ảnh và dọn bộ đệm build sau mỗi lần deploy. Khi chuyển sang VPS mạnh hơn: dựng `/opt/troly` mới, khôi phục bản sao lưu mới nhất (mục 3.9), đổi Public Hostname; nới trần tài nguyên sau khi đo.

### 3.5 Cloudflare Tunnel

1. Public Hostname `assistant.baohuynh.io.vn` trỏ `http://localhost:8200` trong tunnel đang có; không tạo tunnel mới, không sửa compose Gamebar.
2. SSL/TLS chế độ Full, bật *Always Use HTTPS*.
3. Luật WAF: `/api/v1/auth/*` tối đa 20 yêu cầu mỗi 10 giây mỗi IP (`12` mục 3.7).
4. Chat dùng SSE (`12` mục 5.3): Cache Rules để *Bypass* cho `/api/*`; api gửi `X-Accel-Buffering: no` và ping 15 giây.
5. Đường công khai: `/api/health`, `/api/v1/auth/login`, `/api/v1/auth/refresh`, `/api/v1/google/oauth/callback`, `/api/v1/webhooks/google/*`, `/chinh-sach-rieng-tu`, `/tai-app`.
6. Không chặn webhook Google và trang OAuth bằng kiểm trình duyệt: tắt *Bot Fight Mode* cho tên miền con này hoặc thêm luật Skip cho hai đường đó.
7. Không cần `/.well-known/assetlinks.json`: app quay về bằng `troly://`.

Gamebar deploy lại có thể khởi động lại tunnel vài giây; app có hàng đợi gửi lại.

### 3.6 Biến môi trường

**Danh sách duy nhất ở `10-kien-truc-backend.md` mục 3.6**; tệp này không chép lại. `.env.example` ở gốc kho theo đúng bảng đó. Trên VPS: `/opt/troly/.env`, quyền 600, chủ root; đổi `.env` thì chạy `docker compose up -d` (`docker restart` không nạp lại). Máy cá nhân thêm `COMPOSE_FILE=docker-compose.yml;docker-compose.dev.yml` (Windows ngăn bằng dấu chấm phẩy).

Theo QĐ-27, các biến sau không còn: `BACKUP_AGE_RECIPIENT`, `RELEASE_PUBLISH_TOKEN_HASH`, `LOGIN_MAX_FAILS`, `LOGIN_LOCK_MINUTES`, `AUDIT_LOG_RETENTION_DAYS`, `DEV_RUNNER_TOKEN_HASH` (tới V3). `JWT_REFRESH_DAYS` = 365.

Quota Google Maps Platform (Phase 4, đặt trong Cloud Console > Quotas theo `41` mục 7.3): Compute Routes 30 mỗi ngày, Places 300 mỗi ngày, Route Matrix 300 phần tử mỗi ngày. Ngân sách chỉ cảnh báo, quota mới chặn.

### 3.7 GitHub Actions và đăng bản APK

GitHub Actions chỉ chạy bài kiểm, **không giữ secret nào** (QĐ-32).

| Workflow | Khi chạy | Việc |
|---|---|---|
| `backend-test.yml` | Đổi `backend/**`, `testdata/**`, tệp compose | Đúng lệnh như ở máy: `docker compose -f infra/docker-compose.test.yml run --rm test` chạy `ruff check`, `alembic upgrade head`, `pytest -m "not ai_eval"`; `pip-audit`; `docker build --target prod`; quét bí mật bằng `gitleaks` |
| `app-build.yml` | Đổi `app/**` | `npm ci`, `npm run check` (tsc, lint, Vitest, build) |
| `health-check.yml` | Lịch mỗi 2 giờ, chỉ khi biến kho `HEALTH_CHECK_ENABLED=true` | `curl https://assistant.baohuynh.io.vn/api/health`; hỏng thì GitHub gửi thư |

Bộ câu mẫu AI chạy ở máy: `docker compose -f infra/docker-compose.test.yml --profile ai run --rm test-ai` (cần `ANTHROPIC_API_KEY` trong môi trường).

**Đăng bản APK từ máy cá nhân:** `bash scripts/release-apk.sh X.Y.Z "ghi chú"`. Script chạy ảnh `troly-android-builder` (mục 3.11) với thư mục bí mật `D:/giabao/troly-secrets/` gắn chỉ đọc:

1. Chép `app/` ra thư mục làm việc trong container, `npm ci`, `npm run build`, `npx cap sync android`.
2. `gradlew testReleaseUnitTest assembleRelease`, ký bằng `troly-release.jks` (mật khẩu ở `keystore.env`); phiên bản truyền bằng `-PtrolyVersionCode`, `-PtrolyVersionName` (`versionCode` = `X*10000 + Y*100 + Z`).
3. `apksigner verify --print-certs`; dấu vân tay phải bằng `cert-sha256.txt`, lệch thì dừng.
4. Đẩy `releases/troly-X.Y.Z.apk` lên bucket `assistant`, ghi đè `releases/latest.json`: `{version_code, version_name, apk_key, sha256, size_bytes, min_supported_version_code, notes, published_at}`; giữ 10 APK mới nhất. Mã R2 đọc từ `D:/giabao/troly-secrets/r2.env`.

Máy chưa có `r2.env` thì build với `--no-upload`, chép APK lên VPS và chạy `scripts/vps-publish-apk.sh <tệp.apk> X.Y.Z "ghi chú"` trong `/opt/troly`: script đẩy APK và `latest.json` bằng mã R2 trong `.env` của troly (qua container worker), mã R2 không rời VPS. Bản phát hành chỉ build từ mã đã commit (script từ chối cây còn thay đổi). api đọc `latest.json` (đệm 5 phút) để trả `GET /api/v1/device/release` kèm URL ký sẵn 300 giây. App luôn hỏi trước khi cài (QĐ-18). Bản lỗi thì đăng bản mới có `versionCode` lớn hơn; ép cập nhật bằng `troly.minSupportedVersionCode` trong `app/package.json`.

### 3.8 Deploy và quay lui

GitHub Actions không SSH vào VPS. Người dùng chạy `bash scripts/deploy.sh` ở máy cá nhân (giống gym):

| Bước | Việc | Hỏng thì |
|---|---|---|
| 1 | Kiểm nhánh `main`, cây sạch, `backend-test` của commit đã xanh | Dừng |
| 2 | `git archive` (`docker-compose.yml`, `backend`, `infra`, `scripts`) qua SSH vào `/opt/troly` | Dừng |
| 3 | `nice -n 10 docker build --target prod -t troly-backend:<sha>` | Dừng, bản cũ vẫn chạy |
| 4 | Có migration mới thì sao lưu trước migration (mục 3.9) | Dừng |
| 5 | `TROLY_IMAGE_TAG=<sha> docker compose --profile migrate run --rm migrate` | Dừng, bản cũ vẫn chạy |
| 6 | Ghi `TROLY_IMAGE_TAG` vào `.env`, `docker compose up -d api worker`, chờ `/api/health` tối đa 60 giây | Quay lui |
| 7 | Ghi `releases.log`; giữ 3 thẻ ảnh; `docker builder prune -f --filter until=72h` | Chỉ cảnh báo |

Lần đầu: `scripts/vps-init-env.sh` tự tạo `/opt/troly/.env` (mục 3.1); thiếu giá trị nào thì script dừng và báo tên biến; tạo tài khoản bằng `docker compose run --rm api python -m app.cli create-owner` (`10` mục 3.17); kiểm `/api/health` trả `status: ok`.

Migration phải tương thích ngược với bản trước (thêm cột cho phép null, thêm bảng; đổi tên hay xóa cột làm hai lần deploy), nên **quay lui** chỉ cần `bash scripts/deploy.sh --rollback`: đặt lại thẻ ảnh trước và `up -d`. Hỏng dữ liệu thì khôi phục bản trước migration.

### 3.9 Sao lưu và khôi phục (QĐ-16, QĐ-27)

- Job `backup_database` (`10` mục 3.9), chủ nhật 02:00 giờ Việt Nam, chạy bù nếu lỡ giờ: `pg_dump --format=custom` (đã nén) đẩy thẳng lên `backups/weekly/` trong bucket `assistant`. **Không mã hóa bằng `age`**; bucket riêng tư, chỉ người có mã R2 của Gamebar đọc được. Token Google trong bản sao lưu vẫn là bản mã Fernet, khóa không nằm trong DB.
- Bản trước migration: `scripts/vps-deploy.sh` chạy `python -m worker.jobs.backup --reason predeploy --label <sha>` trong container worker, ra `backups/premigrate/<thời điểm>-<sha>.dump`. Nút *Sao lưu ngay* ra `backups/manual/`.
- Giữ tối đa 5 bản mọi loại; xóa bản không phải `weekly` cũ trước, không bao giờ xóa bản `weekly` mới nhất (bài kiểm `worker/tests/test_backup.py`).
- Ghi khóa R2, kích thước, `sha256`, số dòng các bảng chính vào `tab_job_run.detail`. Quá 8 ngày không có bản thành công thì báo đỏ ở màn Máy chủ.
- Nút *Sao lưu ngay* gọi `POST /api/v1/system/jobs/backup_database/run` (`12` mục 5.9), dùng trước việc lớn vì sao lưu tuần có thể mất tới 7 ngày dữ liệu.

**Khôi phục:** tải tệp `.dump` từ `backups/` rồi `scripts/restore-db.sh <tệp.dump> [--target drill|production]`. `drill` khôi phục vào container tạm rồi xóa; `production` hỏi gõ lại tên bản, dừng api và worker, sao lưu DB hiện tại thành bản `premigrate`, khôi phục, bật lại.

**Diễn tập** trên máy cá nhân bằng bộ compose dev: lần đầu ngay sau bản sao lưu đầu tiên của Phase 1, sau đó mỗi tháng. Đạt khi khôi phục được, `alembic current` đúng, số dòng khớp `detail`, đăng nhập xem được chi tiêu. Ghi vào `90-quan-ly/nhat-ky-viec.md`.

### 3.10 Môi trường phát triển (QĐ-14)

Máy cá nhân: Windows 11, Docker, Node 24; không cài Python, Postgres, Android SDK.

| Dịch vụ trong `docker-compose.dev.yml` | Khác bản chạy thật |
|---|---|
| `db` | Volume `troly-dev-pgdata`, cổng `127.0.0.1:55432` |
| `api` | Đích `dev`, gắn `./backend`, `uvicorn --reload`, `WATCHFILES_FORCE_POLLING=true` (mã trên ổ Windows) |
| `api`, `worker`, `migrate` | `STOCK_FEED_URL` mặc định `http://host.docker.internal:8790/api/ck/feed` (`.env` đặt thì theo `.env`), `extra_hosts: host.docker.internal:host-gateway` để gọi bot giả lập chạy trên máy (mục 3.16) |
| `worker` | Đích `dev`, chạy dưới `watchfiles` để tự khởi động lại |
| `web` | `node:24-alpine`, gắn `./app`, `node_modules` trong volume riêng, Vite cổng 5190, `usePolling` |
| `s3` | S3 giả (ví dụ `motoserver/moto`), mặc định ở máy cá nhân |

| Việc | Lệnh |
|---|---|
| Chạy cả bộ | `docker compose up -d --build` |
| Migration | `docker compose run --rm migrate` |
| Tạo migration | `docker compose run --rm api alembic revision --autogenerate -m "<mô tả>"` |
| Tạo tài khoản | `docker compose run --rm api python -m app.cli create-owner` |
| Bài kiểm một module | `docker compose -f infra/docker-compose.test.yml run --rm test pytest backend/app/modules/<x>` |
| Dừng | `docker compose down` (thêm `-v` để xóa DB dev) |

Thử app trên điện thoại với máy chủ ở máy cá nhân: tạm đặt `API_BIND=0.0.0.0` và mở cổng 8200 trên tường lửa Windows; đơn giản hơn là cho APK thử trỏ vào api trên VPS.

### 3.11 Build APK trên máy bằng Docker

Bản phát hành và bản thử đều build trên máy bằng ảnh tự viết `infra/android-builder/Dockerfile` (`eclipse-temurin:21-jdk`, Android command-line tools, Node 24, phiên bản ghim) dùng cho dịch vụ `android-test` (`./gradlew testDebugUnitTest`, `./gradlew assembleDebug`). Bản thử ký khóa debug cố định ở `D:/giabao/troly-secrets/android-debug/debug.keystore` (gắn vào `/root/.android`, ngoài kho) nên cài đè lên điện thoại không lỗi chữ ký; `applicationIdSuffix ".debug"`, cài song song bản chính. `adb` để ngoài container.

| | GitHub Actions | Docker trên máy |
|---|---|---|
| Mỗi vòng sửa Kotlin | 8 tới 12 phút | 1 tới 3 phút sau lần đầu |
| Ký phát hành | Có | Không, chỉ debug |
| Tốn | Phút CI | 4 tới 8 GB ổ máy |

### 3.12 Gamebar (QĐ-29)

Gamebar để chạy; QĐ-29 thay QĐ-24. Chỉ dừng khi VPS thật sự chật (RAM trống dưới 500 MB hoặc build ảnh troly bị hết bộ nhớ), và phải hỏi người dùng trước (QĐ-28). Khi đó **chỉ** `docker stop core-game`, giữ `cloudflared` vì gym và troly dùng chung tunnel; không chạy `docker compose down` hay `stop` trong `/opt/gamebar`. Mở lại bằng `docker start core-game`.

### 3.13 Trang tĩnh

api phục vụ hai trang HTML ngắn, công khai, ngoài `/api`:

| Đường | Nội dung |
|---|---|
| `/chinh-sach-rieng-tu` | Dữ liệu app thu, gửi tới đâu (Anthropic, Google, Cloudflare), giữ bao lâu (`60` mục 3.6); Google cần trang này cho màn đồng ý OAuth |
| `/tai-app` | Bản APK mới nhất (đọc `latest.json`), `sha256`, dấu vân tay chứng chỉ, nút tải (URL ký sẵn 300 giây), các bước cài trên Galaxy S25+: cho phép cài từ nguồn ngoài, *Cho phép cài đặt bị hạn chế*, *Ứng dụng không bao giờ ngủ*. Nguồn ngoài bị chặn thì cài bằng `adb` (QĐ-27) |

### 3.14 V3: Claude CLI

Để tới V3. Hướng đã chọn: container `troly-dev` trên VPS, không có quyền Docker, không vào mạng `troly_core`, đăng nhập bằng `CLAUDE_CODE_OAUTH_TOKEN` để ở tệp riêng ngoài `/opt/troly/.env`; chỉ chạy ban đêm; deploy sau khi người dùng bấm duyệt. Danh tính máy chạy và các đường `/dev/*` thiết kế lại lúc đó.

### 3.15 Dịch vụ `zalo-bridge` (QĐ-52)

Dịch vụ Node 24 riêng (thư mục `zalo-bridge/`), dùng `zca-js` **ghim bản 2.4.0** (thư viện không chính thức, mô phỏng Zalo Web trên tài khoản chính; người dùng chấp nhận rủi ro khóa tài khoản). Trong compose troly, **sau profile `zalo`** (deploy không dựng, không chạy; bật tay bằng `docker compose --profile zalo up -d --build zalo-bridge`, kèm `FEATURE_ZALO_BRIDGE=true` để api nhận `/internal/zalo/events`): nối `troly_core` (api gọi `http://zalo-bridge:3000`) và `troly_edge` (ra Zalo); **không mở cổng**; volume `troly-zalo-data:/data` giữ phiên đã mã hóa và hàng đợi sự kiện; trần 256 MB, 0,25 vCPU (lúc chờ dùng khoảng 28 MB). Compose chỉ đưa vào bridge các biến `ZALO_*` và `R2_ENDPOINT`, không đưa cả `.env`. Bài kiểm: `npm test` trong `zalo-bridge/` (zca-js giả), workflow `zalo-bridge-test.yml`. Mỗi tài khoản Zalo chỉ một listener chạy được: mở Zalo Web ở trình duyệt thì listener bị đá ra (bridge báo `kicked`, thử nối lại sau 10 phút).

**Biến** (trong `/opt/troly/.env`; lần deploy đầu sau QĐ-52 `scripts/vps-deploy.sh` tự sinh hai khóa): `ZALO_SESSION_KEY` (32 byte base64, mã hóa AES-256-GCM tệp phiên `/data/session.enc`), `ZALO_BRIDGE_TOKEN` (khóa nội bộ hai chiều), `ZALO_BRIDGE_URL` (api dùng, mặc định `http://zalo-bridge:3000`), `ZALO_EVENTS_URL` (mặc định `http://api:8000/api/v1/internal/zalo/events`), `ZALO_SEND_PER_MINUTE` (mặc định 20), `ZALO_ATTACHMENT_HOSTS` (máy chủ được tải tệp đính kèm khi gửi, mặc định endpoint R2).

**Hợp đồng HTTP** (mọi đường, trừ `/health`, cần `Authorization: Bearer <ZALO_BRIDGE_TOKEN>`; trả phong bì `{success, message, data}`, lỗi có `data.code`):

| Đường | Việc |
|---|---|
| `GET /health` | `{status, login_state, listener}`; không cần khóa, chỉ trong mạng nội bộ |
| `GET /login/status` | `{state, qr_png_base64?, qr_expires_at?, account?: {uid, name}}`; `state`: `logged_out`, `waiting_scan`, `scanned`, `logged_in`, `expired`, `kicked`, `error` |
| `POST /login/qr` | Bắt đầu đăng nhập QR, chờ có mã rồi trả `{state: waiting_scan, qr_png_base64, qr_expires_at}`; đã đăng nhập thì 409 `ALREADY_LOGGED_IN`. app hiện QR, người dùng quét bằng Zalo trên điện thoại, app hỏi `/login/status` mỗi 2 giây |
| `POST /logout` | Dừng listener, xóa phiên đã lưu; `state` về `logged_out` |
| `GET /conversations` | Bạn bè và nhóm: `items: [{thread_id, thread_type: user|group, name, avatar}]`. Zalo không có API hội thoại gần đây; danh sách gần đây do api tự dựng từ sự kiện |
| `GET /conversations/{thread_id}/messages?thread_type=group&count=50` | Lịch sử nhóm từ máy chủ Zalo (chỉ nhóm). Hội thoại một-một không có API lịch sử: api giữ lịch sử từ sự kiện; `POST /sync/old-messages {thread_type}` xin Zalo gửi lại tin cũ, tin về qua đường sự kiện như tin mới |
| `POST /messages` | `{thread_id, thread_type, text?, files?: [{url, name}], sticker?: {id, cate_id, type}, client_ref}` → `{msg_ids, cli_msg_ids, client_ref}`. zca-js không trả `cliMsgId` của tin gửi đi nên `cli_msg_ids` rỗng; api ghép bằng `msg_ids`, và sự kiện `message` có `is_self = true` của chính tin đó mang lại `client_ref` (tin mình gửi từ máy khác thì không có). `files[].url` phải là URL ký sẵn của R2; ảnh, video, tệp gửi dạng tệp đính kèm, tối đa 5 tệp. Trả lời có trích dẫn chưa làm. Giới hạn: `ZALO_SEND_PER_MINUTE` tin mỗi phút, giãn ngẫu nhiên 2 tới 5 giây, hàng chờ gửi tối đa 5; không gửi hàng loạt, không kết bạn, không vào nhóm |
| `POST /media/fetch` | `{url, name?}` của ảnh, video, tệp trong tin Zalo → nguyên byte, kèm `Content-Type`, `X-File-Name` và `Content-Disposition` (tên mã URL). Chỉ nhận máy chủ của Zalo (`*.zdn.vn`, `*.zadn.vn`, `*.zalo.me`, `*.zaloapp.com`), tối đa 50 MB. Link CDN của Zalo hết hạn sau một thời gian Zalo không công bố (thường vài giờ), nên api tải ngay khi nhận sự kiện |
| `GET /users/{uid}`, `GET /groups/{group_id}` | `{uid, name, avatar}`; `{group_id, name, avatar, member_count}` |

**Sự kiện bridge đẩy sang api**: `POST ZALO_EVENTS_URL` cùng khóa, thân `{events: [...]}`, mỗi lô tối đa 100 sự kiện và dưới 1 MB, trong lô xếp theo `ts` tăng dần. api trả lời như `/device/events`:

| api trả | bridge làm |
|---|---|
| 200 `{accepted, rejected: [{event_id, reason}]}` | Xong cả lô; sự kiện bị từ chối thì bỏ, ghi lý do vào nhật ký, không thử lại |
| 5xx, 429, mất kết nối | Thử lại cả lô, giãn từ 5 giây tới 5 phút; hàng đợi giữ trên `/data`, tối đa 5.000 sự kiện |
| 401 | Sai khóa: dừng gửi tới khi khởi động lại, ghi lỗi, giữ hàng đợi |
| 4xx khác | Lô hỏng: bỏ lô, ghi lỗi |

api bỏ trùng theo `event_id`, nên giữa các lần thử lại không cần thứ tự tuyệt đối. Sự kiện `message`:

```json
{"event_id": "msg:<msgId>", "kind": "message", "ts": "2026-11-25T03:00:00Z",
 "thread_id": "...", "thread_type": "user|group", "msg_id": "...", "cli_msg_id": "...",
 "thread_name": "Tên bạn hoặc tên nhóm|null", "from_uid": "...", "from_name": "...", "is_self": false,
 "client_ref": "chỉ có khi là tin api gửi qua bridge",
 "content": {"type": "text|image|video|sticker|file|link|voice|location|other", "text": "...",
             "media": {"url": "...", "thumb": "...", "name": "...", "size": 0},
             "link": {"url": "...", "title": "..."}, "sticker": {"id": 0, "cate_id": 0}},
 "quote": {"msg_id": "...", "text": "..."}, "mentions": [{"uid": "...", "pos": 0, "len": 0}]}
```

`kind` khác, đều mang `thread_id`, `thread_type`: `undo` (`msg_id`, `undo_msg_id`), `seen` (`msg_ids`, `seen_uids` với nhóm), `delivered` (`msg_ids`), `reaction` (`msg_id`, `icon`), `session` (`state`: `logged_in`, `kicked`, `logged_out`, `error`; không có hội thoại). `event_id` ổn định khi gửi lại: `msg:<msgId>`, `undo:<msgId>`, `seen:<thread>:<msgId>:<uids>`, `delivered:<thread>:<msgId>`, `reaction:<msgId>`, `session:<state>:<ts>`. `thread_name` lấy từ tên người gửi (tin một-một đến) hoặc tra Zalo rồi đệm 6 giờ; tra không được thì `null`. Nhật ký của bridge không ghi nội dung tin, chỉ loại sự kiện, mã hội thoại băm, độ dài.

**Mã lỗi** (`data.code`) api cần xử lý:

| HTTP | `code` | Khi nào |
|---|---|---|
| 401 | `UNAUTHORIZED` | Sai `ZALO_BRIDGE_TOKEN` |
| 409 | `NOT_LOGGED_IN` | Chưa đăng nhập hoặc đang bị đá ra (`kicked`) |
| 409 | `ALREADY_LOGGED_IN` | Gọi `/login/qr` khi đã đăng nhập |
| 429 | `RATE_LIMITED` | Quá hàng chờ gửi; kèm `data.retry_after` (giây) và đầu `Retry-After` |
| 404 | `THREAD_NOT_FOUND` | Không thấy người hoặc nhóm |
| 400 | `ATTACHMENT_HOST_NOT_ALLOWED` | URL tệp đính kèm hoặc media ngoài máy chủ được phép |
| 400 | `VALIDATION_ERROR`, `NOT_SUPPORTED` | Thân sai; xin lịch sử hội thoại một-một |
| 413 | `TOO_LARGE` | Tệp quá 50 MB |
| 502 | `ZALO_ERROR`, `DOWNLOAD_FAILED` | Zalo trả lỗi; không tải được tệp |

### 3.16 Chứng khoán: cổng số liệu của bot giả lập (QĐ-70)

Bot giả lập là dịch vụ riêng ở kho `botgiaolap` (ngoài kho này): chạy các bot giao dịch chứng khoán Việt Nam bằng tiền giả lập trên giá thật, mở cổng số liệu chỉ đọc `/api/ck/feed`. Trợ lý chỉ gọi cổng đó (`10-kien-truc-backend.md` mục 3.14); tính năng sau cờ `FEATURE_STOCK`, mặc định tắt.

**Máy cá nhân (đang chạy):** bot chạy trên máy ở cổng 8790; `docker-compose.dev.yml` đã đặt sẵn `STOCK_FEED_URL` nên chỉ cần `FEATURE_STOCK=true` trong `.env` rồi chạy migration `0030_stock`. Bot ở máy cá nhân không đặt khóa nên `STOCK_FEED_KEY` để trống. Giao diện chạy bằng dữ liệu giả (`app/src/mocks/stock-handlers.ts`): cờ `stock` bật mặc định, chọn cờ bằng `localStorage` `troly.mock.features` (ví dụ `gym,connectors,zalo_bridge,stock`).

**VPS: đã triển khai ngày 04/12/2026** (người dùng duyệt việc đặt thêm container lên VPS dùng chung):

| Mục | Đang chạy |
|---|---|
| Chạy | Thư mục `/opt/botgiaolap`, compose riêng của kho `botgiaolap` (tệp `docker-compose.vps.yml`, dự án `botgiaolap`), một container `botgiaolap`; chỉ chạy phần chứng khoán |
| Mạng | Gắn vào mạng ngoài `troly_troly_edge` (mạng `troly_edge` của dự án `troly`); **không mở cổng nào ra máy hay ra Internet**, không thêm đường nào vào Cloudflare Tunnel |
| Trợ lý gọi | `STOCK_FEED_URL=http://botgiaolap:8790/api/ck/feed` và `FEATURE_STOCK=true` trong `/opt/troly/.env`; trợ lý bản `ac15284` |
| Khóa | Một khóa dài ngẫu nhiên dùng chung: `BOT_FEED_KEY` trong `/opt/botgiaolap/.env` trùng `STOCK_FEED_KEY` trong `/opt/troly/.env`; thiếu `BOT_FEED_KEY` thì compose của bot không chạy |
| Tài nguyên | Giới hạn trong tệp compose của bot: 0,5 CPU, 512 MB RAM; log tối đa 3 tệp 10 MB |
| Bot hỏi Claude | Tệp `claude-cli.env` của bot **chưa có**, nên hai bot dùng Claude đang đứng chờ, các bot khác vẫn chạy. Chờ người dùng cấp đăng nhập Claude cho container bot |

Còn lại: phát hành app 1.2.0 (bản có màn Chứng khoán); phần thông báo tín hiệu không cần bản APK mới (`30-app-android.md`). Mốc canh giá (QĐ-72, migration `0031_stock_alert`, job `check_stock_alerts`) chưa có trên VPS, chờ commit và triển khai lần hai; không cần biến môi trường mới.

## 4. Dữ liệu cần

| Bảng | Việc |
|---|---|
| `tab_job_run` | Cột `detail` (jsonb) cho kết quả sao lưu |
| `tab_job_schedule` | `backup_database` chủ nhật 02:00; job `disk_check` mỗi 15 phút |
| `tab_app_release` | Không cần ở V1: nguồn bản phát hành là `releases/latest.json` trên R2 |

## 5. API hoặc giao tiếp

| Đường | Ghi chú |
|---|---|
| `GET /api/health` | `status`, `db`, `worker_lag_seconds`, `version`, `git_sha` |
| `GET /api/v1/system/status` | Thêm: sao lưu gần nhất, số bản đang giữ, ổ trống, chi phí AI tháng so với `AI_MONTHLY_USD`, số OTP bị chặn ở máy chủ |
| `POST /api/v1/system/jobs/backup_database/run` | Nút *Sao lưu ngay* |
| `GET /api/v1/device/release` | Đọc `latest.json` trên R2 |
| `GET /chinh-sach-rieng-tu`, `GET /tai-app` | Trang tĩnh, ngoài `/api` |

## 6. Kiểm thử

- CI: `docker compose config`, dựng ảnh `prod`, bài kiểm backend trong container (mục 3.7).
- Bài kiểm luật giữ 5 bản sao lưu: một tuần nhiều migration vẫn còn 1 bản tuần.
- `scripts/deploy.sh --dry-run` in các bước.
- Diễn tập khôi phục (mục 3.9).

## 7. Rủi ro

| Rủi ro | Giảm thiểu |
|---|---|
| Hết RAM khi build ảnh trên VPS 4 GB | Trần từng container; build `nice`; swap 8 GB; thiếu thật thì hỏi người dùng dừng `core-game` hoặc mua VPS mạnh hơn |
| Ổ 22 GB đầy | Giữ 3 thẻ ảnh, dọn bộ đệm 3 ngày, `disk_check`; sao lưu nằm trên R2 |
| Mất tới 7 ngày dữ liệu | Sao lưu trước migration; nút *Sao lưu ngay* |
| Lộ mã R2 (dùng chung với Gamebar) thì lộ bản sao lưu không mã hóa | Bucket riêng tư; token Google vẫn là bản mã; tách mã R2 riêng khi cần |
| Lệnh dọn Docker xóa nhầm volume app khác | Chỉ dọn theo nhãn và theo tuổi |

## 8. Cần agent khác

| Agent | Việc |
|---|---|
| agent kiến trúc | `10` mục 3.6: bỏ các biến nêu ở mục 3.6 của tệp này, `JWT_REFRESH_DAYS` = 365; `10` mục 3.9: job `disk_check`, sao lưu không mã hóa. `11`: bỏ `tab_app_release` ở V1. `12`: bỏ `POST /admin/releases`, `/admin/releases*`, `/device/web-bundle`, kiểu xác thực mã CI; thêm trường cho `/system/status` và hai trang tĩnh. `config.py` và 10 mục 3.6: một biến `R2_BUCKET=assistant` với tiền tố `files/`, `backups/`, `releases/` (QĐ-31) |
| agent app Android | `30`: bỏ gói giao diện tải riêng và khóa ký ECDSA (QĐ-27); đọc `ReleaseInfo` từ `/device/release`; nội dung trang `/tai-app`; dự án Android đọc phiên bản từ thuộc tính Gradle `trolyVersionCode`, `trolyVersionName` (mục 3.7) |
| điều phối | `02`: `docker-compose.dev.yml`, `infra/docker-compose.test.yml`, `infra/android-builder/`, `scripts/deploy.sh`, `scripts/restore-db.sh`, `.github/workflows/health-check.yml`, `scripts/release-apk.sh`, `scripts/make-keystore.sh`, `scripts/vps-init-env.sh`; ghi nhật ký việc khi báo agent Gamebar rằng troly dùng chung tunnel và mã R2 |

## 9. Đề xuất quyết định

| Đề xuất | Lý do |
|---|---|
| Đăng bản APK bằng `releases/latest.json` trên R2, api chỉ đọc; build, ký, đăng từ máy bằng `scripts/release-apk.sh` (QĐ-32) | Gọn nhất; GitHub không giữ secret |
| Thêm `health-check.yml` chạy 2 giờ một lần | Biết api chết mà không cần dịch vụ ngoài (C1 câu 32) |
| Biến môi trường chỉ liệt kê ở `10`; tệp này không chép | Hết lệch giữa hai bảng |
| Khi chuyển VPS mạnh hơn: khôi phục từ bản sao lưu, đổi Public Hostname | Cùng đường với diễn tập, không cần công cụ mới |
