const $ = (selector) => document.querySelector(selector);
const grid = $("#schedule-grid");
const toast = $("#toast");
const today = new Date();
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const COLORS = ["violet", "blue", "orange", "green", "pink"];
const STORE_KEY = "staffboard-demo-v2";

let client = null;
let demoMode = true;
let demoEditing = false;
let canManage = false;
let isSignedIn = false;
let data = { staff: [], departments: [], positions: [], shifts: [], attendance: [], revisions: [], audit: [] };
let rangeStart = mondayOf(today);
let selectedDate = new Date(today);
let rangeMode = "week";
let currentView = "dashboard";
let toastTimer;
let canManageSetup = false;

function mondayOf(date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
}
function isoDate(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function dateFromISO(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}
function dateAdd(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}
function formatTime(value) {
  if (!value) return "—";
  const [hours, minutes] = String(value).slice(0, 5).split(":").map(Number);
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(2000, 0, 1, hours, minutes));
}
function labelDate(date, options = { weekday: "short", month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat(undefined, options).format(date);
}
function notify(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function manager() {
  return canManage || demoEditing;
}
function canEditType(type) {
  return type === "allocation" ? manager() : canManageSetup || demoEditing;
}

async function loadDemo() {
  const stored = localStorage.getItem(STORE_KEY);
  if (stored) {
    try { data = JSON.parse(stored); return; } catch { localStorage.removeItem(STORE_KEY); }
  }
  const response = await fetch("./schedule.json");
  if (!response.ok) throw new Error(`Could not load sample schedule (${response.status}).`);
  const sample = await response.json();
  data.departments = sample.attractions.map((name, i) => ({ id: `demo-d-${i}`, name }));
  const roleNames = [...new Set(sample.staff.map((person) => person.role))];
  data.positions = roleNames.map((name, i) => ({ id: `demo-p-${i}`, name }));
  data.staff = sample.staff.map((person) => ({
    id: person.id, staff_number: person.staffNumber, name: person.name, color: person.color,
    role: person.role, position_id: data.positions.find((item) => item.name === person.role).id,
    department_id: data.departments[0].id
  }));
  data.shifts = sample.shifts.map((shift, i) => ({
    id: `demo-s-${i}`, staff_id: shift.staffId, day_of_week: shift.day, start_time: shift.start,
    end_time: shift.end, department_id: data.departments.find((d) => d.name === shift.location)?.id || data.departments[0].id,
    position_id: data.staff.find((p) => p.id === shift.staffId)?.position_id,
    frequency: "weekly", month_day: 1, start_date: null, end_date: null, break_minutes: 30,
    shift_status: "scheduled", notes: "", status: "published"
  }));
  data.attendance = [];
  data.revisions = [];
  data.audit = [];
  persistDemo();
}
function persistDemo() {
  if (demoMode) localStorage.setItem(STORE_KEY, JSON.stringify(data));
}
function normalizeOnline() {
  data.staff = data.staff.map((person) => ({
    ...person, role: person.positions?.name || "Staff", department: person.departments?.name || "Unassigned"
  }));
  data.shifts = data.shifts.map((shift) => ({
    ...shift, staffName: shift.staff?.name || data.staff.find((p) => p.id === shift.staff_id)?.name,
    location: shift.departments?.name || data.departments.find((d) => d.id === shift.department_id)?.name || "Unassigned"
  }));
}
async function loadOnline() {
  const canReadAttendance = canManage;
  const canReadAudit = canManageSetup;
  const resultSet = await Promise.all([
    client.from("departments").select("*").order("name"),
    client.from("positions").select("*").order("name"),
    client.from("staff").select("*, departments(name), positions(name)").order("name"),
    client.from("allocations").select("*, staff(name), departments(name), positions(name)").order("start_time"),
    canReadAttendance
      ? client.from("attendance").select("*").order("shift_date", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    client.from("schedule_revisions").select("*").order("created_at", { ascending: false }),
    canReadAudit
      ? client.from("audit_log").select("*").order("created_at", { ascending: false }).limit(80)
      : Promise.resolve({ data: [], error: null })
  ]);
  const [departments, positions, staff, shifts, attendance, revisions, audit] = resultSet;
  for (const result of resultSet) if (result.error) throw result.error;
  data = {
    departments: departments.data || [], positions: positions.data || [], staff: staff.data || [],
    shifts: shifts.data || [], attendance: attendance.data || [],
    revisions: revisions.data || [], audit: audit.data || []
  };
  normalizeOnline();
}
function setRole(session) {
  isSignedIn = Boolean(session);
  const role = session?.user?.app_metadata?.role;
  canManage = ["admin", "manager", "scheduler"].includes(role);
  canManageSetup = ["admin", "manager"].includes(role);
  $("#admin-toggle").textContent = session ? `${role || "Signed in"} · Sign out` : "Sign in";
  $("#admin-logout").hidden = !session;
  $("#mode-badge").textContent = session ? `LIVE · ${role || "member"}` : "LIVE · Read only";
  $("#setup-access").textContent = canManage ? `Signed in · ${role}` : "Manager access required";
  renderAll();
}
async function initialize() {
  const url = window.STAFFBOARD_SUPABASE_URL;
  const key = window.STAFFBOARD_SUPABASE_ANON_KEY;
  const configured = url && key && !url.includes("YOUR-PROJECT") && !key.includes("YOUR_SUPABASE");
  if (configured) {
    try {
      if (!window.supabase?.createClient) await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
        script.onload = resolve;
        script.onerror = () => reject(new Error("Could not load the Supabase client library."));
        document.head.append(script);
      });
      client = window.supabase.createClient(url, key);
      demoMode = false;
      const { data: sessionData } = await client.auth.getSession();
      setRole(sessionData.session);
      await loadOnline();
      renderAll();
      client.auth.onAuthStateChange((_event, session) => {
        setRole(session);
        loadOnline().then(renderAll).catch((error) => showError(error.message));
      });
      client.channel("staffboard-updates").on("postgres_changes", { event: "*", schema: "public" }, () => {
        loadOnline().then(renderAll).catch((error) => showError(error.message));
      }).subscribe();
      return;
    } catch (error) {
      showError(`Live data could not be loaded: ${error.message}. Check the Supabase project setup.`);
    }
  }
  demoMode = true;
  $("#mode-badge").textContent = "DEMO · This browser only";
  $("#admin-toggle").textContent = "Demo & sign in";
  $("#setup-access").textContent = "Local demo mode";
  $("#auth-message").textContent = "Supabase is not configured. Try local demo editing to explore; changes stay in this browser.";
  await loadDemo();
  renderAll();
}
function showError(message) {
  const element = $("#error-message");
  element.textContent = message;
  element.hidden = false;
}
function navTo(view) {
  currentView = view;
  document.querySelectorAll(".nav-link").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  document.querySelectorAll(".view").forEach((section) => section.classList.toggle("active", section.id === `view-${view}`));
  if (view === "reports") renderReports();
}
document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => navTo(button.dataset.view)));
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => navTo(button.dataset.go)));

