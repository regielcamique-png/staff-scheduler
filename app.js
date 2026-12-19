const grid = document.querySelector("#schedule-grid");
const weekLabel = document.querySelector("#week-label");
const staffCount = document.querySelector("#staff-count");
const errorMessage = document.querySelector("#error-message");
const adminPanel = document.querySelector("#admin-panel");
const adminToggle = document.querySelector("#admin-toggle");
const loginForm = document.querySelector("#login-form");
const adminContent = document.querySelector("#admin-content");
const authMessage = document.querySelector("#auth-message");
const adminLogout = document.querySelector("#admin-logout");

const today = new Date();
const mondayOf = (date) => {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
};

let weekStart = mondayOf(today);
let staff = [];
let shifts = [];
let departments = [];
let positions = [];
let client = null;
let adminSignedIn = false;
let refreshTimer;

const dayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const monthDayFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDateFormatter = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const colors = ["violet", "blue", "orange", "green", "pink"];

function formatTime(value) {
  const [hours, minutes] = value.slice(0, 5).split(":").map(Number);
  return timeFormatter.format(new Date(2000, 0, 1, hours, minutes));
}

function weekRangeLabel(start) {
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  if (start.getFullYear() === end.getFullYear() && start.getMonth() === end.getMonth()) {
    return `${monthDayFormatter.format(start)} – ${new Intl.DateTimeFormat(undefined, { day: "numeric", year: "numeric" }).format(end)}`;
  }
  return `${monthDayFormatter.format(start)} – ${fullDateFormatter.format(end)}`;
}

function makeDayHeader(date, offset) {
  const isToday = date.toDateString() === today.toDateString();
  const header = document.createElement("div");
  header.className = `day-heading${isToday ? " is-today" : ""}`;
  const day = document.createElement("span");
  day.textContent = dayFormatter.format(date);
  const number = document.createElement("strong");
  number.textContent = date.getDate();
  header.append(day, number);
  header.setAttribute("aria-label", `${dayFormatter.format(date)}, ${fullDateFormatter.format(date)}${isToday ? ", today" : ""}`);
  header.dataset.day = String(offset);
  return header;
}

function render() {
  grid.replaceChildren();
  weekLabel.textContent = weekRangeLabel(weekStart);
  staffCount.textContent = `${staff.length} ${staff.length === 1 ? "person" : "people"} · ${departments.length} groups`;
  const corner = document.createElement("div");
  corner.className = "grid-corner";
  corner.setAttribute("aria-hidden", "true");
  grid.append(corner);

  const weekDates = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + index);
    return date;
  });
  weekDates.forEach((date, index) => grid.append(makeDayHeader(date, index)));

  staff.forEach((person) => {
    const personCell = document.createElement("div");
    personCell.className = "person-cell";
    const avatar = document.createElement("span");
    avatar.className = `avatar avatar-${colors.includes(person.color) ? person.color : colors[0]}`;
    avatar.setAttribute("aria-hidden", "true");
    avatar.textContent = person.name.split(/\s+/).map((part) => part[0] || "").slice(0, 2).join("");
    const details = document.createElement("span");
    details.className = "person-details";
    const name = document.createElement("strong");
    name.textContent = person.name;
    const number = document.createElement("small");
    number.className = "staff-number";
    number.textContent = `#${person.staffNumber}`;
    const role = document.createElement("small");
    role.className = "person-role";
    role.textContent = person.role;
    details.append(name, number, role);
    personCell.append(avatar, details);
    grid.append(personCell);

    weekDates.forEach((date, day) => {
      const cell = document.createElement("div");
      cell.className = `shift-cell${date.toDateString() === today.toDateString() ? " is-today" : ""}`;
      const dayShifts = shifts.filter((shift) => shift.staffId === person.id && shift.day === day);
      if (dayShifts.length) {
        dayShifts.forEach((shift) => {
          const card = document.createElement("div");
          card.className = `shift shift-${colors.includes(person.color) ? person.color : colors[0]}`;
          const hours = document.createElement("strong");
          hours.textContent = `${formatTime(shift.start)} – ${formatTime(shift.end)}`;
          const location = document.createElement("span");
          location.className = "location";
          location.textContent = shift.location;
          card.append(hours, location);
          cell.append(card);
        });
      } else {
        const dayOff = document.createElement("span");
        dayOff.className = "day-off";
        dayOff.textContent = "OFF";
        dayOff.setAttribute("aria-label", "Day off");
        cell.append(dayOff);
      }
      grid.append(cell);
    });
  });
}

