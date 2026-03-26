const STORAGE_KEY = "expense-tracker-2026";
const REMINDER_STORAGE_KEY = "expense-tracker-2026-reminder";
const LAST_REMINDER_STORAGE_KEY = "expense-tracker-2026-last-reminder";

const months = [
  "Jan 26",
  "Feb 26",
  "March 26",
  "April 26",
  "May 26",
  "June 26",
  "July 26",
  "Aug 26",
  "Sept 26",
  "Oct 26",
  "Nov 26",
  "Dec 26",
];

const state = loadState();
let activeMonth = monthLabelForDate(new Date());
let reminderTimeoutId = null;
let deferredInstallPrompt = null;

const expenseForm = document.querySelector("#expense-form");
const loanForm = document.querySelector("#loan-form");
const sheetBody = document.querySelector("#sheet-body");
const loanBody = document.querySelector("#loan-body");
const monthTabs = document.querySelector("#month-tabs");
const reminderTimeInput = document.querySelector("#reminder-time");
const reminderStatus = document.querySelector("#reminder-status");
const reminderDialog = document.querySelector("#reminder-dialog");
const reminderForm = document.querySelector("#reminder-form");
const installAppButton = document.querySelector("#install-app");
const installStatus = document.querySelector("#install-status");
const shareAppButton = document.querySelector("#share-app");

const currencyFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

bootstrap();

function bootstrap() {
  if (!months.includes(activeMonth)) {
    activeMonth = months[0];
  }

  ensureMonthBuckets();
  seedToday();
  renderMonthTabs();
  renderActiveMonth();
  renderLoans();
  bindEvents();
  hydrateReminderSettings();
  scheduleNextReminder();
  registerServiceWorker();
  bindPwaEvents();
}

function loadState() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    return JSON.parse(saved);
  }

  return {
    months: {},
    loans: [],
  };
}

function ensureMonthBuckets() {
  months.forEach((month) => {
    if (!state.months[month]) {
      state.months[month] = [];
    }
  });
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function bindEvents() {
  expenseForm.addEventListener("submit", handleExpenseSubmit);
  loanForm.addEventListener("submit", handleLoanSubmit);

  document.querySelector("#save-reminder").addEventListener("click", () => {
    const selected = reminderTimeInput.value;
    if (!selected) {
      reminderStatus.textContent = "Choose a time first.";
      return;
    }

    localStorage.setItem(REMINDER_STORAGE_KEY, selected);
    reminderStatus.textContent = `Daily reminder saved for ${formatTime(selected)}.`;
    scheduleNextReminder();
  });

  document
    .querySelector("#enable-notifications")
    .addEventListener("click", async () => {
      if (!("Notification" in window)) {
        reminderStatus.textContent = "This browser does not support notifications.";
        return;
      }

      const permission = await Notification.requestPermission();
      reminderStatus.textContent =
        permission === "granted"
          ? "Notifications enabled."
          : "Notifications were not enabled.";
    });

  document.querySelector("#export-month").addEventListener("click", exportMonthCsv);
  document.querySelector("#dismiss-reminder").addEventListener("click", () => {
    reminderDialog.close();
  });

  reminderForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(reminderForm);
    addExpenseEntry({
      date: isoToday(),
      name: formData.get("name").toString().trim(),
      amount: Number(formData.get("amount")),
      paymentType: formData.get("paymentType").toString(),
      note: formData.get("note").toString().trim(),
    });

    reminderForm.reset();
    reminderDialog.close();
  });

  installAppButton.addEventListener("click", installApp);
  shareAppButton.addEventListener("click", shareApp);
}

function handleExpenseSubmit(event) {
  event.preventDefault();
  const formData = new FormData(expenseForm);

  addExpenseEntry({
    date: formData.get("date").toString(),
    name: formData.get("name").toString().trim(),
    amount: Number(formData.get("amount")),
    paymentType: formData.get("paymentType").toString(),
    note: formData.get("note").toString().trim(),
  });

  expenseForm.reset();
  seedToday();
}

function handleLoanSubmit(event) {
  event.preventDefault();
  const formData = new FormData(loanForm);
  const total = Number(formData.get("total"));
  const given = Number(formData.get("given"));

  state.loans.unshift({
    name: formData.get("name").toString().trim(),
    date: formData.get("date").toString(),
    given,
    total,
    remaining: total - given,
  });

  saveState();
  renderLoans();
  loanForm.reset();
  document.querySelector("#loan-date").value = isoToday();
}

