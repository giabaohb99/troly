"""QĐ-75: Kế hoạch (tab_plan), mốc (tab_plan_milestone), việc của mốc (tab_plan_item).

Revision ID: 0033_plan
Revises: 0032_book_digest
Create Date: 2026-12-21 12:00
"""

from alembic import op

revision = "0033_plan"
down_revision = "0032_book_digest"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE tab_plan (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES tab_user(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            title text NOT NULL CONSTRAINT ck_tab_plan_title_len CHECK (char_length(title) <= 200),
            goal text CONSTRAINT ck_tab_plan_goal_len CHECK (goal IS NULL OR char_length(goal) <= 4000),
            due_date date,
            status text NOT NULL DEFAULT 'active' CONSTRAINT ck_tab_plan_status
                CHECK (status IN ('active','paused','done','archived'))
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_plan_user_id ON tab_plan (user_id)")
    op.execute(
        """
        CREATE TABLE tab_plan_milestone (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES tab_user(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            plan_id bigint NOT NULL CONSTRAINT fk_tab_plan_milestone_plan_id_tab_plan
                REFERENCES tab_plan(id) ON DELETE CASCADE,
            title text NOT NULL CONSTRAINT ck_tab_plan_milestone_title_len CHECK (char_length(title) <= 300),
            note text CONSTRAINT ck_tab_plan_milestone_note_len CHECK (note IS NULL OR char_length(note) <= 4000),
            target_date date,
            status text NOT NULL DEFAULT 'todo' CONSTRAINT ck_tab_plan_milestone_status
                CHECK (status IN ('todo','doing','done')),
            position integer NOT NULL DEFAULT 0,
            done_at timestamptz
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_plan_milestone_user_id ON tab_plan_milestone (user_id)")
    op.execute("CREATE INDEX ix_tab_plan_milestone_plan_id ON tab_plan_milestone (plan_id)")
    op.execute(
        """
        CREATE TABLE tab_plan_item (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES tab_user(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            plan_id bigint NOT NULL CONSTRAINT fk_tab_plan_item_plan_id_tab_plan
                REFERENCES tab_plan(id) ON DELETE CASCADE,
            milestone_id bigint NOT NULL CONSTRAINT fk_tab_plan_item_milestone_id_tab_plan_milestone
                REFERENCES tab_plan_milestone(id) ON DELETE CASCADE,
            title text NOT NULL CONSTRAINT ck_tab_plan_item_title_len CHECK (char_length(title) <= 500),
            note text CONSTRAINT ck_tab_plan_item_note_len CHECK (note IS NULL OR char_length(note) <= 4000),
            url text CONSTRAINT ck_tab_plan_item_url_len CHECK (url IS NULL OR char_length(url) <= 2000),
            due_date date,
            status text NOT NULL DEFAULT 'todo' CONSTRAINT ck_tab_plan_item_status
                CHECK (status IN ('todo','doing','done')),
            position integer NOT NULL DEFAULT 0,
            done_at timestamptz
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_plan_item_user_id ON tab_plan_item (user_id)")
    op.execute("CREATE INDEX ix_tab_plan_item_plan_id ON tab_plan_item (plan_id)")
    op.execute("CREATE INDEX ix_tab_plan_item_milestone_id ON tab_plan_item (milestone_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS tab_plan_item")
    op.execute("DROP TABLE IF EXISTS tab_plan_milestone")
    op.execute("DROP TABLE IF EXISTS tab_plan")