function showError(message) {
  errorMessage.hidden = false;
  errorMessage.textContent = message;
}

function clearError() {
  errorMessage.hidden = true;
  errorMessage.textContent = "";
}

function sortByName(items) {
  return [...items].sort((a, b) => a.name.localeCompare(b.name));
}

async function loadOnlineData() {
  const [departmentResult, positionResult, staffResult, shiftResult] = await Promise.all([
    client.from("departments").select("*").order("name"),
    client.from("positions").select("*").order("name"),
    client.from("staff").select("*, departments(name), positions(name)").order("name"),
    client.from("allocations").select("*, staff(name), departments(name), positions(name)")
  ]);
  for (const result of [departmentResult, positionResult, staffResult, shiftResult]) {
    if (result.error) throw result.error;
  }
  departments = departmentResult.data || [];
  positions = positionResult.data || [];
  staff = (staffResult.data || []).map((person) => ({
    id: person.id,
    staffNumber: person.staff_number,
    name: person.name,
    role: person.positions?.name || "Staff",
    color: person.color || "violet",
    positionId: person.position_id,
    departmentId: person.department_id
  }));
  shifts = (shiftResult.data || []).map((allocation) => ({
    id: allocation.id,
    staffId: allocation.staff_id,
    day: allocation.day_of_week,
    start: allocation.start_time,
    end: allocation.end_time,
    location: allocation.departments?.name || allocation.positions?.name || "Unassigned",
    positionId: allocation.position_id,
    departmentId: allocation.department_id
  })).sort((a, b) => a.day - b.day || a.start.localeCompare(b.start));
  render();
  if (adminSignedIn) renderAdminLists();
}

function normalizeLocalData(data) {
  departments = data.attractions.map((name, index) => ({ id: `local-dept-${index}`, name }));
  const roleNames = [...new Set(data.staff.map((person) => person.role))];
  positions = roleNames.map((name, index) => ({ id: `local-pos-${index}`, name }));
  staff = data.staff.map((person) => ({
    ...person,
    positionId: positions.find((position) => position.name === person.role)?.id,
    departmentId: departments[0]?.id
  }));
  shifts = data.shifts.map((shift) => ({
    ...shift,
    departmentId: departments.find((department) => department.name === shift.location)?.id
  }));
  render();
}

async function loadData() {
  clearError();
  if (client) {
    try {
      await loadOnlineData();
    } catch (error) {
      showError(`Could not load shared schedule data: ${error.message}. Check the Supabase setup or contact your manager.`);
    }
    return;
  }
  fetch("./schedule.json")
    .then((response) => {
      if (!response.ok) throw new Error(`Could not load schedule data (${response.status}).`);
      return response.json();
    })
    .then((data) => {
      if (!Array.isArray(data.staff) || !Array.isArray(data.attractions) || !Array.isArray(data.shifts)) {
        throw new Error("Schedule data is missing the staff, attractions, or shifts list.");
      }
      normalizeLocalData(data);
    })
    .catch((error) => showError(`${error.message} Please refresh or contact your manager.`));
}

function setAdminState(signedIn) {
  adminSignedIn = signedIn;
  loginForm.hidden = signedIn;
  adminContent.hidden = !signedIn;
  adminLogout.hidden = !signedIn;
  adminToggle.textContent = signedIn ? "Admin panel" : "Admin sign in";
}

function showAdminPanel() {
  adminPanel.hidden = !adminPanel.hidden;
}

