"""Công cụ AI quản lý tài khoản người nhà (QĐ-62), chỉ chủ có (nhóm account trong OWNER_ONLY_GROUPS).

Mật khẩu tạm không bao giờ nằm trong kết quả gửi cho Claude hay trong tin nhắn: công cụ chỉ trả thẻ mở màn Tài khoản,
chủ bấm Hiện mật khẩu tạm ở đó.
"""

from pydantic import BaseModel, ConfigDict, Field

from app.ai import actions as act
from app.ai.schemas import ToolContext, ToolOutput, ToolSpec
from app.core import accounts


class CreateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ten: str = Field(description="Tên người dùng, ví dụ Mẹ, Bé Na, chị Hai")
    ten_dang_nhap: str = Field(
        description=(
            "Tên đăng nhập 3 tới 30 ký tự, chữ thường không dấu, số, dấu chấm, gạch dưới (ví dụ me, bena, chi.hai). "
            "Người dùng không nói thì tự đặt từ tên, bỏ dấu, viết liền"
        )
    )
    email: str | None = Field(description="Email nếu người dùng nói rõ; không có thì null, không tự bịa")


class ListInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FindInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tai_khoan: str = Field(description="Tên đăng nhập, email hoặc tên người dùng")


class LockInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tai_khoan: str = Field(description="Tên đăng nhập, email hoặc tên người dùng")
    khoa: bool = Field(description="true = khóa và đăng xuất mọi máy; false = mở khóa")


def _iso(value) -> str | None:
    return value.isoformat() if value else None


def _brief(a: dict) -> dict:
    return {
        "id": a["id"],
        "ten": a["name"],
        "ten_dang_nhap": a["username"],
        "email": a["email"],
        "vai": "chủ" if a["role"] == accounts.OWNER else "người nhà",
        "bi_khoa": a["disabled"],
        "chua_doi_mat_khau_tam": a["must_change_password"],
        "lan_dang_nhap_cuoi": _iso(a["last_login_at"]),
        "may_dang_dung": [
            {"may": s["label"], "dung_lan_cuoi": _iso(s["last_used_at"])} for s in a["sessions"]
        ],
    }


def _accounts_card(label: str, account_id: int | None = None) -> dict:
    return act.open_screen(label, "settings_accounts", {"account_id": account_id} if account_id else None)


def run_create(ctx: ToolContext, data: CreateInput) -> ToolOutput:
    account, _password = accounts.create_member(
        ctx.session, ctx.user.user_id, data.ten, data.ten_dang_nhap, data.email, ctx.user.timezone
    )
    return ToolOutput(
        result={
            "tai_khoan": _brief(account),
            "ghi_chu": (
                "Đã tạo tài khoản người nhà. Mật khẩu tạm chỉ hiện trên màn Tài khoản (thẻ bên dưới), không có trong "
                "kết quả này; đừng đoán hay đọc mật khẩu. Người kia đăng nhập bằng tên đăng nhập và mật khẩu tạm, lần đầu "
                "tự đổi mật khẩu. Người nhà không dùng được Claude trên VPS, Zalo, ERP, Google, gym."
            ),
        },
        actions=[_accounts_card("Xem mật khẩu tạm", account["id"])],
    )


def run_list(ctx: ToolContext, data: ListInput) -> ToolOutput:
    items = accounts.list_accounts(ctx.session, ctx.user.user_id)
    return ToolOutput(
        result={"items": [_brief(a) for a in items]}, actions=[_accounts_card("Mở màn Tài khoản")]
    )


def run_lock(ctx: ToolContext, data: LockInput) -> ToolOutput:
    found = accounts.find_account(ctx.session, ctx.user.user_id, data.tai_khoan)
    account = accounts.set_disabled(ctx.session, ctx.user.user_id, found["id"], data.khoa)
    note = (
        "Đã khóa, mọi máy của người này bị đăng xuất ngay."
        if data.khoa
        else "Đã mở khóa, đăng nhập lại được."
    )
    return ToolOutput(
        result={"tai_khoan": _brief(account), "ghi_chu": note}, actions=[_accounts_card("Mở màn Tài khoản")]
    )


def run_reset(ctx: ToolContext, data: FindInput) -> ToolOutput:
    found = accounts.find_account(ctx.session, ctx.user.user_id, data.tai_khoan)
    account, _password = accounts.reset_password(ctx.session, ctx.user.user_id, found["id"])
    return ToolOutput(
        result={
            "tai_khoan": _brief(account),
            "ghi_chu": "Đã đặt mật khẩu tạm mới và đăng xuất mọi máy. Mật khẩu chỉ hiện trên màn Tài khoản.",
        },
        actions=[_accounts_card("Xem mật khẩu tạm", account["id"])],
    )


TOOLS = [
    ToolSpec(
        name="tao_tai_khoan",
        label="Đang tạo tài khoản",
        description=(
            "Cấp tài khoản Trợ lý cho người nhà khi người dùng nhờ. Cần tên; tên đăng nhập tự đặt nếu không được nói. Người nhà chỉ "
            "dùng phần của riêng họ (chat, chi tiêu, lịch, việc, lịch trình), không thấy dữ liệu của người khác."
        ),
        input_model=CreateInput,
        run=run_create,
    ),
    ToolSpec(
        name="xem_tai_khoan",
        label="Đang xem các tài khoản",
        description="Xem ai đang có tài khoản, có bị khóa không, đang đăng nhập trên máy hay trình duyệt nào.",
        input_model=ListInput,
        run=run_list,
    ),
    ToolSpec(
        name="khoa_tai_khoan",
        label="Đang khóa hoặc mở tài khoản",
        description="Khóa (đăng xuất mọi máy, không đăng nhập được nữa) hoặc mở khóa tài khoản người nhà.",
        input_model=LockInput,
        run=run_lock,
    ),
    ToolSpec(
        name="dat_lai_mat_khau",
        label="Đang đặt lại mật khẩu",
        description="Người nhà quên mật khẩu: đặt mật khẩu tạm mới, đăng xuất mọi máy của họ.",
        input_model=FindInput,
        run=run_reset,
    ),
]
