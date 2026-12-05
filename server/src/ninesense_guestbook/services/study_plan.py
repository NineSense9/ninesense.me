from copy import deepcopy
from functools import lru_cache
from importlib.resources import files
import json

from sqlalchemy import select

from ..study_models import StudyPlanCheck, StudySprintDayNote, StudySprintPaper

DEFAULT_PLAN = "final-sprint-202612"
PLAN_FILES = {
    DEFAULT_PLAN: "study_plan_final_sprint_202612.json",
}

PAPER_STATUSES = ("未开始", "进行中", "已完成")
REVIEW_STATUSES = ("未开始", "进行中", "已完成")
ESSAY_STATUSES = ("未开始", "一轮背诵", "已滚熟", "无需背诵")


@lru_cache(maxsize=4)
def plan_content(plan_id=None):
    filename = PLAN_FILES[plan_id or DEFAULT_PLAN]
    return json.loads(
        files("ninesense_guestbook").joinpath("data", filename).read_text(encoding="utf-8")
    )


def task_ids(plan_id=None):
    plans = [plan_content(plan_id)] if plan_id is not None else [plan_content(key) for key in PLAN_FILES]
    return {
        item["id"]
        for plan in plans
        for day in plan["days"]
        for group in day["groups"]
        for item in group["items"]
    }


def paper_specs(plan_id=DEFAULT_PLAN):
    plan = plan_content(plan_id)
    return {paper["id"]: paper for paper in plan.get("papers", [])}


def valid_dates(plan_id=DEFAULT_PLAN):
    plan = plan_content(plan_id)
    return {day["date"] for day in plan["days"]}


def checked_ids(db, admin_id, plan_id=DEFAULT_PLAN):
    if admin_id is None:
        return set()
    return set(db.scalars(select(StudyPlanCheck.task_id).where(
        StudyPlanCheck.admin_id == admin_id, StudyPlanCheck.completed.is_(True)
    ))) & task_ids(plan_id)


def saved_papers(db, admin_id):
    if admin_id is None:
        return {}
    rows = db.scalars(
        select(StudySprintPaper).where(StudySprintPaper.admin_id == admin_id)
    ).all()
    return {row.paper_id: row for row in rows}


def saved_day_notes(db, admin_id):
    if admin_id is None:
        return {}
    rows = db.scalars(
        select(StudySprintDayNote).where(StudySprintDayNote.admin_id == admin_id)
    ).all()
    return {row.plan_date: row.notes for row in rows}


def private_plan(db, admin_id, plan_id=DEFAULT_PLAN):
    plan = deepcopy(plan_content(plan_id))
    checked = checked_ids(db, admin_id, plan_id)
    papers_by_id = saved_papers(db, admin_id)
    notes_by_date = saved_day_notes(db, admin_id)

    plan["available_plans"] = [
        {key: plan_content(value)[key] for key in ("id", "title", "start_date", "end_date")}
        for value in PLAN_FILES
    ]
    for day in plan["days"]:
        day["day_notes"] = notes_by_date.get(day["date"], "")
        for group in day["groups"]:
            for item in group["items"]:
                item["completed"] = item["id"] in checked

    for paper in plan.get("papers", []):
        row = papers_by_id.get(paper["id"])
        default_essay = "未开始" if paper.get("essay_required", False) else "无需背诵"
        paper["custom_name"] = row.custom_name if row else paper.get("default_name", "")
        paper["status"] = row.status if row else "未开始"
        paper["part1_score"] = row.part1_score if row else None
        paper["part2_score"] = row.part2_score if row else None
        paper["review_status"] = row.review_status if row else "未开始"
        paper["essay_status"] = row.essay_status if row else default_essay
        paper["notes"] = row.notes if row else ""
        paper["updated_at"] = row.updated_at.isoformat() if row and row.updated_at else None

    return plan


def progress_summary(db, admin_id, today):
    plan = plan_content()
    checked = checked_ids(db, admin_id)
    groups = {}
    today_items = []
    for day in plan["days"]:
        for group in day["groups"]:
            ids = [item["id"] for item in group["items"] if not item.get("optional", False)]
            if not ids:
                continue
            metric = groups.setdefault(group["key"], {"label": group["label"], "total": 0, "completed": 0})
            metric["total"] += len(ids)
            metric["completed"] += sum(key in checked for key in ids)
            if day["date"] == today:
                today_items.extend(ids)
    return {
        "title": plan["title"], "start_date": plan["start_date"], "end_date": plan["end_date"],
        "total": sum(value["total"] for value in groups.values()),
        "completed": sum(value["completed"] for value in groups.values()), "groups": groups,
        "today": {"date": today, "total": len(today_items), "completed": sum(key in checked for key in today_items)},
    }