adminToggle.addEventListener("click", showAdminPanel);
adminLogout.addEventListener("click", async () => {
  await client.auth.signOut();
  setAdminState(false);
  authMessage.textContent = "You are signed out.";
});
loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!client) {
    authMessage.textContent = "Admin sign-in is unavailable until Supabase is configured.";
    return;
  }
  authMessage.textContent = "Signing in…";
  const { error } = await client.auth.signInWithPassword({
    email: document.querySelector("#admin-email").value,
    password: document.querySelector("#admin-password").value
  });
  if (error) {
    authMessage.textContent = error.message;
    return;
  }
  const { data: sessionData } = await client.auth.getSession();
  if (sessionData.session?.user.app_metadata?.role !== "admin") {
    await client.auth.signOut();
    setAdminState(false);
    authMessage.textContent = "This account is not authorized as a Staffboard administrator.";
    return;
  }
  authMessage.textContent = "";
  setAdminState(true);
  await loadData();
});

function setOptions(select, items, selectedId, prompt) {
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = prompt;
  select.append(placeholder);
  sortByName(items).forEach((item) => {
    const option = document.createElement("option");
    option.value = item.id;
    option.textContent = item.name;
    option.selected = item.id === selectedId;
    select.append(option);
  });
}

function fillAdminOptions() {
  document.querySelectorAll('select[name="position_id"]').forEach((select) => setOptions(select, positions, "", "Choose a position"));
  document.querySelectorAll('select[name="department_id"]').forEach((select) => setOptions(select, departments, "", "Choose a group"));
  document.querySelectorAll('select[name="staff_id"]').forEach((select) => setOptions(select, staff, "", "Choose staff"));
}

function makeManagedItem(label, id, type, extra = "") {
  const item = document.createElement("li");
  const text = document.createElement("span");
  text.textContent = `${label}${extra ? ` · ${extra}` : ""}`;
  item.append(text);
  const actions = document.createElement("span");
  actions.className = "managed-actions";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = "Edit";
  edit.addEventListener("click", () => beginEdit(type, id));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "Delete";
  remove.addEventListener("click", () => deleteRecord(type, id));
  actions.append(edit, remove);
  item.append(actions);
  return item;
}

function renderAdminLists() {
  fillAdminOptions();
  const departmentList = document.querySelector("#department-list");
  const positionList = document.querySelector("#position-list");
  const staffList = document.querySelector("#staff-list");
  const allocationList = document.querySelector("#allocation-list");
  departmentList.replaceChildren(...departments.map((entry) => makeManagedItem(entry.name, entry.id, "department")));
  positionList.replaceChildren(...positions.map((entry) => makeManagedItem(entry.name, entry.id, "position")));
  staffList.replaceChildren(...staff.map((entry) => makeManagedItem(entry.name, entry.id, "staff", `${entry.staffNumber} · ${entry.role}`)));
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  allocationList.replaceChildren(...shifts.map((entry) => makeManagedItem(
    `${entry.staffName || staff.find((person) => person.id === entry.staffId)?.name || "Staff"} · ${days[entry.day]} ${formatTime(entry.start)}–${formatTime(entry.end)}`,
    entry.id,
    "allocation",
    entry.location
  )));
}

function getByType(type, id) {
  if (type === "department") return departments.find((item) => item.id === id);
  if (type === "position") return positions.find((item) => item.id === id);
  if (type === "staff") return staff.find((item) => item.id === id);
  return shifts.find((item) => item.id === id);
}

function beginEdit(type, id) {
  const form = document.querySelector(`#${type}-form`);
  const record = getByType(type, id);
  if (!form || !record) return;
  const values = {
    department: { id: record.id, name: record.name },
    position: { id: record.id, name: record.name },
    staff: { id: record.id, name: record.name, staff_number: record.staffNumber, position_id: record.positionId, department_id: record.departmentId, color: record.color },
    allocation: { id: record.id, staff_id: record.staffId, day_of_week: record.day, start_time: record.start, end_time: record.end, position_id: record.positionId, department_id: record.departmentId }
  }[type];
  Object.entries(values).forEach(([name, value]) => {
    if (form.elements[name]) form.elements[name].value = String(value ?? "");
  });
  form.querySelector(".cancel-edit").hidden = false;
}

function clearForm(form) {
  form.reset();
  form.elements.id.value = "";
  form.querySelector(".cancel-edit").hidden = true;
}

