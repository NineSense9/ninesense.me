"""Add sprint mock exam score tracker and daily reflection notes tables."""
from alembic import op
import sqlalchemy as sa

revision = "0005_sprint_tracker"
down_revision = "0004_study_plan"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "study_sprint_papers",
        sa.Column(
            "admin_id",
            sa.Integer(),
            sa.ForeignKey("admins.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("paper_id", sa.String(64), primary_key=True),
        sa.Column("custom_name", sa.String(120), nullable=False, server_default=""),
        sa.Column("status", sa.String(24), nullable=False, server_default="未开始"),
        sa.Column("part1_score", sa.Float(), nullable=True),
        sa.Column("part2_score", sa.Float(), nullable=True),
        sa.Column("review_status", sa.String(24), nullable=False, server_default="未开始"),
        sa.Column("essay_status", sa.String(24), nullable=False, server_default="未开始"),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "study_sprint_day_notes",
        sa.Column(
            "admin_id",
            sa.Integer(),
            sa.ForeignKey("admins.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("plan_date", sa.String(16), primary_key=True),
        sa.Column("notes", sa.Text(), nullable=False, server_default=""),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_table("study_sprint_day_notes")
    op.drop_table("study_sprint_papers")
