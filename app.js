const grid = document.querySelector("#schedule-grid");
const weekLabel = document.querySelector("#week-label");
const staffCount = document.querySelector("#staff-count");
const errorMessage = document.querySelector("#error-message");

const today = new Date();
const mondayOf = (date) => {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return monday;
};

let weekStart = mondayOf(today);
let staff = [];
let shifts = [];
let attractions = [];

const dayFormatter = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const monthDayFormatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const fullDateFormatter = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric", year: "numeric" });
const timeFormatter = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

function formatTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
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
  header.innerHTML = `<span>${dayFormatter.format(date)}</span><strong>${date.getDate()}</strong>`;
  header.setAttribute("aria-label", `${dayFormatter.format(date)}, ${fullDateFormatter.format(date)}${isToday ? ", today" : ""}`);
  header.dataset.day = String(offset);
  return header;
}

function render() {
  grid.replaceChildren();
  weekLabel.textContent = weekRangeLabel(weekStart);
  staffCount.textContent = `${staff.length} ${staff.length === 1 ? "person" : "people"} · ${attractions.length} attractions`;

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
    personCell.innerHTML = `<span class="avatar avatar-${person.color}" aria-hidden="true">${person.name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("")}</span><span class="person-details"><strong></strong><small class="staff-number"></small><small class="person-role"></small></span>`;
    personCell.querySelector("strong").textContent = person.name;
    personCell.querySelector(".staff-number").textContent = `#${person.staffNumber}`;
    personCell.querySelector(".person-role").textContent = person.role;
    grid.append(personCell);

    weekDates.forEach((date, day) => {
      const cell = document.createElement("div");
      cell.className = `shift-cell${date.toDateString() === today.toDateString() ? " is-today" : ""}`;
      const dayShifts = shifts.filter((shift) => shift.staffId === person.id && shift.day === day);
      if (dayShifts.length) {
        dayShifts.forEach((shift) => {
          const card = document.createElement("div");
          card.className = `shift shift-${person.color}`;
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

fetch("./schedule.json")
  .then((response) => {
    if (!response.ok) throw new Error(`Could not load schedule data (${response.status}).`);
    return response.json();
  })
  .then((data) => {
    if (!Array.isArray(data.staff) || !Array.isArray(data.attractions) || !Array.isArray(data.shifts)) {
      throw new Error("Schedule data is missing the staff, attractions, or shifts list.");
    }
    staff = data.staff;
    attractions = data.attractions;
    shifts = data.shifts;
    render();
  })
  .catch((error) => {
    errorMessage.hidden = false;
    errorMessage.textContent = `${error.message} Please refresh or contact your manager.`;
  });