async function saveRecord(type, form) {
  if (!client || !adminSignedIn) throw new Error("Sign in as an administrator to make changes.");
  const values = Object.fromEntries(new FormData(form).entries());
  const id = values.id || undefined;
  let table;
  let payload;
  if (type === "department" || type === "position") {
    table = type === "department" ? "departments" : "positions";
    payload = { name: values.name.trim() };
  } else if (type === "staff") {
    table = "staff";
    payload = {
      name: values.name.trim(),
      staff_number: values.staff_number.trim(),
      position_id: values.position_id,
      department_id: values.department_id,
      color: values.color
    };
  } else {
    table = "allocations";
    payload = {
      staff_id: values.staff_id,
      day_of_week: Number(values.day_of_week),
      start_time: values.start_time,
      end_time: values.end_time,
      position_id: values.position_id,
      department_id: values.department_id
    };
  }
  const request = id
    ? client.from(table).update(payload).eq("id", id)
    : client.from(table).insert(payload);
  const { error } = await request;
  if (error) throw error;
  clearForm(form);
  await loadData();
}

async function deleteRecord(type, id) {
  if (!client || !adminSignedIn) return;
  if (!window.confirm("Delete this item? Existing related records may need to be removed first.")) return;
  const table = { department: "departments", position: "positions", staff: "staff", allocation: "allocations" }[type];
  const { error } = await client.from(table).delete().eq("id", id);
  if (error) {
    authMessage.textContent = error.message;
    return;
  }
  await loadData();
}

[
  ["department", "department-form"],
  ["position", "position-form"],
  ["staff", "staff-form"],
  ["allocation", "allocation-form"]
].forEach(([type, id]) => {
  const form = document.querySelector(`#${id}`);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await saveRecord(type, form);
      authMessage.textContent = "Saved and shared with your team.";
    } catch (error) {
      authMessage.textContent = error.message;
    }
  });
  form.querySelector(".cancel-edit").addEventListener("click", () => clearForm(form));
});

function moveWeek(amount) {
  weekStart.setDate(weekStart.getDate() + amount * 7);
  render();
}

document.querySelector("#previous-week").addEventListener("click", () => moveWeek(-1));
document.querySelector("#next-week").addEventListener("click", () => moveWeek(1));
document.querySelector("#today-button").addEventListener("click", () => {
  weekStart = mondayOf(today);
  render();
});

const supabaseUrl = window.STAFFBOARD_SUPABASE_URL;
const supabaseAnonKey = window.STAFFBOARD_SUPABASE_ANON_KEY;
const isConfigured = supabaseUrl && supabaseAnonKey
  && !supabaseUrl.includes("YOUR-PROJECT") && !supabaseAnonKey.includes("YOUR_SUPABASE");

async function initializeBackend() {
  if (!isConfigured) {
    adminToggle.title = "Configure Supabase to enable administrator tools.";
    authMessage.textContent = "Configure Supabase to enable shared online editing. The sample schedule is read-only.";
    await loadData();
    return;
  }
  try {
    if (!window.supabase?.createClient) {
      await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2";
        script.onload = resolve;
        script.onerror = () => reject(new Error("Could not load the Supabase client library."));
        document.head.append(script);
      });
    }
    if (!window.supabase?.createClient) throw new Error("The Supabase client library did not initialize.");
    client = window.supabase.createClient(supabaseUrl, supabaseAnonKey);
    const { data } = await client.auth.getSession();
    const isAdmin = data.session?.user.app_metadata?.role === "admin";
    setAdminState(isAdmin);
    if (isAdmin) authMessage.textContent = "Signed in as an administrator.";
    client.auth.onAuthStateChange((_event, session) => {
      setAdminState(session?.user.app_metadata?.role === "admin");
    });
    client.channel("schedule-updates")
      .on("postgres_changes", { event: "*", schema: "public" }, () => {
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(loadData, 250);
      })
      .subscribe();
    await loadData();
  } catch (error) {
    showError(`${error.message} Check the Supabase configuration and network connection.`);
  }
}

initializeBackend();
