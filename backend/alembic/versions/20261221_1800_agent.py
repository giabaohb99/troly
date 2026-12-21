"""QĐ-76: agent con (tab_agent).

Revision ID: 0034_agent
Revises: 0033_plan
Create Date: 2026-12-21 18:00
"""

from alembic import op

revision = "0034_agent"
down_revision = "0033_plan"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE tab_agent (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES tab_user(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            name text NOT NULL CONSTRAINT ck_tab_agent_name_len CHECK (char_length(name) <= 80),
            instructions text NOT NULL CONSTRAINT ck_tab_agent_instructions_len
                CHECK (char_length(instructions) <= 4000),
            executor text NOT NULL CONSTRAINT ck_tab_agent_executor CHECK (executor IN ('tro_ly','vps')),
            schedule_kind text NOT NULL DEFAULT 'manual' CONSTRAINT ck_tab_agent_schedule_kind
                CHECK (schedule_kind IN ('manual','daily','interval')),
            at_time text,
            weekdays jsonb NOT NULL DEFAULT '[]',
            every_hours integer,
            status text NOT NULL DEFAULT 'active' CONSTRAINT ck_tab_agent_status CHECK (status IN ('active','paused')),
            conversation_id bigint CONSTRAINT fk_tab_agent_conversation_id_tab_conversation
                REFERENCES tab_conversation(id) ON DELETE SET NULL,
            next_run_at timestamptz,
            last_run_at timestamptz,
            last_status text,
            last_summary text,
            last_job_id bigint,
            run_count integer NOT NULL DEFAULT 0
        )
        """
    )
    op.execute("CREATE INDEX ix_tab_agent_user_id ON tab_agent (user_id)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS tab_agent")