function addExpenseEntry(entry) {
  if (!entry.name || Number.isNaN(entry.amount) || entry.amount <= 0 || !entry.date) {
    return;
  }

  const monthName = monthLabelForDate(new Date(`${entry.date}T12:00:00`));
  if (!state.months[monthName]) {
    state.months[monthName] = [];
  }

  state.months[monthName].unshift({
    date: entry.date,
    day: weekdayForDate(entry.date),
    name: entry.name,
    amount: roundMoney(entry.amount),
    paymentType: entry.paymentType,
    note: entry.note || "",
  });

  activeMonth = monthName;
  saveState();
  renderMonthTabs();
  renderActiveMonth();
}

function renderMonthTabs() {
  monthTabs.innerHTML = "";

  months.forEach((month) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `month-tab${month === activeMonth ? " active" : ""}`;
    button.textContent = month;
    button.addEventListener("click", () => {
      activeMonth = month;
      renderMonthTabs();
      renderActiveMonth();
    });
    monthTabs.append(button);
  });
}

function renderActiveMonth() {
  const entries = [...(state.months[activeMonth] || [])].sort((a, b) =>
    a.date < b.date ? 1 : -1
  );
  const totalSpent = entries.reduce((sum, entry) => sum + entry.amount, 0);

  sheetBody.innerHTML = "";

  if (entries.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.className = "empty-state";
    cell.textContent = "No entries yet for this month.";
    row.append(cell);
    sheetBody.append(row);
  } else {
    entries.forEach((entry) => {
      const row = document.createElement("tr");
      row.innerHTML = `
        <td>${formatDate(entry.date)}</td>
        <td>${entry.day}</td>
        <td>${escapeHtml(entry.name)}</td>
        <td>${currencyFormatter.format(entry.amount)}</td>
        <td>${escapeHtml(entry.paymentType)}</td>
        <td>${escapeHtml(entry.note || "")}</td>
      `;
      sheetBody.append(row);
    });

    const totalRow = document.createElement("tr");
    totalRow.innerHTML = `
      <td colspan="3"><strong>Total</strong></td>
      <td><strong>${currencyFormatter.format(totalSpent)}</strong></td>
      <td></td>
      <td></td>
    `;
    sheetBody.append(totalRow);
  }

  renderSummary(entries);
}

function renderSummary(entries) {
  const totals = entries.reduce(
    (accumulator, entry) => {
      accumulator.spent += entry.amount;
      accumulator.count += 1;

      if (entry.paymentType === "Debit") {
        accumulator.debit += entry.amount;
      } else if (entry.paymentType === "Credit") {
        accumulator.credit += entry.amount;
      } else if (entry.paymentType === "Cash") {
        accumulator.cash += entry.amount;
      } else if (entry.paymentType === "Loan") {
        accumulator.loan += entry.amount;
      }

      return accumulator;
    },
    { spent: 0, debit: 0, credit: 0, cash: 0, loan: 0, count: 0 }
  );

  document.querySelector("#total-spent").textContent = currencyFormatter.format(totals.spent);
  document.querySelector("#total-debit").textContent = currencyFormatter.format(totals.debit);
  document.querySelector("#total-credit").textContent = currencyFormatter.format(totals.credit);
  document.querySelector("#total-cash").textContent = currencyFormatter.format(totals.cash);
  document.querySelector("#total-loan").textContent = currencyFormatter.format(totals.loan);
  document.querySelector("#entry-count").textContent = totals.count.toString();
}

function renderLoans() {
  loanBody.innerHTML = "";

  if (state.loans.length === 0) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 5;
    cell.className = "empty-state";
    cell.textContent = "No loan entries yet.";
    row.append(cell);
    loanBody.append(row);
    return;
  }

  state.loans.forEach((loan) => {
    const row = document.createElement("tr");
    row.innerHTML = `
      <td>${escapeHtml(loan.name)}</td>
      <td>${formatDate(loan.date)}</td>
      <td>${currencyFormatter.format(loan.given)}</td>
      <td>${currencyFormatter.format(loan.total)}</td>
      <td>${currencyFormatter.format(loan.remaining)}</td>
    `;
    loanBody.append(row);
  });
}

function hydrateReminderSettings() {
  const savedTime = localStorage.getItem(REMINDER_STORAGE_KEY);
  if (savedTime) {
    reminderTimeInput.value = savedTime;
    reminderStatus.textContent = `Daily reminder set for ${formatTime(savedTime)}.`;
  } else {
    reminderTimeInput.value = "20:00";
    reminderStatus.textContent = "Choose a time to get a daily prompt.";
  }
}

