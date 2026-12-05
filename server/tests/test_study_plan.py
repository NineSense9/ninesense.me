import pytest

from admin_test_helpers import create_totp_admin, login_with_totp


@pytest.fixture
def owner(client, app, db_session):
    _, secret = create_totp_admin(db_session, app)
    login = login_with_totp(client, secret)
    client.headers.update({"X-CSRF-Token": login.json()["csrf_token"]})
    return client


def test_plan_requires_login_and_csrf(client, app, db_session):
    assert client.get("/api/admin/study/plan").status_code == 401
    _, secret = create_totp_admin(db_session, app)
    login_with_totp(client, secret)
    assert client.patch(
        "/api/admin/study/plan/items/sprint-2026-12-06-morning", json={"completed": True}
    ).status_code == 403
    assert client.patch(
        "/api/admin/study/plan/papers/math-1", json={"status": "已完成"}
    ).status_code == 403
    assert client.patch(
        "/api/admin/study/plan/days/2026-12-06/notes", json={"notes": "test"}
    ).status_code == 403


def test_final_sprint_plan_structure_and_legacy_plans_removed(owner):
    plan = owner.get("/api/admin/study/plan").json()
    assert plan["id"] == "final-sprint-202612"
    assert len(plan["available_plans"]) == 1
    assert len(plan["days"]) == 13
    assert plan["days"][0]["date"] == "2026-12-06"
    assert plan["days"][-1]["date"] == "2026-12-18"
    assert len(plan["guidelines"]) == 4
    assert len(plan["schedule_template"]) == 8
    assert len(plan["english_pacing"]) == 5
    assert len(plan["papers"]) == 21
    ids = []
    for day in plan["days"]:
        assert [group["key"] for group in day["groups"]] == ["core", "liberal", "discipline"]
        for group in day["groups"]:
            assert group["source"]
            assert len(group["items"]) >= 1
            ids.extend(item["id"] for item in group["items"])
    assert len(ids) == 65
    assert len(ids) == len(set(ids))
    assert owner.get("/api/admin/study/plan?plan_id=revised-20261012").status_code == 404
    assert owner.get("/api/admin/study/plan?plan_id=strengthening-202610").status_code == 404


def test_check_persists_is_idempotent_and_can_be_undone(owner):
    task = "sprint-2026-12-06-morning"
    url = f"/api/admin/study/plan/items/{task}"
    for _ in range(2):
        assert owner.patch(url, json={"completed": True}).status_code == 200
    plan = owner.get("/api/admin/study/plan").json()
    items = [item for day in plan["days"] for group in day["groups"] for item in group["items"]]
    assert sum(item["completed"] for item in items) == 1
    assert owner.get("/api/study/plan").json()["completed"] == 1
    assert owner.patch(url, json={"completed": False}).status_code == 200
    assert owner.get("/api/study/plan").json()["completed"] == 0


def test_sprint_paper_scores_and_day_notes_persist_and_validate(owner):
    res = owner.patch(
        "/api/admin/study/plan/papers/math-1",
        json={
            "custom_name": "2024 数学二真题",
            "status": "已完成",
            "part1_score": 65,
            "part2_score": 48.5,
            "notes": "微分方程计算慢了 10 分钟",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["custom_name"] == "2024 数学二真题"
    assert body["part1_score"] == 65
    assert body["part2_score"] == 48.5

    xiao4 = owner.patch(
        "/api/admin/study/plan/papers/xiao4-1",
        json={
            "status": "已完成",
            "part1_score": 38,
            "review_status": "已完成",
            "essay_status": "已滚熟",
            "notes": "多选马原易混点已整理",
        },
    )
    assert xiao4.status_code == 200
    assert xiao4.json()["essay_status"] == "已滚熟"

    note = owner.patch(
        "/api/admin/study/plan/days/2026-12-06/notes",
        json={"notes": "21:00 准时停数学，睡前背完小作文框架。"},
    )
    assert note.status_code == 200

    plan = owner.get("/api/admin/study/plan").json()
    math1 = next(p for p in plan["papers"] if p["id"] == "math-1")
    assert math1["status"] == "已完成"
    assert math1["part1_score"] == 65
    assert math1["part2_score"] == 48.5
    assert math1["notes"] == "微分方程计算慢了 10 分钟"
    assert plan["days"][0]["day_notes"] == "21:00 准时停数学，睡前背完小作文框架。"

    assert owner.patch("/api/admin/study/plan/papers/unknown", json={"status": "已完成"}).status_code == 404
    assert owner.patch("/api/admin/study/plan/papers/math-1", json={"part1_score": 99}).status_code == 422
    assert owner.patch("/api/admin/study/plan/papers/xiao4-1", json={"part2_score": 10}).status_code == 422
    assert owner.patch("/api/admin/study/plan/days/2026-10-01/notes", json={"notes": "x"}).status_code == 404


def test_public_summary_has_no_task_contents_or_scores_and_unknown_ids_rejected(owner):
    owner.patch(
        "/api/admin/study/plan/papers/math-1",
        json={"custom_name": "绝密模拟卷", "status": "已完成", "part1_score": 70, "part2_score": 45, "notes": "私密错题"},
    )
    owner.patch(
        "/api/admin/study/plan/days/2026-12-06/notes",
        json={"notes": "私密复盘备注"},
    )
    response = owner.get("/api/study/plan")
    assert response.status_code == 200
    assert "source" not in response.text
    assert "description" not in response.text
    assert "绝密模拟卷" not in response.text
    assert "私密错题" not in response.text
    assert "私密复盘备注" not in response.text
    assert response.json()["total"] == 65
    assert owner.patch(
        "/api/admin/study/plan/items/not-in-plan", json={"completed": True}
    ).status_code == 404
    assert owner.patch(
        "/api/admin/study/plan/items/sprint-2026-12-06-morning", json={"completed": "false"}
    ).status_code == 422
