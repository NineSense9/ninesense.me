import { useEffect, useMemo, useState } from "react";
import { getPlan, updatePlanItem, updateSprintDayNotes, updateSprintPaper } from "./studyApi.js";


const PAPER_STATUSES = ["未开始", "进行中", "已完成"];
const REVIEW_STATUSES = ["未开始", "进行中", "已完成"];
const ESSAY_STATUSES = ["未开始", "一轮背诵", "已滚熟"];

function todayText() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(new Date());
}

function itemsFor(day) {
  return day.groups.flatMap(group => group.items).filter(item => !item.optional);
}

function formatScore(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatDelta(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return rounded > 0 ? `+${text}` : text;
}

function paperTotal(paper) {
  const has1 = paper.part1_score !== null && paper.part1_score !== undefined;
  const has2 = paper.part2_score !== null && paper.part2_score !== undefined;
  if (paper.part2_max > 0) {
    if (!has1 && !has2) return null;
    return (has1 ? Number(paper.part1_score) : 0) + (has2 ? Number(paper.part2_score) : 0);
  }
  return has1 ? Number(paper.part1_score) : null;
}

function average(values) {
  if (!values.length) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function parseScoreInput(raw) {
  const trimmed = String(raw ?? "").trim();
  if (trimmed === "") return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : NaN;
}

function dayTagLabel(tag) {
  if (tag === "A") return "A日";
  if (tag === "B") return "B日";
  if (tag === "E") return "英二";
  return "保温";
}

function PaperRowEditor({ paper, onSaved }) {
  const [form, setForm] = useState(() => ({
    custom_name: paper.custom_name ?? paper.default_name ?? "",
    status: paper.status || "未开始",
    part1_score: paper.part1_score ?? "",
    part2_score: paper.part2_score ?? "",
    review_status: paper.review_status || "未开始",
    essay_status: paper.essay_status || (paper.essay_required ? "未开始" : "无需背诵"),
    notes: paper.notes || ""
  }));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [isError, setIsError] = useState(false);

  useEffect(() => {
    setForm({
      custom_name: paper.custom_name ?? paper.default_name ?? "",
      status: paper.status || "未开始",
      part1_score: paper.part1_score ?? "",
      part2_score: paper.part2_score ?? "",
      review_status: paper.review_status || "未开始",
      essay_status: paper.essay_status || (paper.essay_required ? "未开始" : "无需背诵"),
      notes: paper.notes || ""
    });
    setDirty(false);
  }, [paper]);

  const setField = (key, value) => {
    setForm(current => ({ ...current, [key]: value }));
    setDirty(true);
    setFeedback("");
    setIsError(false);
  };

  const p1 = parseScoreInput(form.part1_score);
  const p2 = paper.part2_max > 0 ? parseScoreInput(form.part2_score) : null;
  const liveTotal = (() => {
    if (Number.isNaN(p1) || Number.isNaN(p2)) return null;
    if (paper.part2_max > 0) {
      if (p1 === null && p2 === null) return null;
      return (p1 ?? 0) + (p2 ?? 0);
    }
    return p1;
  })();
  const delta = liveTotal === null ? null : liveTotal - paper.target_score;
  const isPolitics = paper.category === "xiao8" || paper.category === "xiao4";

  async function save() {
    if (Number.isNaN(p1) || (p1 !== null && (p1 < 0 || p1 > paper.part1_max))) {
      setFeedback(`${paper.part1_label}需在 0–${paper.part1_max} 之间`);
      setIsError(true);
      return;
    }
    if (paper.part2_max > 0 && (Number.isNaN(p2) || (p2 !== null && (p2 < 0 || p2 > paper.part2_max)))) {
      setFeedback(`${paper.part2_label}需在 0–${paper.part2_max} 之间`);
      setIsError(true);
      return;
    }
    setSaving(true);
    setFeedback("");
    setIsError(false);
    try {
      const saved = await updateSprintPaper(paper.id, {
        custom_name: paper.name_editable ? form.custom_name : (paper.default_name || ""),
        status: form.status,
        part1_score: p1,
        part2_score: paper.part2_max > 0 ? p2 : null,
        review_status: isPolitics ? form.review_status : "未开始",
        essay_status: paper.essay_required ? form.essay_status : "无需背诵",
        notes: form.notes
      });
      onSaved(saved);
      setDirty(false);
      setFeedback("已保存");
    } catch (error) {
      setFeedback(`保存失败：${error.message}`);
      setIsError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className={`sprint-paper-card ${form.status === "已完成" ? "is-done" : ""}`}>
      <div className="sprint-paper-head">
        <div className="sprint-paper-title">
          <strong>{paper.label}</strong>
          <span className="sprint-paper-date">{paper.planned_date.slice(5).replace("-", ".")}</span>
          {paper.stage && <span className="sprint-pill">{paper.stage}</span>}
          {!paper.name_editable && paper.default_name !== paper.label && (
            <span className="sprint-paper-fixed-name">{paper.default_name}</span>
          )}
        </div>
        <div className="sprint-paper-score-pill">
          <span>{isPolitics ? "选择" : "总分"} <strong>{formatScore(liveTotal)}</strong> / {paper.full_score}</span>
          <span className={`sprint-delta ${delta === null ? "" : delta >= 0 ? "is-pos" : "is-neg"}`}>
            目标 {paper.target_score}（{formatDelta(delta)}）
          </span>
        </div>
      </div>

      <div className={`sprint-paper-grid ${isPolitics ? "is-politics" : ""}`}>
        {paper.name_editable && (
          <label className="sprint-field-name">
            卷名 / 年份
            <input
              type="text"
              maxLength="120"
              placeholder="如：李林6套卷 #1 / 2024真题"
              value={form.custom_name}
              onChange={event => setField("custom_name", event.target.value)}
            />
          </label>
        )}

        <label>
          {isPolitics ? "选择题状态" : "状态"}
          <select value={form.status} onChange={event => setField("status", event.target.value)}>
            {PAPER_STATUSES.map(value => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>

        <label>
          {paper.part1_label}
          <input
            type="number"
            inputMode="decimal"
            step="0.5"
            min="0"
            max={paper.part1_max}
            placeholder={`0–${paper.part1_max}`}
            value={form.part1_score}
            onChange={event => setField("part1_score", event.target.value)}
          />
        </label>

        {paper.part2_max > 0 && (
          <label>
            {paper.part2_label}
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              max={paper.part2_max}
              placeholder={`0–${paper.part2_max}`}
              value={form.part2_score}
              onChange={event => setField("part2_score", event.target.value)}
            />
          </label>
        )}

        {isPolitics && (
          <label>
            错题二刷
            <select value={form.review_status} onChange={event => setField("review_status", event.target.value)}>
              {REVIEW_STATUSES.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        )}

        {isPolitics && (
          <label>
            大题背诵（{paper.essay_rule}）
            {paper.essay_required ? (
              <select value={form.essay_status} onChange={event => setField("essay_status", event.target.value)}>
                {ESSAY_STATUSES.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            ) : (
              <input type="text" value="无需背诵" readOnly disabled />
            )}
          </label>
        )}

        <label className="sprint-field-notes">
          复盘 / 错题笔记
          <input
            type="text"
            maxLength="2000"
            placeholder={paper.notes_placeholder || "记录核心错题、薄弱点或配速偏差"}
            value={form.notes}
            onChange={event => setField("notes", event.target.value)}
          />
        </label>

        <div className="sprint-paper-actions">
          <button
            type="button"
            className={dirty ? "primary-button" : ""}
            disabled={saving}
            onClick={save}
          >
            {saving ? "保存中…" : dirty ? "保存修改" : "保存"}
          </button>
          <output className={isError ? "is-error" : ""} aria-live="polite">{feedback}</output>
        </div>
      </div>
    </article>
  );
}


export default function StudyPlanPage() {
  const [plan, setPlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [activeTab, setActiveTab] = useState("daily");
  const [selectedDate, setSelectedDate] = useState(todayText());
  const [error, setError] = useState("");
  const [pending, setPending] = useState({});
  const [messages, setMessages] = useState({});
  const [dayNoteDraft, setDayNoteDraft] = useState("");
  const [dayNoteSaving, setDayNoteSaving] = useState(false);
  const [dayNoteMsg, setDayNoteMsg] = useState("");

  useEffect(() => {
    let cancelled = false;
    setError("");
    setLoading(true);
    setPlan(null);
    setMessages({});
    getPlan().then(result => {
      if (cancelled) return;
      setPlan(result);
      setSelectedDate(current => (
        current < result.start_date ? result.start_date
          : current > result.end_date ? result.end_date
            : current
      ));
    }).catch(value => { if (!cancelled) setError(value.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [reload]);

  const day = plan?.days.find(value => value.date === selectedDate);

  useEffect(() => {
    setDayNoteDraft(day?.day_notes || "");
    setDayNoteMsg("");
  }, [day?.date, day?.day_notes]);

  async function check(item, checked) {
    const applyCompleted = (taskId, value) => setPlan(current => ({
      ...current,
      days: current.days.map(d => ({
        ...d,
        groups: d.groups.map(group => ({
          ...group,
          items: group.items.map(entry => entry.id === taskId ? { ...entry, completed: value } : entry)
        }))
      }))
    }));

    applyCompleted(item.id, checked);
    setPending(current => ({ ...current, [item.id]: true }));
    setMessages(current => ({ ...current, [item.id]: "" }));
    try {
      const saved = await updatePlanItem(item.id, checked);
      applyCompleted(saved.id, saved.completed);
      setMessages(current => ({ ...current, [item.id]: checked ? "已保存" : "已撤销" }));
    } catch (value) {
      applyCompleted(item.id, !checked);
      setMessages(current => ({ ...current, [item.id]: `保存失败：${value.message}，请重新勾选。` }));
    } finally {
      setPending(current => ({ ...current, [item.id]: false }));
    }
  }

  async function saveDayNote() {
    if (!day) return;
    setDayNoteSaving(true);
    setDayNoteMsg("");
    try {
      const saved = await updateSprintDayNotes(day.date, dayNoteDraft);
      setPlan(current => ({
        ...current,
        days: current.days.map(d => d.date === saved.date ? { ...d, day_notes: saved.notes } : d)
      }));
      setDayNoteMsg("当日复盘备注已保存。");
    } catch (value) {
      setDayNoteMsg(`保存失败：${value.message}`);
    } finally {
      setDayNoteSaving(false);
    }
  }

  function handlePaperSaved(saved) {
    setPlan(current => ({
      ...current,
      papers: (current.papers || []).map(paper => paper.id === saved.id ? { ...paper, ...saved } : paper)
    }));
  }

  const stats = useMemo(() => {
    if (!plan) return null;
    const allItems = plan.days.flatMap(itemsFor);
    const completed = allItems.filter(item => item.completed).length;
    const stopMathItems = plan.days.flatMap(d => (
      d.groups.filter(g => g.key === "discipline").flatMap(g => g.items)
    ));
    const stopMathDone = stopMathItems.filter(item => item.completed).length;

    const papers = plan.papers || [];
    const byCat = cat => papers.filter(p => p.category === cat);
    const mathPapers = byCat("math");
    const csPapers = byCat("408");
    const engPapers = byCat("english");
    const xiao8Papers = byCat("xiao8");
    const xiao4Papers = byCat("xiao4");

    const doneCount = list => list.filter(p => p.status === "已完成").length;
    const essayMastered = xiao4Papers.filter(p => p.essay_status === "已滚熟").length;
    const essayRound1 = xiao4Papers.filter(p => p.essay_status === "一轮背诵").length;

    const modules = [
      { key: "math", label: "数学二全真整卷", plan: mathPapers.length, done: doneCount(mathPapers) },
      { key: "408", label: "408 近四年真题", plan: csPapers.length, done: doneCount(csPapers) },
      { key: "english", label: "英语二真题 (2025)", plan: engPapers.length, done: doneCount(engPapers) },
      { key: "xiao8", label: "政治肖八剩余选择", plan: xiao8Papers.length, done: doneCount(xiao8Papers) },
      { key: "xiao4", label: "政治肖四选择题", plan: xiao4Papers.length, done: doneCount(xiao4Papers) },
      {
        key: "xiao4_essay",
        label: "政治肖四大题背诵",
        plan: xiao4Papers.length,
        done: essayMastered,
        extra: essayRound1 > 0 ? `另有 ${essayRound1} 套一轮背诵中` : ""
      }
    ];
    const totalModulePlan = modules.reduce((s, m) => s + m.plan, 0);
    const totalModuleDone = modules.reduce((s, m) => s + m.done, 0);

    const mathAvg = average(mathPapers.map(paperTotal).filter(v => v !== null));
    const csAvg = average(csPapers.map(paperTotal).filter(v => v !== null));
    const engAvg = average(engPapers.map(paperTotal).filter(v => v !== null));
    const polChoiceAvg = average(
      [...xiao8Papers, ...xiao4Papers].map(paperTotal).filter(v => v !== null)
    );
    const polEstimated = polChoiceAvg === null ? null : polChoiceAvg + 28;

    const targetSum = (plan.score_targets || []).reduce((s, r) => s + r.target_score, 0);
    const floorSum = (plan.score_targets || []).reduce((s, r) => s + r.floor_score, 0);
    const fullSum = (plan.score_targets || []).reduce((s, r) => s + r.full_score, 0);

    const subjectMockMap = {
      politics: { avg: polChoiceAvg, display: polChoiceAvg === null ? "待录入" : `选择 ${formatScore(polChoiceAvg)} / 50`, estimated: polEstimated },
      english: { avg: engAvg, display: engAvg === null ? "待录入" : `${formatScore(engAvg)} 分`, estimated: engAvg },
      math: { avg: mathAvg, display: mathAvg === null ? "待录入" : `${formatScore(mathAvg)} 分`, estimated: mathAvg },
      "408": { avg: csAvg, display: csAvg === null ? "待录入" : `${formatScore(csAvg)} 分`, estimated: csAvg }
    };
    const allEst = [polEstimated, engAvg, mathAvg, csAvg];
    const totalEstimated = allEst.every(v => v !== null) ? allEst.reduce((s, v) => s + v, 0) : null;

    return {
      allItems,
      completed,
      percent: allItems.length ? Math.round((completed / allItems.length) * 100) : 0,
      stopMathDone,
      stopMathTotal: stopMathItems.length,
      modules,
      totalModulePlan,
      totalModuleDone,
      mathPapers,
      csPapers,
      engPapers,
      xiao8Papers,
      xiao4Papers,
      mathAvg,
      csAvg,
      engAvg,
      polChoiceAvg,
      essayMastered,
      targetSum,
      floorSum,
      fullSum,
      subjectMockMap,
      totalEstimated
    };
  }, [plan]);

  const dayItems = day ? itemsFor(day) : [];
  const dayCompleted = dayItems.filter(item => item.completed).length;
  const index = plan?.days.findIndex(value => value.date === selectedDate) ?? -1;

  return (
    <main className="admin-page study-admin-page strengthening-page sprint-page">
      <header className="page-heading">
        <div>
          <p>FINAL SPRINT · 22408</p>
          <h1>{plan?.title || "2027 考研最终冲刺计划"}</h1>
        </div>
        <span>{plan ? `${plan.start_date.slice(5).replace("-", ".")} — ${plan.end_date.slice(5).replace("-", ".")} · 初试 12.19–20` : ""}</span>
      </header>

      {error && (
        <div className="page-error" role="alert">
          {error}
          <button type="button" onClick={() => setReload(value => value + 1)}>重新读取</button>
        </div>
      )}

      {!plan || !stats ? (
        <p className="empty-copy">{error ? "冲刺计划暂时无法读取。" : "正在读取最终冲刺计划…"}</p>
      ) : (
        <>
          <section className="plan-overview sprint-kpi-strip" aria-label="冲刺总进度">
            <div>
              <span>每日打卡进度</span>
              <strong>{stats.completed} <small>/ {stats.allItems.length} 项（{stats.percent}%）</small></strong>
            </div>
            <div>
              <span>核心交付任务</span>
              <strong>{stats.totalModuleDone} <small>/ {stats.totalModulePlan} 项</small></strong>
            </div>
            <div>
              <span>21:00 停数学守则</span>
              <strong>{stats.stopMathDone} <small>/ {stats.stopMathTotal} 天</small></strong>
            </div>
            <div>
              <span>目标 / 防御底线</span>
              <strong>{stats.targetSum} <small>/ {stats.floorSum} 分</small></strong>
            </div>
            <p>{plan.note}</p>
            <progress value={stats.completed} max={stats.allItems.length} aria-label="13天全部打卡进度" />
          </section>

          <nav className="sprint-tabs" role="tablist" aria-label="冲刺视图切换">
            {[
              ["daily", "每日打卡 (13天)"],
              ["dashboard", "总控看板"],
              ["papers", "套卷 & 肖八肖四"],
              ["guides", "作息 & 英二配速"]
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={activeTab === key}
                className={activeTab === key ? "is-active" : ""}
                onClick={() => setActiveTab(key)}
              >
                {label}
              </button>
            ))}
          </nav>

          {activeTab === "daily" && (
            <section className="sprint-panel" aria-label="每日冲刺打卡">
              <details className="plan-guidance">
                <summary>最后 13 天四条执行铁律（点击展开 / 收起）</summary>
                <ol>{plan.guidelines.map(value => <li key={value}>{value}</li>)}</ol>
              </details>

              <nav className="plan-day-nav sprint-day-nav" aria-label="选择冲刺日期">
                {plan.days.map(value => {
                  const items = itemsFor(value);
                  const done = items.filter(item => item.completed).length;
                  return (
                    <button
                      type="button"
                      key={value.date}
                      className={`${value.date === selectedDate ? "is-selected" : ""} ${done === items.length ? "is-complete" : ""}`}
                      onClick={() => setSelectedDate(value.date)}
                      aria-pressed={value.date === selectedDate}
                    >
                      <span className="day-nav-top">
                        <strong>{value.date.slice(5).replace("-", ".")}</strong>
                        <em className={`day-tag tag-${(value.day_tag || "R").toLowerCase()}`}>
                          {dayTagLabel(value.day_tag)}
                        </em>
                      </span>
                      <small>{value.weekday} · {done}/{items.length}</small>
                    </button>
                  );
                })}
              </nav>

              {day && (
                <>
                  <div className="plan-date-heading">
                    <button type="button" disabled={index <= 0} onClick={() => setSelectedDate(plan.days[index - 1].date)}>前一天</button>
                    <div>
                      <h2>{selectedDate.replaceAll("-", ".")} {day.weekday} · {day.day_type}</h2>
                      <span>
                        {day.phase} · {selectedDate === todayText() ? "今天" : `第 ${index + 1} / 13 天`} · 已完成 {dayCompleted}/{dayItems.length} 项
                      </span>
                    </div>
                    <button type="button" disabled={index >= plan.days.length - 1} onClick={() => setSelectedDate(plan.days[index + 1].date)}>后一天</button>
                  </div>

                  {day.note && <p className="plan-day-note">{day.note}</p>}

                  <div className="plan-groups">
                    {day.groups.map(group => (
                      <section className="plan-group" key={group.key} aria-labelledby={`plan-${group.key}`}>
                        <header>
                          <h2 id={`plan-${group.key}`}>{group.label}</h2>
                          <span>
                            {group.items.filter(item => !item.optional && item.completed).length}/
                            {group.items.filter(item => !item.optional).length} 必做完成
                          </span>
                          <p>{group.source}</p>
                        </header>
                        <ul className="plan-checklist">
                          {group.items.map(item => (
                            <li key={item.id} className={item.completed ? "is-checked" : ""}>
                              <label>
                                <input
                                  type="checkbox"
                                  checked={item.completed}
                                  disabled={Boolean(pending[item.id])}
                                  onChange={event => check(item, event.target.checked)}
                                />
                                <span>
                                  <strong>{item.title}</strong>
                                  <span className="plan-item-description">{item.description}</span>
                                </span>
                              </label>
                              <output aria-live="polite">{pending[item.id] ? "正在保存…" : messages[item.id]}</output>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>

                  <section className="sprint-day-notes" aria-labelledby="day-notes-title">
                    <div className="sprint-section-head">
                      <div>
                        <p>DAILY MISTAKES & NOTES</p>
                        <h2 id="day-notes-title">{selectedDate.slice(5).replace("-", ".")} 错题与复盘备注</h2>
                      </div>
                      <button type="button" className="primary-button" disabled={dayNoteSaving} onClick={saveDayNote}>
                        {dayNoteSaving ? "保存中…" : "保存备注"}
                      </button>
                    </div>
                    <textarea
                      rows="4"
                      maxLength="2000"
                      placeholder="记下今天卡壳的题型、408 薄弱概念、政治高频错点或明日微调…"
                      value={dayNoteDraft}
                      onChange={event => { setDayNoteDraft(event.target.value); setDayNoteMsg(""); }}
                    />
                    <div className="sprint-notes-foot">
                      <span>{dayNoteDraft.length} / 2000</span>
                      <output aria-live="polite">{dayNoteMsg}</output>
                    </div>
                  </section>
                </>
              )}
            </section>
          )}

          {activeTab === "dashboard" && (
            <section className="sprint-panel sprint-dashboard" aria-label="总控看板">
              <div className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>CORE DELIVERABLES</p>
                    <h2>一、核心冲刺任务量与实时完成进度（自动联动套卷记录）</h2>
                  </div>
                  <button type="button" onClick={() => setActiveTab("papers")}>去录入套卷进度 →</button>
                </div>
                <div className="sprint-table-wrap">
                  <table className="sprint-table">
                    <thead>
                      <tr>
                        <th>核心任务模块</th>
                        <th>计划总量</th>
                        <th>已完成</th>
                        <th>剩余量</th>
                        <th>完成进度</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.modules.map(mod => {
                        const pct = mod.plan ? Math.round((mod.done / mod.plan) * 100) : 0;
                        return (
                          <tr key={mod.key}>
                            <td>
                              <strong>{mod.label}</strong>
                              {mod.extra && <small className="sprint-subnote">{mod.extra}</small>}
                            </td>
                            <td>{mod.plan}</td>
                            <td className="is-accent">{mod.done}</td>
                            <td>{Math.max(0, mod.plan - mod.done)}</td>
                            <td>
                              <div className="sprint-bar-cell">
                                <progress value={mod.done} max={mod.plan} />
                                <span>{pct}%</span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="is-total-row">
                        <td><strong>核心交付任务合计</strong></td>
                        <td>{stats.totalModulePlan}</td>
                        <td className="is-accent">{stats.totalModuleDone}</td>
                        <td>{Math.max(0, stats.totalModulePlan - stats.totalModuleDone)}</td>
                        <td>
                          <div className="sprint-bar-cell">
                            <progress value={stats.totalModuleDone} max={stats.totalModulePlan} />
                            <span>{Math.round((stats.totalModuleDone / stats.totalModulePlan) * 100)}%</span>
                          </div>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>SCORE ANCHOR · BEIJING 22408</p>
                    <h2>二、各科冲刺分数锚定与模考均分对照（京区 22408）</h2>
                  </div>
                </div>
                <div className="sprint-table-wrap">
                  <table className="sprint-table">
                    <thead>
                      <tr>
                        <th>考试科目</th>
                        <th>卷面满分</th>
                        <th>冲刺目标分</th>
                        <th>防御底线分</th>
                        <th>当前模考均分</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(plan.score_targets || []).map(row => {
                        const mock = stats.subjectMockMap[row.key];
                        return (
                          <tr key={row.key}>
                            <td>
                              <strong>{row.label}</strong>
                              <small className="sprint-subnote">{row.mock_note}</small>
                            </td>
                            <td>{row.full_score}</td>
                            <td className="is-accent">{row.target_score}</td>
                            <td>{row.floor_score}</td>
                            <td><strong>{mock?.display || "待录入"}</strong></td>
                          </tr>
                        );
                      })}
                      <tr className="is-total-row">
                        <td><strong>总分合计</strong></td>
                        <td>{stats.fullSum}</td>
                        <td className="is-accent">{stats.targetSum}</td>
                        <td>{stats.floorSum}</td>
                        <td>
                          <strong>
                            {stats.totalEstimated !== null
                              ? `预估 ${formatScore(stats.totalEstimated)} 分`
                              : "四科均录入后自动汇总"}
                          </strong>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>NON-NEGOTIABLE RULES</p>
                    <h2>三、最后 13 天四条执行铁律</h2>
                  </div>
                </div>
                <ol className="sprint-rules-list">
                  {plan.guidelines.map((rule, idx) => (
                    <li key={rule}>
                      <span>0{idx + 1}</span>
                      <p>{rule}</p>
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          )}

          {activeTab === "papers" && (
            <section className="sprint-panel sprint-papers-panel" aria-label="套卷与肖八肖四追踪">
              <p className="study-page-note">
                填写客观题与大题得分并点击保存后，总分、目标差值、各科均分以及「总控看板」进度将自动联动更新。
              </p>

              <section className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>MATH II · 6 FULL PAPERS</p>
                    <h2>一、数学二 6 套全真模考成绩追踪（目标 105+ / 满分 150）</h2>
                  </div>
                  <span className="sprint-summary-badge">
                    均分：{stats.mathAvg === null ? "待录入" : `${formatScore(stats.mathAvg)} 分（${formatDelta(stats.mathAvg - 105)}）`}
                  </span>
                </div>
                <div className="sprint-paper-list">
                  {stats.mathPapers.map(paper => (
                    <PaperRowEditor key={paper.id} paper={paper} onSaved={handlePaperSaved} />
                  ))}
                </div>
              </section>

              <section className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>CS 408 · 2022–2025 PAST EXAMS</p>
                    <h2>二、408 近四年综合真题追踪（目标 115+ / 满分 150）</h2>
                  </div>
                  <span className="sprint-summary-badge">
                    均分：{stats.csAvg === null ? "待录入" : `${formatScore(stats.csAvg)} 分（${formatDelta(stats.csAvg - 115)}）`}
                  </span>
                </div>
                <div className="sprint-paper-list">
                  {stats.csPapers.map(paper => (
                    <PaperRowEditor key={paper.id} paper={paper} onSaved={handlePaperSaved} />
                  ))}
                </div>
              </section>

              <section className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>ENGLISH II · 2025 FULL SIMULATION</p>
                    <h2>三、英语二唯一一套全真模拟追踪（目标 72+ / 满分 100）</h2>
                  </div>
                  <span className="sprint-summary-badge">
                    成绩：{stats.engAvg === null ? "待录入" : `${formatScore(stats.engAvg)} 分（${formatDelta(stats.engAvg - 72)}）`}
                  </span>
                </div>
                <div className="sprint-paper-list">
                  {stats.engPapers.map(paper => (
                    <PaperRowEditor key={paper.id} paper={paper} onSaved={handlePaperSaved} />
                  ))}
                </div>
              </section>

              <section className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>POLITICS · XIAO 8 & XIAO 4</p>
                    <h2>四、政治肖八（剩余 6 套）& 肖四（4 套）刷题与大题背诵追踪</h2>
                  </div>
                  <span className="sprint-summary-badge">
                    选择均分：{stats.polChoiceAvg === null ? "待录入" : `${formatScore(stats.polChoiceAvg)} / 50`} · 肖四大题已滚熟 {stats.essayMastered}/4
                  </span>
                </div>
                <div className="sprint-paper-list">
                  {[...stats.xiao8Papers, ...stats.xiao4Papers].map(paper => (
                    <PaperRowEditor key={paper.id} paper={paper} onSaved={handlePaperSaved} />
                  ))}
                </div>
                <p className="sprint-card-foot">选择稳 35 + 京区肖四大题 28–30 = 稳守 63–65+</p>
              </section>
            </section>
          )}

          {activeTab === "guides" && (
            <section className="sprint-panel sprint-guides" aria-label="作息模板与英语二考场配速">
              <div className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>A / B DAILY RHYTHM</p>
                    <h2>一、每日作息与 A/B 日交替执行模板（对齐真实考场生物钟）</h2>
                  </div>
                </div>
                <div className="sprint-schedule-list">
                  {(plan.schedule_template || []).map(slot => (
                    <article
                      key={slot.time}
                      className={`sprint-slot-card ${slot.red_line.includes("21:00") ? "is-redline" : ""}`}
                    >
                      <div className="sprint-slot-head">
                        <strong>{slot.time}</strong>
                        <span>{slot.hours > 0 ? `有效 ${slot.hours}h` : "恢复 / 睡眠"} · {slot.rhythm}</span>
                      </div>
                      <div className="sprint-slot-cols">
                        <div>
                          <small>A 日（双数日：数二模考日）</small>
                          <p>{slot.day_a}</p>
                        </div>
                        <div>
                          <small>B 日（单数日：408 / 英二模考日）</small>
                          <p>{slot.day_b}</p>
                        </div>
                      </div>
                      <p className="sprint-slot-redline">红线提醒：{slot.red_line}</p>
                    </article>
                  ))}
                </div>
                <p className="sprint-card-foot">{plan.schedule_summary}</p>
              </div>

              <div className="sprint-card">
                <div className="sprint-section-head">
                  <div>
                    <p>DEC 11 · ENGLISH II PACING</p>
                    <h2>二、12月11日下午「唯一一套英语二真题 (2025年)」考场配速与硬要求</h2>
                  </div>
                </div>
                <div className="sprint-pacing-list">
                  {(plan.english_pacing || []).map(row => (
                    <article key={row.step} className="sprint-pacing-card">
                      <div className="sprint-pacing-head">
                        <strong>{row.step} · {row.module}</strong>
                        <span>
                          限时 <b>{row.minutes} 分钟</b>
                          {row.full_score > 0 ? ` · 满分 ${row.full_score} · 保底 ${row.floor_score}` : ""}
                        </span>
                      </div>
                      <p>{row.tips}</p>
                    </article>
                  ))}
                </div>
                <p className="sprint-card-foot">{plan.english_pacing_note}</p>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