function bindPwaEvents() {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installAppButton.hidden = false;
    installStatus.textContent =
      "This app can be installed on Android. Tap Install app or use Chrome menu > Add to Home screen.";
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installAppButton.hidden = true;
    installStatus.textContent = "App installed. You can launch it from your home screen.";
  });
}

async function installApp() {
  if (!deferredInstallPrompt) {
    installStatus.textContent =
      "If the install button does not appear on Android, open Chrome menu and choose Add to Home screen.";
    return;
  }

  deferredInstallPrompt.prompt();
  const result = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  installAppButton.hidden = true;
  installStatus.textContent =
    result.outcome === "accepted"
      ? "Install accepted. Check your home screen."
      : "Install canceled. You can still use Chrome menu > Add to Home screen.";
}

async function shareApp() {
  const shareData = {
    title: "Expense Tracker 2026",
    text: "Install this expense tracker on your Android phone.",
    url: window.location.href,
  };

  if (navigator.share) {
    await navigator.share(shareData);
    return;
  }

  if (navigator.clipboard) {
    await navigator.clipboard.writeText(window.location.href);
    installStatus.textContent = "App link copied.";
    return;
  }

  installStatus.textContent = "Sharing is not supported in this browser.";
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    installStatus.textContent = "Offline install is limited in this browser.";
    return;
  }

  window.addEventListener("load", async () => {
    try {
      await navigator.serviceWorker.register("./sw.js");
    } catch (error) {
      installStatus.textContent = "Could not enable offline mode for this device.";
    }
  });
}

function scheduleNextReminder() {
  if (reminderTimeoutId) {
    clearTimeout(reminderTimeoutId);
  }

  const reminderTime = localStorage.getItem(REMINDER_STORAGE_KEY);
  if (!reminderTime) {
    return;
  }

  const [hours, minutes] = reminderTime.split(":").map(Number);
  const next = new Date();
  next.setHours(hours, minutes, 0, 0);

  if (next <= new Date()) {
    next.setDate(next.getDate() + 1);
  }

  const delay = next.getTime() - Date.now();
  reminderTimeoutId = window.setTimeout(() => {
    triggerReminder();
    scheduleNextReminder();
  }, delay);
}

function triggerReminder() {
  const today = isoToday();
  const lastPromptDay = localStorage.getItem(LAST_REMINDER_STORAGE_KEY);

  if (lastPromptDay === today) {
    return;
  }

  localStorage.setItem(LAST_REMINDER_STORAGE_KEY, today);

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Expense Tracker", {
      body: "What kind of service or product did you buy today, and how much did you spend?",
    });
  }

  document.querySelector("#modal-name").value = "";
  document.querySelector("#modal-amount").value = "";
  document.querySelector("#modal-payment").value = "Debit";
  document.querySelector("#modal-note").value = "";
  reminderDialog.showModal();
}

function exportMonthCsv() {
  const entries = state.months[activeMonth] || [];
  const totalSpent = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const lines = [
    ["Date", "Day", "Product/Service", "Price", "Credit/Debit/Cash", "Analyse"].join(","),
    ...entries.map((entry) =>
      [
        entry.date,
        csvEscape(entry.day),
        csvEscape(entry.name),
        entry.amount.toFixed(2),
        csvEscape(entry.paymentType),
        csvEscape(entry.note || ""),
      ].join(",")
    ),
    ["Total", "", "", totalSpent.toFixed(2), "", ""].join(","),
  ];

  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${activeMonth.replace(/\s+/g, "-").toLowerCase()}-expenses.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function monthLabelForDate(date) {
  return months[date.getMonth()];
}

function weekdayForDate(dateString) {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
  });
}

function formatDate(dateString) {
  return new Date(`${dateString}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(timeString) {
  const [hours, minutes] = timeString.split(":").map(Number);
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function isoToday() {
  const today = new Date();
  const month = `${today.getMonth() + 1}`.padStart(2, "0");
  const day = `${today.getDate()}`.padStart(2, "0");
  return `${today.getFullYear()}-${month}-${day}`;
}

function seedToday() {
  document.querySelector("#entry-date").value = isoToday();
  document.querySelector("#loan-date").value = isoToday();
}

function csvEscape(value) {
  const text = String(value ?? "");
  if (text.includes(",") || text.includes('"') || text.includes("\n")) {
    return `"${text.replaceAll('"', '""')}"`;
  }

  return text;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function roundMoney(amount) {
  return Math.round(amount * 100) / 100;
}
