from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy.dialects.sqlite import insert

from ..services.audit import record_audit
from ..services.sessions import require_csrf, require_session
from ..services.study_plan import (
    DEFAULT_PLAN,
    ESSAY_STATUSES,
    PAPER_STATUSES,
    PLAN_FILES,
    REVIEW_STATUSES,
    paper_specs,
    private_plan,
    progress_summary,
    task_ids,
    valid_dates,
)
from ..study_models import StudyPlanCheck, StudySprintDayNote, StudySprintPaper
from .study_public import active_admin_id


admin_router = APIRouter(prefix="/api/admin/study/plan", tags=["study-admin"])
public_router = APIRouter(prefix="/api/study/plan", tags=["study-public"])


class CheckUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    completed: StrictBool


class PaperUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    custom_name: str = Field(default="", max_length=120)
    status: str = Field(default="未开始", max_length=24)
    part1_score: float | None = None
    part2_score: float | None = None
    review_status: str = Field(default="未开始", max_length=24)
    essay_status: str = Field(default="未开始", max_length=24)
    notes: str = Field(default="", max_length=2000)


class DayNoteUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notes: str = Field(default="", max_length=2000)


@admin_router.get("")
def get_plan(request: Request, response: Response, plan_id: str = DEFAULT_PLAN):
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.session_factory() as db:
        current = require_session(request, db)
        if plan_id not in PLAN_FILES:
            raise HTTPException(status_code=404, detail="计划不存在。")
        return private_plan(db, current.admin.id, plan_id)


@admin_router.patch("/items/{task_id}")
def update_check(task_id: str, payload: CheckUpdate, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.session_factory() as db:
        current = require_session(request, db)
        require_csrf(request, current)
        if task_id not in task_ids():
            raise HTTPException(status_code=404, detail="计划任务不存在。")
        statement = insert(StudyPlanCheck).values(
            admin_id=current.admin.id, task_id=task_id, completed=payload.completed,
            updated_at=datetime.now(timezone.utc),
        )
        db.execute(statement.on_conflict_do_update(
            index_elements=[StudyPlanCheck.admin_id, StudyPlanCheck.task_id],
            set_={"completed": statement.excluded.completed, "updated_at": statement.excluded.updated_at},
        ))
        record_audit(db, action="study.plan.checked", outcome="success", admin_id=current.admin.id,
                     target_type="study_plan_item", target_id=task_id,
                     details={"changed_fields": ["completed"]})
        db.commit()
    return {"id": task_id, "completed": payload.completed}


@admin_router.patch("/papers/{paper_id}")
def update_paper(paper_id: str, payload: PaperUpdate, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    specs = paper_specs()
    spec = specs.get(paper_id)
    if spec is None:
        raise HTTPException(status_code=404, detail="套卷记录不存在。")
    if payload.status not in PAPER_STATUSES:
        raise HTTPException(status_code=422, detail="套卷状态不合法。")
    if payload.review_status not in REVIEW_STATUSES:
        raise HTTPException(status_code=422, detail="二刷状态不合法。")
    if payload.essay_status not in ESSAY_STATUSES:
        raise HTTPException(status_code=422, detail="大题背诵状态不合法。")

    part1_max = spec.get("part1_max", 100)
    part2_max = spec.get("part2_max", 0)
    if payload.part1_score is not None and not (0 <= payload.part1_score <= part1_max):
        raise HTTPException(status_code=422, detail=f"第一部分得分需在 0 到 {part1_max} 之间。")
    if payload.part2_score is not None:
        if part2_max <= 0:
            raise HTTPException(status_code=422, detail="该套卷不包含主观大题计分项。")
        if not (0 <= payload.part2_score <= part2_max):
            raise HTTPException(status_code=422, detail=f"第二部分得分需在 0 到 {part2_max} 之间。")

    custom_name = payload.custom_name.strip() if spec.get("name_editable") else spec.get("default_name", "")
    notes = payload.notes.strip()
    essay_status = payload.essay_status if spec.get("essay_required") else "无需背诵"
    now = datetime.now(timezone.utc)

    with request.app.state.session_factory() as db:
        current = require_session(request, db)
        require_csrf(request, current)
        statement = insert(StudySprintPaper).values(
            admin_id=current.admin.id,
            paper_id=paper_id,
            custom_name=custom_name,
            status=payload.status,
            part1_score=payload.part1_score,
            part2_score=payload.part2_score,
            review_status=payload.review_status,
            essay_status=essay_status,
            notes=notes,
            updated_at=now,
        )
        db.execute(statement.on_conflict_do_update(
            index_elements=[StudySprintPaper.admin_id, StudySprintPaper.paper_id],
            set_={
                "custom_name": statement.excluded.custom_name,
                "status": statement.excluded.status,
                "part1_score": statement.excluded.part1_score,
                "part2_score": statement.excluded.part2_score,
                "review_status": statement.excluded.review_status,
                "essay_status": statement.excluded.essay_status,
                "notes": statement.excluded.notes,
                "updated_at": statement.excluded.updated_at,
            },
        ))
        record_audit(
            db,
            action="study.sprint_paper.updated",
            outcome="success",
            admin_id=current.admin.id,
            target_type="study_sprint_paper",
            target_id=paper_id,
            details={"changed_fields": ["status", "scores", "notes"]},
        )
        db.commit()

    return {
        "id": paper_id,
        "custom_name": custom_name,
        "status": payload.status,
        "part1_score": payload.part1_score,
        "part2_score": payload.part2_score,
        "review_status": payload.review_status,
        "essay_status": essay_status,
        "notes": notes,
        "updated_at": now.isoformat(),
    }


@admin_router.patch("/days/{plan_date}/notes")
def update_day_notes(plan_date: str, payload: DayNoteUpdate, request: Request, response: Response):
    response.headers["Cache-Control"] = "no-store"
    if plan_date not in valid_dates():
        raise HTTPException(status_code=404, detail="冲刺日期不存在。")
    notes = payload.notes.strip()
    now = datetime.now(timezone.utc)
    with request.app.state.session_factory() as db:
        current = require_session(request, db)
        require_csrf(request, current)
        statement = insert(StudySprintDayNote).values(
            admin_id=current.admin.id,
            plan_date=plan_date,
            notes=notes,
            updated_at=now,
        )
        db.execute(statement.on_conflict_do_update(
            index_elements=[StudySprintDayNote.admin_id, StudySprintDayNote.plan_date],
            set_={"notes": statement.excluded.notes, "updated_at": statement.excluded.updated_at},
        ))
        record_audit(
            db,
            action="study.sprint_day_note.updated",
            outcome="success",
            admin_id=current.admin.id,
            target_type="study_sprint_day",
            target_id=plan_date,
            details={"changed_fields": ["notes"]},
        )
        db.commit()
    return {"date": plan_date, "notes": notes, "updated_at": now.isoformat()}


@public_router.get("")
def get_progress(request: Request, response: Response):
    response.headers["Cache-Control"] = "public, max-age=30, stale-while-revalidate=30"
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat()
    with request.app.state.session_factory() as db:
        return progress_summary(db, active_admin_id(db), today)