function occursOn(shift, date) {
  const dateKey = isoDate(date);
  if (shift.start_date && dateKey < shift.start_date) return false;
  if (shift.end_date && dateKey > shift.end_date) return false;
  const mondayDay = (date.getDay() + 6) % 7;
  if (shift.frequency === "daily") return true;
  if (shift.frequency === "monthly") return date.getDate() === Number(shift.month_day || 1);
  return mondayDay === Number(shift.day_of_week);
}
function publishedShiftsOn(date) {
  const weekStart = isoDate(mondayOf(date));
  const revision = data.revisions
    .filter((item) => item.week_start === weekStart)
    .sort((a, b) => b.revision_number - a.revision_number)[0];
  return (revision?.snapshot || [])
    .filter((shift) => shift.date === isoDate(date))
    .map((shift) => ({
      id: shift.shift_id,
      staff_id: shift.staff_id,
      staffName: shift.staff_name,
      date: shift.date,
      start_time: shift.start_time,
      end_time: shift.end_time,
      department_id: shift.department_id,
      position_id: shift.position_id,
      break_minutes: shift.break_minutes,
      notes: shift.notes,
      shift_status: shift.status,
      location: shift.location || data.departments.find((department) => department.id === shift.department_id)?.name || "Unassigned"
    }));
}
function shiftsOn(date) {
  const source = client && !manager()
    ? publishedShiftsOn(date)
    : data.shifts.filter((shift) => occursOn(shift, date) && shift.shift_status !== "cancelled");
  return source
    .map((shift) => ({ ...shift, date: isoDate(date), staffName: shift.staffName || data.staff.find((p) => p.id === shift.staff_id)?.name || "Unassigned" }))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
}
function rangeDates() {
  if (rangeMode === "day") return [new Date(rangeStart)];
  if (rangeMode === "month") {
    const first = new Date(rangeStart.getFullYear(), rangeStart.getMonth(), 1);
    const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    return Array.from({ length: count }, (_, i) => dateAdd(first, i));
  }
  return Array.from({ length: 7 }, (_, i) => dateAdd(rangeStart, i));
}
function rangeText() {
  if (rangeMode === "day") return labelDate(rangeStart, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  if (rangeMode === "month") return labelDate(rangeStart, { month: "long", year: "numeric" });
  const end = dateAdd(rangeStart, 6);
  return `${labelDate(rangeStart, { month: "short", day: "numeric" })} – ${labelDate(end, { month: "short", day: "numeric", year: "numeric" })}`;
}
function shiftCard(shift) {
  const card = document.createElement("article");
  const staff = data.staff.find((person) => person.id === shift.staff_id);
  card.className = `shift-card color-${COLORS.includes(staff?.color) ? staff.color : "violet"}`;
  const status = shift.shift_status || "scheduled";
  card.innerHTML = `<div class="shift-card-top"><strong>${esc(shift.staffName || staff?.name)}</strong><span class="shift-status ${esc(status)}">${esc(status.replace("_", " "))}</span></div>
    <span class="shift-time">${esc(formatTime(shift.start_time))}–${esc(formatTime(shift.end_time))}</span>
    <span class="shift-meta">${esc(shift.location || data.departments.find((d) => d.id === shift.department_id)?.name || "Unassigned")} · ${esc(staff?.role || data.positions.find((p) => p.id === shift.position_id)?.name || "Staff")}</span>
    <span class="shift-meta">${Number(shift.break_minutes || 0)} min break${shift.notes ? ` · ${esc(shift.notes)}` : ""}</span>`;
  if (canEditType("allocation")) {
    const actions = document.createElement("div");
    actions.className = "shift-actions";
    const edit = document.createElement("button");
    edit.type = "button"; edit.textContent = "Edit"; edit.addEventListener("click", () => beginEdit("allocation", shift.id));
    const remove = document.createElement("button");
    remove.type = "button"; remove.textContent = "Delete"; remove.addEventListener("click", () => deleteRecord("allocation", shift.id));
    actions.append(edit, remove);
    card.append(actions);
  }
  return card;
}
function selectedShifts(date) {
  const query = $("#schedule-search").value.trim().toLowerCase();
  const departmentId = $("#group-filter").value;
  return shiftsOn(date).filter((shift) => {
    const staff = data.staff.find((person) => person.id === shift.staff_id);
    return (!departmentId || shift.department_id === departmentId) &&
      (!query || `${staff?.name || ""} ${staff?.role || ""} ${shift.location || ""}`.toLowerCase().includes(query));
  });
}
function detectConflicts(dates) {
  const conflicts = [];
  for (const date of dates) {
    const assigned = shiftsOn(date);
    const byStaff = new Map();
    for (const shift of assigned) {
      const list = byStaff.get(shift.staff_id) || [];
      list.push(shift); byStaff.set(shift.staff_id, list);
    }
    for (const [staffId, list] of byStaff) {
      list.sort((a, b) => a.start_time.localeCompare(b.start_time));
      let latestEnd = list[0]?.end_time;
      for (let i = 1; i < list.length; i++) {
        if (list[i].start_time < latestEnd) {
          conflicts.push(`${data.staff.find((p) => p.id === staffId)?.name || "Staff"} has overlapping shifts on ${labelDate(date)}.`);
        }
        if (list[i].end_time > latestEnd) latestEnd = list[i].end_time;
      }
    }
  }
  return conflicts;
}
function renderSchedule() {
  const dates = rangeDates();
  $("#schedule-date").value = isoDate(selectedDate);
  $("#range-label").textContent = rangeText();
  grid.replaceChildren();
  const conflictList = detectConflicts(dates);
  $("#conflict-summary").textContent = conflictList.length ? `⚠ ${conflictList.length} conflict${conflictList.length === 1 ? "" : "s"} · ${conflictList.slice(0, 2).join(" ")}` : "No conflicts detected";
  if (rangeMode === "week") {
    grid.className = "schedule-grid weekly-grid";
    const people = data.staff.filter((person) => {
      const query = $("#schedule-search").value.trim().toLowerCase();
      return (!query || `${person.name} ${person.role}`.toLowerCase().includes(query)) &&
        (!$("#group-filter").value || person.department_id === $("#group-filter").value);
    }).sort((a, b) => (a.department || data.departments.find((d) => d.id === a.department_id)?.name || "").localeCompare(b.department || "") || a.name.localeCompare(b.name));
    const corner = document.createElement("div"); corner.className = "grid-corner"; corner.textContent = "TEAM"; grid.append(corner);
    dates.forEach((date) => {
      const head = document.createElement("div"); head.className = `day-heading${isoDate(date) === isoDate(today) ? " is-today" : ""}`;
      head.innerHTML = `<span>${esc(labelDate(date, { weekday: "short" }))}</span><strong>${date.getDate()}</strong>`; grid.append(head);
    });
    let lastGroup = "";
    let currentGroupRows = [];
    people.forEach((person) => {
      const group = person.department || data.departments.find((d) => d.id === person.department_id)?.name || "Unassigned";
      if (group !== lastGroup) {
        const label = document.createElement("button");
        label.type = "button";
        label.className = "group-row";
        label.style.gridColumn = "1 / -1";
        label.setAttribute("aria-expanded", "true");
        label.textContent = `▾ ${group}`;
        const groupRows = [];
        label.addEventListener("click", () => {
          const collapsed = label.getAttribute("aria-expanded") === "true";
          label.setAttribute("aria-expanded", String(!collapsed));
          label.textContent = `${collapsed ? "▸" : "▾"} ${group}`;
          groupRows.forEach((row) => { row.hidden = collapsed; });
        });
        grid.append(label);
        lastGroup = group;
        currentGroupRows = groupRows;
      }
      const personCell = document.createElement("div"); personCell.className = "person-cell";
      personCell.innerHTML = `<span class="avatar avatar-${esc(COLORS.includes(person.color) ? person.color : "violet")}">${esc(person.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join(""))}</span><span class="person-details"><strong>${esc(person.name)}</strong><small>${esc(person.role || "")}</small></span>`;
      grid.append(personCell);
      currentGroupRows.push(personCell);
      dates.forEach((date) => {
        const cell = document.createElement("div"); cell.className = "shift-cell";
        selectedShifts(date).filter((shift) => shift.staff_id === person.id).forEach((shift) => cell.append(shiftCard(shift)));
        if (!cell.children.length) { const off = document.createElement("span"); off.className = "day-off"; off.textContent = "OFF"; cell.append(off); }
        grid.append(cell);
        currentGroupRows.push(cell);
      });
    });
  } else {
    grid.className = "schedule-grid list-grid";
    const head = document.createElement("div"); head.className = "list-heading"; head.textContent = rangeMode === "day" ? "SHIFT" : "DATE & SHIFT"; grid.append(head);
    dates.forEach((date) => {
      const shifts = selectedShifts(date);
      if (!shifts.length) return;
      const dateLabel = document.createElement("div"); dateLabel.className = "list-date";
      dateLabel.textContent = `${labelDate(date, { weekday: "long", month: "short", day: "numeric" })} · ${shifts.length} shifts`; grid.append(dateLabel);
      const row = document.createElement("div"); row.className = "list-shifts";
      shifts.forEach((shift) => row.append(shiftCard(shift))); grid.append(row);
    });
    if (grid.children.length === 1) { const empty = document.createElement("p"); empty.className = "empty-state"; empty.textContent = "No shifts match this date and filter."; grid.append(empty); }
  }
  const revision = data.revisions
    .filter((item) => item.week_start === isoDate(mondayOf(rangeStart)))
    .sort((a, b) => b.revision_number - a.revision_number)[0];
  const changedSincePublish = manager() && revision && snapshotSignature(makeScheduleSnapshot(mondayOf(rangeStart))) !== snapshotSignature(revision.snapshot || []);
  $("#publish-status").textContent = revision
    ? `${changedSincePublish ? "Draft changes · " : "Published · "}v${revision.revision_number}`
    : manager() ? "Draft · Not published" : "Not published";
  $("#publish-status").classList.toggle("published", Boolean(revision));
  $("#publish-button").disabled = !manager() || !changedSincePublish && Boolean(revision);
}
function renderDashboard() {
  const week = Array.from({ length: 7 }, (_, i) => dateAdd(mondayOf(today), i));
  const thisWeek = week.flatMap(shiftsOn);
  const hours = thisWeek.reduce((sum, shift) => {
    const duration = (minutes(shift.end_time) - minutes(shift.start_time)) / 60;
    return sum + Math.max(0, duration - Number(shift.break_minutes || 0) / 60);
  }, 0);
  $("#metric-staff").textContent = data.staff.length;
  $("#metric-shifts").textContent = thisWeek.length;
  $("#metric-hours").textContent = `${hours.toFixed(1)}h`;
  $("#metric-status").textContent = data.revisions.some((r) => r.week_start === isoDate(mondayOf(today))) ? "Published" : "Draft";
  const conflictCount = detectConflicts(week).length;
  $("#metric-status-note").textContent = conflictCount ? `${conflictCount} overlap warning(s)` : "No overlapping shifts";
  const todays = shiftsOn(today);
  const todayList = $("#today-list"); todayList.replaceChildren();
  if (!todays.length) todayList.innerHTML = '<p class="empty-state">No shifts scheduled today.</p>';
  todays.slice(0, 7).forEach((shift) => {
    const item = document.createElement("div"); item.className = "compact-item";
    item.innerHTML = `<span><strong>${esc(shift.staffName)}</strong><small>${esc(shift.location)}</small></span><b>${esc(formatTime(shift.start_time))}</b>`; todayList.append(item);
  });
  const attendanceList = $("#attendance-summary"); attendanceList.replaceChildren();
  const recent = data.attendance.slice(0, 5);
  if (!recent.length) attendanceList.innerHTML = '<p class="empty-state">Attendance entries will appear here.</p>';
  recent.forEach((record) => {
    const shift = data.shifts.find((s) => s.id === record.allocation_id);
    const person = data.staff.find((p) => p.id === shift?.staff_id);
    const item = document.createElement("div"); item.className = "compact-item";
    item.innerHTML = `<span><strong>${esc(person?.name || "Team member")}</strong><small>${esc(record.shift_date)}</small></span><b class="attendance-${esc(record.status)}">${esc(record.status)}</b>`; attendanceList.append(item);
  });
}
function minutes(value) {
  const [hour, minute] = String(value || "00:00").slice(0, 5).split(":").map(Number);
  return hour * 60 + minute;
}
function renderOptions() {
  const group = $("#group-filter"); const selected = group.value;
  group.replaceChildren(new Option("All departments", ""));
  data.departments.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((department) => group.add(new Option(department.name, department.id)));
  group.value = selected;
  const setSelect = (select, items, prompt, selectedValue = "") => {
    select.replaceChildren(new Option(prompt, ""));
    items.slice().sort((a, b) => a.name.localeCompare(b.name)).forEach((item) => select.add(new Option(item.name, item.id)));
    if (selectedValue) select.value = selectedValue;
  };
  document.querySelectorAll('select[name="position_id"]').forEach((select) => setSelect(select, data.positions, "Choose position", select.value));
  document.querySelectorAll('select[name="department_id"]').forEach((select) => setSelect(select, data.departments, "Choose department", select.value));
  document.querySelectorAll('select[name="staff_id"]').forEach((select) => setSelect(select, data.staff, "Choose staff", select.value));
  const attendanceSelect = $('select[name="allocation_id"]');
  if (attendanceSelect) {
    const date = $("#attendance-date").value || isoDate(today);
    attendanceSelect.replaceChildren(new Option("Choose a shift", ""));
    shiftsOn(dateFromISO(date)).forEach((shift) => attendanceSelect.add(new Option(`${shift.staffName} · ${formatTime(shift.start_time)}–${formatTime(shift.end_time)}`, shift.id)));
  }
}
function managedItem(label, id, type, extra = "") {
  const li = document.createElement("li"); const text = document.createElement("span");
  text.textContent = `${label}${extra ? ` · ${extra}` : ""}`; li.append(text);
  if (canEditType(type)) {
    const actions = document.createElement("span"); actions.className = "managed-actions";
    for (const action of ["Edit", "Delete"]) {
      const button = document.createElement("button"); button.type = "button"; button.textContent = action;
      button.addEventListener("click", () => action === "Edit" ? beginEdit(type, id) : deleteRecord(type, id)); actions.append(button);
    }
    li.append(actions);
  }
  return li;
}
function renderSetup() {
  renderOptions();
  $("#setup-access").textContent = demoEditing ? "Local demo editor · changes are browser-only" : canManageSetup ? "Authorized manager" : manager() ? "Schedule editor · manager access needed for staff setup" : "Manager access required";
  for (const [type, selector, items] of [["department", "#department-list", data.departments], ["position", "#position-list", data.positions,], ["staff", "#staff-list", data.staff]]) {
    const list = $(selector); list.replaceChildren(...items.map((item) => managedItem(item.name, item.id, type, type === "staff" ? `${item.staff_number} · ${item.role}` : "")));
  }
  const days = DAY_NAMES;
  $("#allocation-list").replaceChildren(...data.shifts.map((shift) => {
    const person = data.staff.find((p) => p.id === shift.staff_id);
    const frequency = shift.frequency || "weekly";
    const recur = frequency === "weekly" ? days[shift.day_of_week] : frequency === "monthly" ? `Day ${shift.month_day} monthly` : "Daily";
    return managedItem(`${person?.name || "Staff"} · ${recur} · ${formatTime(shift.start_time)}–${formatTime(shift.end_time)}`, shift.id, "allocation",
      `${data.departments.find((d) => d.id === shift.department_id)?.name || "Unassigned"} · ${shift.shift_status || "scheduled"}`);
  }));
  document.querySelectorAll(".management-form").forEach((form) => {
    const editable = canEditType(form.getAttribute("id").replace("-form", ""));
    form.querySelectorAll("input,select,button").forEach((control) => { if (!control.classList.contains("cancel-edit")) control.disabled = !editable; });
  });
  $("#add-shift").disabled = !manager();
}
function renderReports() {
  const date = $("#attendance-date").value || isoDate(today);
  $("#attendance-date").value = date;
  renderOptions();
  const records = data.attendance.filter((record) => record.shift_date === date);
  const scheduled = shiftsOn(dateFromISO(date));
  const recordedIds = new Set(records.map((record) => record.allocation_id));
  const metrics = [
    ["Scheduled shifts", scheduled.length],
    ["Attendance recorded", records.length],
    ["Present / late", records.filter((record) => ["present", "late", "on_duty"].includes(record.status)).length],
    ["Missing records", scheduled.filter((shift) => !recordedIds.has(shift.id)).length]
  ];
  $("#report-stats").replaceChildren(...metrics.map(([label, value]) => {
    const card = document.createElement("article");
    card.className = "report-stat";
    card.innerHTML = `<span>${esc(label)}</span><strong>${esc(value)}</strong>`;
    return card;
  }));
  const rows = $("#report-rows"); rows.replaceChildren();
  $("#report-caption").textContent = `${records.length} attendance record(s) · ${date}. Missing records are not treated as absences.`;
  records.forEach((record) => {
    const shift = data.shifts.find((item) => item.id === record.allocation_id);
    const person = data.staff.find((item) => item.id === shift?.staff_id);
    const scheduled = shift ? `${formatTime(shift.start_time)}–${formatTime(shift.end_time)}` : "—";
    const actual = `${formatTime(record.check_in)}–${formatTime(record.check_out)}`;
    const variance = shift && record.check_in ? `${minutes(record.check_in) - minutes(shift.start_time)} min` : "—";
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${esc(record.shift_date)}</td><td>${esc(person?.name || "Unknown")}</td><td>${esc(scheduled)}</td><td>${esc(actual)}</td><td><span class="attendance-${esc(record.status)}">${esc(record.status)}</span></td><td>${esc(variance)}</td>`;
    rows.append(tr);
  });
  if (!rows.children.length) rows.innerHTML = '<tr><td colspan="6" class="empty-state">No attendance recorded for this date.</td></tr>';
  $("#attendance-form").querySelectorAll("input,select,button").forEach((control) => { control.disabled = !manager(); });
}
function renderHistory() {
  const revisions = $("#revision-list"); revisions.replaceChildren();
  if (!data.revisions.length) revisions.innerHTML = '<p class="empty-state">No published schedule revisions yet.</p>';
  data.revisions.forEach((revision) => {
    const item = document.createElement("article"); item.className = "history-item";
    item.innerHTML = `<strong>Week of ${esc(revision.week_start)} · v${esc(revision.revision_number)}</strong><small>${esc(revision.created_at || "")}</small><p>${esc(revision.summary || `${(revision.snapshot || []).length} shift entries captured`)}</p>`;
    revisions.append(item);
  });
  const audit = $("#audit-list"); audit.replaceChildren();
  if (!data.audit.length) audit.innerHTML = '<p class="empty-state">No audit activity yet.</p>';
  data.audit.slice(0, 40).forEach((event) => {
    const item = document.createElement("article"); item.className = "history-item";
    item.innerHTML = `<strong>${esc(event.action)} · ${esc(event.table_name)}</strong><small>${esc(event.created_at || "")}${event.actor ? ` · ${esc(event.actor)}` : ""}</small><p>Record ${esc(event.record_id || "")}</p>`;
    audit.append(item);
  });
}
function renderAll() {
  renderOptions();
  renderSchedule();
  renderDashboard();
  renderSetup();
  renderReports();
  renderHistory();
}
function shiftWeek(amount) {
  if (rangeMode === "day") selectedDate = dateAdd(selectedDate, amount);
  else if (rangeMode === "month") selectedDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + amount, 1);
  else selectedDate = dateAdd(selectedDate, amount * 7);
  rangeStart = rangeMode === "week" ? mondayOf(selectedDate) : new Date(selectedDate);
  renderSchedule();
}
$("#previous-period").addEventListener("click", () => shiftWeek(-1));
$("#next-period").addEventListener("click", () => shiftWeek(1));
$("#today-button").addEventListener("click", () => { selectedDate = new Date(today); rangeStart = rangeMode === "week" ? mondayOf(today) : new Date(today); renderSchedule(); });
$("#schedule-date").addEventListener("change", (event) => {
  selectedDate = dateFromISO(event.target.value);
  rangeStart = rangeMode === "week" ? mondayOf(selectedDate) : new Date(selectedDate);
  renderSchedule();
});
$("#range-mode").addEventListener("change", (event) => {
  rangeMode = event.target.value;
  rangeStart = rangeMode === "week" ? mondayOf(selectedDate) : new Date(selectedDate);
  renderSchedule();
});
$("#schedule-search").addEventListener("input", renderSchedule);
$("#group-filter").addEventListener("change", renderSchedule);

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}
function findByType(type, id) {
  const map = { department: data.departments, position: data.positions, staff: data.staff, allocation: data.shifts };
  return map[type]?.find((item) => item.id === id);
}
function beginEdit(type, id) {
  if (!canEditType(type)) return;
  const form = $(`#${type}-form`);
  const item = findByType(type, id);
  if (!form || !item) return;
  const values = type === "department" || type === "position" ? item : item;
  for (const [name, value] of Object.entries(values)) {
    if (form.elements[name]) form.elements[name].value = String(value ?? "");
  }
  form.querySelector(".cancel-edit").hidden = false;
  form.scrollIntoView({ behavior: "smooth", block: "center" });
}
function clearForm(form) {
  form.reset();
  if (form.elements.id) form.elements.id.value = "";
  const cancel = form.querySelector(".cancel-edit");
  if (cancel) cancel.hidden = true;
}
function audit(action, table, id) {
  data.audit.unshift({ action, table_name: table, record_id: String(id), created_at: new Date().toISOString(), actor: demoEditing ? "Local demo editor" : "Authorized user" });
  persistDemo();
}
async function saveRecord(type, form) {
  if (!canEditType(type)) throw new Error("An authorized role is required for this change.");
  const values = formValues(form);
  const id = values.id || undefined;
  let table;
  let payload;
  if (type === "department" || type === "position") {
    table = type === "department" ? "departments" : "positions";
    payload = { name: values.name.trim() };
  } else if (type === "staff") {
    table = "staff";
    payload = { name: values.name.trim(), staff_number: values.staff_number.trim(), position_id: values.position_id, department_id: values.department_id, color: values.color };
  } else {
    table = "allocations";
    payload = {
      staff_id: values.staff_id, frequency: values.frequency || "weekly",
      day_of_week: Number(values.day_of_week), month_day: Number(values.month_day || 1),
      start_date: values.start_date || null, end_date: values.end_date || null,
      start_time: values.start_time, end_time: values.end_time, break_minutes: Number(values.break_minutes || 0),
      position_id: values.position_id, department_id: values.department_id, shift_status: values.shift_status || "scheduled",
      notes: values.notes || "", status: "draft"
    };
  }
  if (payload.end_time && payload.start_time >= payload.end_time) throw new Error("Shift end time must be after start time.");
  if (payload.start_date && payload.end_date && payload.end_date < payload.start_date) throw new Error("End date must be on or after start date.");
  if (demoMode) {
    const list = type === "department" ? data.departments : type === "position" ? data.positions : type === "staff" ? data.staff : data.shifts;
    if (id) Object.assign(list.find((item) => item.id === id), payload);
    else list.push({ id: `demo-${type}-${crypto.randomUUID()}`, ...payload });
    audit(id ? "UPDATE" : "INSERT", table, id || list.at(-1).id);
  } else {
    const request = id ? client.from(table).update(payload).eq("id", id) : client.from(table).insert(payload);
    const { error } = await request;
    if (error) throw error;
  }
  clearForm(form);
  if (!demoMode) await loadOnline();
  renderAll();
  notify("Saved successfully.");
}
async function deleteRecord(type, id) {
  if (!canEditType(type) || !window.confirm("Delete this record?")) return;
  const table = { department: "departments", position: "positions", staff: "staff", allocation: "allocations" }[type];
  if (demoMode) {
    const list = type === "department" ? data.departments : type === "position" ? data.positions : type === "staff" ? data.staff : data.shifts;
    const index = list.findIndex((item) => item.id === id);
    if (index >= 0) list.splice(index, 1);
    audit("DELETE", table, id);
  } else {
    const { error } = await client.from(table).delete().eq("id", id);
    if (error) { notify(error.message); return; }
    await loadOnline();
  }
  renderAll();
}
for (const type of ["department", "position", "staff", "allocation"]) {
  const form = $(`#${type}-form`);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try { await saveRecord(type, form); } catch (error) { notify(error.message); }
  });
  form.querySelector(".cancel-edit").addEventListener("click", () => clearForm(form));
}
$("#add-shift").addEventListener("click", () => { navTo("setup"); $("#allocation-form").scrollIntoView({ behavior: "smooth", block: "center" }); });

function makeScheduleSnapshot(weekStart) {
  return Array.from({ length: 7 }, (_, i) => dateAdd(weekStart, i))
    .flatMap((date) => shiftsOn(date).map((shift) => ({
      shift_id: shift.id, date: isoDate(date), staff_id: shift.staff_id, staff_name: shift.staffName,
      start_time: shift.start_time, end_time: shift.end_time, department_id: shift.department_id,
      position_id: shift.position_id, break_minutes: Number(shift.break_minutes || 0),
      notes: shift.notes || "", status: shift.shift_status || "scheduled", location: shift.location || data.departments.find((d) => d.id === shift.department_id)?.name || "Unassigned"
    })));
}
function snapshotSignature(snapshot) {
  return snapshot.map((shift) => JSON.stringify([
    shift.shift_id, shift.date, shift.staff_id, shift.start_time, shift.end_time,
    shift.department_id, shift.position_id, shift.break_minutes, shift.notes, shift.status
  ])).sort().join("\n");
}
$("#publish-button").addEventListener("click", async () => {
  if (!manager()) return;
  const weekStart = isoDate(mondayOf(rangeStart));
  const snapshot = makeScheduleSnapshot(mondayOf(rangeStart));
  const summary = `${snapshot.length} shift occurrences for the week of ${weekStart}`;
  if (!window.confirm(`Publish this schedule?\n\n${summary}\n\nThis becomes the official schedule visible to staff.`)) return;
  const revisionNumber = data.revisions.filter((revision) => revision.week_start === weekStart).length + 1;
  const revision = { week_start: weekStart, week_end: isoDate(dateAdd(mondayOf(rangeStart), 6)), revision_number: revisionNumber, snapshot, summary, created_at: new Date().toISOString() };
  if (demoMode) { data.revisions.unshift({ ...revision, id: `demo-r-${crypto.randomUUID()}` }); audit("PUBLISH", "schedule_revisions", revisionNumber); }
  else {
    const { error } = await client.from("schedule_revisions").insert(revision);
    if (error) { notify(error.message); return; }
    await loadOnline();
  }
  renderAll(); notify(`Schedule published · revision ${revisionNumber}.`);
});

$("#attendance-date").value = isoDate(today);
$("#attendance-date").addEventListener("change", () => { renderOptions(); renderReports(); });
$("#attendance-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!manager()) return;
  const values = formValues(event.currentTarget);
  const row = { allocation_id: values.allocation_id, shift_date: $("#attendance-date").value, check_in: values.check_in || null, check_out: values.check_out || null, status: values.status, notes: values.notes || "" };
  if (row.check_in && row.check_out && row.check_out < row.check_in) { notify("Check-out must be later than check-in."); return; }
  if (demoMode) {
    const existing = data.attendance.find((record) => record.allocation_id === row.allocation_id && record.shift_date === row.shift_date);
    if (existing) Object.assign(existing, row); else data.attendance.unshift({ ...row, id: `demo-att-${crypto.randomUUID()}`, created_at: new Date().toISOString() });
    audit(existing ? "UPDATE" : "INSERT", "attendance", row.allocation_id);
  } else {
    const { error } = await client.from("attendance").upsert(row, { onConflict: "allocation_id,shift_date" });
    if (error) { notify(error.message); return; }
    await loadOnline();
  }
  renderAll(); notify("Attendance saved.");
});
$("#export-csv").addEventListener("click", () => {
  const rows = [["date", "staff", "staff_number", "scheduled_start", "scheduled_end", "check_in", "check_out", "status", "notes"]];
  data.attendance.slice().sort((a, b) => a.shift_date.localeCompare(b.shift_date)).forEach((record) => {
    const shift = data.shifts.find((item) => item.id === record.allocation_id);
    const person = data.staff.find((item) => item.id === shift?.staff_id);
    rows.push([record.shift_date, person?.name || "", person?.staff_number || "", shift?.start_time || "", shift?.end_time || "", record.check_in || "", record.check_out || "", record.status || "", record.notes || ""]);
  });
  const csv = rows.map((row) => row.map((field) => {
    const text = String(field);
    const safeText = /^[\u0000-\u0020]*[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safeText.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); link.download = `staffboard-attendance-${isoDate(today)}.csv`; link.click(); URL.revokeObjectURL(link.href);
});

$("#admin-toggle").addEventListener("click", async () => {
  if (!demoMode && isSignedIn) { await client.auth.signOut(); return; }
  $("#login-panel").hidden = !$("#login-panel").hidden;
});
$("#close-login").addEventListener("click", () => { $("#login-panel").hidden = true; });
$("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) { $("#auth-message").textContent = "Supabase is not configured; no live account can sign in."; return; }
  $("#auth-message").textContent = "Signing in…";
  const { data: signedIn, error } = await client.auth.signInWithPassword({ email: $("#admin-email").value, password: $("#admin-password").value });
  if (error) { $("#auth-message").textContent = error.message; return; }
  const role = signedIn.user.app_metadata?.role;
  if (!["admin", "manager", "scheduler"].includes(role)) {
    await client.auth.signOut();
    $("#auth-message").textContent = "Your account does not have a scheduling role.";
    return;
  }
  $("#auth-message").textContent = "";
  $("#login-panel").hidden = true;
});
$("#demo-admin").addEventListener("click", () => {
  if (!demoMode) { $("#auth-message").textContent = "Local demo editing is available only when Supabase is not configured."; return; }
  demoEditing = !demoEditing;
  $("#demo-admin").textContent = demoEditing ? "Turn off local demo editing" : "Try local demo editing";
  $("#auth-message").textContent = demoEditing ? "Demo editor enabled. Changes persist only in this browser." : "Demo editing disabled.";
  renderAll();
});
$("#admin-logout").addEventListener("click", async () => { if (client) await client.auth.signOut(); });

renderAll();
initialize().catch((error) => showError(error.message));
