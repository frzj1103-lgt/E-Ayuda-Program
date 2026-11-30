import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config.js";

const adminLoading = document.querySelector("#admin-loading");
const adminLoadingMessage = document.querySelector("#admin-loading-message");
const adminLayout = document.querySelector("#admin-layout");
const dashboardMessage = document.querySelector("#dashboard-message");
const searchInput = document.querySelector('input[type="search"]');
const statusFilter = document.querySelector("#status-filter");
const applicationGroups = document.querySelector("#application-groups");
const applicationDialog = document.querySelector("#application-dialog");
const applicationDetails = document.querySelector("#application-details");
const rejectionDialog = document.querySelector("#rejection-dialog");
const rejectionForm = document.querySelector("#rejection-form");
const rejectionComment = document.querySelector("#rejection-comment");
const rejectionError = document.querySelector("#rejection-error");
const confirmRejectionButton = document.querySelector("#confirm-rejection");
const programDialog = document.querySelector("#program-dialog");
const programForm = document.querySelector("#program-form");
const programMessage = document.querySelector("#program-message");
const saveProgramButton = document.querySelector("#save-program-button");
const programDialogTitle = document.querySelector("#program-dialog-title");
const programRequirements = document.querySelector("#program-requirements");
const addProgramRequirementButton = document.querySelector("#add-program-requirement");

const requiredConfig = [SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY];
const configIsPresent = requiredConfig.every(
  (value) => value && !value.startsWith("YOUR_"),
);

let supabase;
let currentUser;
let applications = [];
let confirmedApplicants = [];
let programs = [];
let weekApplications = [];
let applicationCountsByProgram = new Map();
let totalApplicationCount = 0;
let pendingApplicationCount = 0;
let confirmedApplicationCount = 0;
let isLoading = false;
let isRedirectingToLogin = false;
let editingProgram = null;

function showAccessMessage(message, isError = false) {
  adminLoading.hidden = false;
  adminLayout.hidden = true;
  adminLoadingMessage.textContent = message;
  adminLoadingMessage.classList.toggle("error", isError);
}

function redirectToLogin() {
  if (isRedirectingToLogin) return;
  isRedirectingToLogin = true;
  window.location.replace(new URL("../index.html", import.meta.url).href);
}

function showDashboard() {
  adminLoading.hidden = true;
  adminLayout.hidden = false;
}

function setDashboardMessage(message, isError = false) {
  dashboardMessage.textContent = message;
  dashboardMessage.classList.toggle("error", isError);
}

function formatDate(value, options = { dateStyle: "medium", timeStyle: "short" }) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, options).format(date);
}

function setText(selector, value) {
  const element = document.querySelector(selector);
  if (element) element.textContent = value;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function updateSummary() {
  const activePrograms = programs.filter(isAcceptingProgram);

  setText("#total-applications", String(totalApplicationCount));
  setText("#pending-applications", String(pendingApplicationCount));
  setText("#confirmed-applications", String(confirmedApplicationCount));
  setText("#active-program-count", String(activePrograms.length));
  setText("#pending-nav-count", String(pendingApplicationCount));
  setText("#current-date", new Intl.DateTimeFormat(undefined, { dateStyle: "full" }).format(new Date()));
  setText("#welcome-heading", `Good day, ${currentUser?.email ?? "Admin"}`);
  setText("#account-name", currentUser?.email ?? "Administrator");
  setText("#week-total", `${weekApplications.length} this week`);
}

function isAcceptingProgram(program) {
  const today = new Date().toISOString().slice(0, 10);
  return program.is_active && (!program.application_deadline || program.application_deadline >= today);
}

function renderChart() {
  const chart = document.querySelector("#applications-chart");
  chart.replaceChildren();

  const dayCounts = Array.from({ length: 7 }, () => 0);
  const today = new Date();
  const monday = new Date(today);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  monday.setHours(0, 0, 0, 0);

  for (const application of weekApplications) {
    if (!application.submitted_at) continue;
    const submitted = new Date(application.submitted_at);
    const dayIndex = Math.floor((submitted - monday) / 86400000);
    if (dayIndex >= 0 && dayIndex < 7) dayCounts[dayIndex] += 1;
  }

  const maxCount = Math.max(1, ...dayCounts);
  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  for (let index = 0; index < dayCounts.length; index += 1) {
    const day = makeElement("div", "chart-day");
    const track = makeElement("div", "bar-track");
    const bar = document.createElement("span");
    bar.style.setProperty("--bar-height", `${dayCounts[index] === 0 ? 2 : (dayCounts[index] / maxCount) * 100}%`);
    track.append(bar);
    day.append(track, makeElement("small", "", dayNames[index]));
    chart.append(day);
  }
}

function renderPrograms() {
  const list = document.querySelector("#active-program-list");
  list.replaceChildren();
  const activePrograms = programs.filter(isAcceptingProgram);

  if (activePrograms.length === 0) {
    list.append(makeElement("p", "empty-message", "No active programs."));
    return;
  }

  for (const program of activePrograms) {
    const received = applicationCountsByProgram.get(program.id) ?? 0;
    const progress = program.slot_limit > 0
      ? Math.min(100, (received / program.slot_limit) * 100)
      : 0;
    const item = makeElement("div", "program-progress");
    const label = makeElement("div", "progress-label");
    label.append(
      makeElement("strong", "", program.name),
      makeElement("span", "", `${received} / ${program.slot_limit}`),
    );
    const track = makeElement("div", "progress-track");
    const bar = document.createElement("span");
    bar.style.setProperty("--progress", `${progress}%`);
    track.append(bar);
    item.append(label, track);
    const actions = makeElement("div", "program-actions");
    const modifyButton = makeElement("button", "modify-program-button", "Modify");
    modifyButton.type = "button";
    modifyButton.addEventListener("click", () => openProgramEditor(program));
    const deleteButton = makeElement("button", "delete-program-button", "Delete program");
    deleteButton.type = "button";
    deleteButton.addEventListener("click", () => deleteProgram(program, deleteButton));
    actions.append(modifyButton, deleteButton);
    item.append(actions);
    list.append(item);
  }
}

function addProgramRequirement(value = "") {
  const row = makeElement("div", "requirement-editor-row");
  const input = document.createElement("input");
  input.type = "text";
  input.className = "requirement-name-input";
  input.maxLength = 120;
  input.required = true;
  input.placeholder = "e.g. Certificate of Indigency";
  input.value = value;
  input.setAttribute("aria-label", "Required document name");
  const removeButton = makeElement("button", "remove-requirement-button", "Remove");
  removeButton.type = "button";
  removeButton.addEventListener("click", () => row.remove());
  row.append(input, removeButton);
  programRequirements.append(row);
}

function readProgramRequirements() {
  const names = [...programRequirements.querySelectorAll(".requirement-name-input")]
    .map((input) => input.value.trim())
    .filter(Boolean);
  const uniqueNames = new Set(names.map((name) => name.toLocaleLowerCase()));
  if (uniqueNames.size !== names.length) {
    throw new Error("Each required document must have a unique name.");
  }
  if (programRequirements.querySelector(".requirement-name-input:invalid")) {
    throw new Error("Enter a name for each required document or remove the empty row.");
  }
  return names;
}

function renderApplications() {
  applicationGroups.replaceChildren();
  const query = searchInput.value.trim().toLocaleLowerCase();
  const selectedStatus = statusFilter.value;
  const filtered = applications.filter((application) => {
    const matchesQuery = application.applicant_name.toLocaleLowerCase().includes(query)
      || application.applicant_email.toLocaleLowerCase().includes(query);
    return matchesQuery && (selectedStatus === "all" || application.status === selectedStatus);
  });

  const programMap = new Map(programs.map((program) => [program.id, program]));
  const grouped = new Map();
  for (const application of filtered) {
    const list = grouped.get(application.program_id) ?? [];
    list.push(application);
    grouped.set(application.program_id, list);
  }

  if (filtered.length === 0) {
    applicationGroups.append(makeElement("p", "empty-message", "No applications match this search."));
    return;
  }

  for (const [programId, groupApplications] of grouped) {
    const program = programMap.get(programId);
    const group = makeElement("article", "application-group");
    const heading = makeElement("div", "group-heading");
    const dot = makeElement("span", `group-dot ${program?.category === "education" ? "purple-dot" : "blue-dot"}`);
    dot.setAttribute("aria-hidden", "true");
    const title = makeElement("div");
    title.append(
      makeElement("h4", "", program?.name ?? "Unknown program"),
      makeElement("p", "", program?.eligibility ?? ""),
    );
    const controls = makeElement("div", "group-controls");
    controls.append(makeElement("span", "applicant-count", `${groupApplications.length} ${groupApplications.length === 1 ? "applicant" : "applicants"}`));
    if (program) {
      const deleteProgramButton = makeElement("button", "delete-group-program-button", "Delete program");
      deleteProgramButton.type = "button";
      deleteProgramButton.addEventListener("click", () => deleteProgram(program, deleteProgramButton));
      controls.append(deleteProgramButton);
    }
    heading.append(dot, title, controls);
    const tableHeading = makeElement("div", "table-heading");
    for (const label of ["Applicant", "Submitted", "Status"]) tableHeading.append(makeElement("span", "", label));
    tableHeading.append(makeElement("span", "sr-only", "Actions"));
    group.append(heading, tableHeading);

    groupApplications.forEach((application, index) => {
      group.append(renderApplicationRow(application, index + 1));
    });
    applicationGroups.append(group);
  }
}

function renderApplicationRow(application, rowNumber) {
  const row = makeElement("div", "application-row");
  const applicant = makeElement("div", "applicant-cell");
  const number = makeElement("span", "row-number", String(rowNumber));
  const identity = makeElement("span");
  identity.append(
    makeElement("strong", "", application.applicant_name),
    makeElement("small", "", `Application ${application.id.slice(0, 8)}`),
  );
  applicant.append(number, identity);

  const submitted = makeElement("span", "submitted", formatDate(application.submitted_at));
  const status = makeElement("span", `status-badge ${application.status}`, capitalize(application.status));
  const actions = makeElement("div", "row-actions");
  const viewButton = makeElement("button", "view-button", "◉ View");
  viewButton.type = "button";
  viewButton.addEventListener("click", () => showApplicationDetails(application));
  actions.append(viewButton);

  const deleteButton = makeElement("button", "delete-application-button", "Delete");
  deleteButton.type = "button";
  deleteButton.setAttribute("aria-label", `Delete application from ${application.applicant_name}`);
  deleteButton.addEventListener("click", () => deleteApplication(application, deleteButton));
  actions.append(deleteButton);

  if (application.status === "pending") {
    const confirmButton = makeElement("button", "confirm-button", "✓ Confirm");
    confirmButton.type = "button";
    confirmButton.addEventListener("click", () => updateApplicationStatus(application, "confirmed", confirmButton));
    actions.append(confirmButton);
    const rejectButton = makeElement("button", "reject-button", "Reject");
    rejectButton.type = "button";
    rejectButton.addEventListener("click", () => openRejectionDialog(application));
    actions.append(rejectButton);
  }

  row.append(applicant, submitted, status, actions);
  return row;
}

function capitalize(value) {
  return value ? value[0].toUpperCase() + value.slice(1) : "Unknown";
}

async function showApplicationFiles(application) {
  const files = [["Signature", application.signature_path]];
  if (application.id_path) files.unshift(["Valid government ID", application.id_path]);
  const section = makeElement("div", "detail-files");

  for (const [label, path] of files) {
    const box = makeElement("div", "detail-file");
    box.append(makeElement("p", "detail-file-label", label));
    section.append(box);

    if (!path) {
      box.append(makeElement("p", "detail-file-empty", "Not provided"));
      continue;
    }

    const status = makeElement("p", "detail-file-empty", "Loading…");
    box.append(status);
    supabase.storage
      .from("application-files")
      .createSignedUrl(path, 600)
      .then(({ data, error }) => {
        if (error || !data?.signedUrl) {
          status.textContent = `Could not load file: ${error?.message ?? "unknown error"}`;
          return;
        }
        const link = document.createElement("a");
        link.href = data.signedUrl;
        link.target = "_blank";
        link.rel = "noopener";
        const image = document.createElement("img");
        image.className = "detail-file-image";
        image.src = data.signedUrl;
        image.alt = label;
        link.append(image);
        status.replaceWith(link);
      })
      .catch((error) => {
        status.textContent = `Could not load file: ${error instanceof Error ? error.message : String(error)}`;
      });
  }
  applicationDetails.append(section);

  let documents;
  let error;
  try {
    ({ data: documents, error } = await supabase
      .from("application_documents")
      .select("requirement_name,storage_path")
      .eq("application_id", application.id)
      .order("requirement_name"));
  } catch (requestError) {
    if (!section.isConnected) return;
    const documentsSection = makeElement("div", "detail-files");
    documentsSection.append(
      makeElement("h3", "detail-files-heading", "Required documents"),
      makeElement(
        "p",
        "detail-file-empty",
        `Could not load required documents: ${requestError instanceof Error ? requestError.message : String(requestError)}`,
      ),
    );
    applicationDetails.append(documentsSection);
    return;
  }
  if (!section.isConnected) return;

  const documentsSection = makeElement("div", "detail-files");
  documentsSection.append(makeElement("h3", "detail-files-heading", "Required documents"));
  if (error) {
    documentsSection.append(makeElement("p", "detail-file-empty", `Could not load required documents: ${error.message}`));
    applicationDetails.append(documentsSection);
    return;
  }
  if (!documents?.length) {
    documentsSection.append(makeElement("p", "detail-file-empty", "No additional documents were required."));
    applicationDetails.append(documentsSection);
    return;
  }

  for (const uploadedDocument of documents) {
    const box = makeElement("div", "detail-file");
    box.append(makeElement("p", "detail-file-label", uploadedDocument.requirement_name));
    const status = makeElement("p", "detail-file-empty", "Loading…");
    box.append(status);
    documentsSection.append(box);
    try {
      const { data, error: signedUrlError } = await supabase.storage
        .from("application-files")
        .createSignedUrl(uploadedDocument.storage_path, 600);
      if (signedUrlError || !data?.signedUrl) {
        status.textContent = `Could not load file: ${signedUrlError?.message ?? "unknown error"}`;
        continue;
      }
      const link = document.createElement("a");
      link.href = data.signedUrl;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "Open uploaded document";
      status.replaceWith(link);
    } catch (requestError) {
      status.textContent = `Could not load file: ${requestError instanceof Error ? requestError.message : String(requestError)}`;
    }
  }
  if (section.isConnected) applicationDetails.append(documentsSection);
}
function showApplicationDetails(application) {
  const program = programs.find((item) => item.id === application.program_id);
  applicationDetails.replaceChildren();
  applicationDetails.append(
    makeElement("p", "auth-eyebrow", "APPLICATION DETAILS"),
    makeElement("h2", "", application.applicant_name),
  );

  const details = [
    ["Program", program?.name ?? "Unknown program"],
    ["Email", application.applicant_email],
    ["First name", application.first_name || "Not provided"],
    ["Middle name", application.middle_name || "Not provided"],
    ["Last name", application.last_name || "Not provided"],
    ["Age", application.age ?? "Not provided"],
    ["Sex", application.sex || "Not provided"],
    ["Complete address", application.address || "Not provided"],
    ["Phone", application.applicant_phone || "Not provided"],
    ["Status", capitalize(application.status)],
    ["Submitted", formatDate(application.submitted_at)],
  ];
  if (application.status === "rejected" && application.reviewer_notes) {
    details.push(["Rejection reason", application.reviewer_notes]);
  }
  const list = makeElement("dl", "details-list");
  for (const [label, value] of details) {
    list.append(makeElement("dt", "", label), makeElement("dd", "", value));
  }
  applicationDetails.append(list);
  showApplicationFiles(application);

  if (application.status === "pending") {
    const actions = makeElement("div", "dialog-actions");
    const confirmButton = makeElement("button", "confirm-button", "Confirm application");
    confirmButton.type = "button";
    confirmButton.addEventListener("click", async () => {
      if (await updateApplicationStatus(application, "confirmed", confirmButton)) applicationDialog.close();
    });
    const rejectButton = makeElement("button", "reject-button", "Reject");
    rejectButton.type = "button";
    rejectButton.addEventListener("click", () => openRejectionDialog(application));
    actions.append(confirmButton, rejectButton);
    applicationDetails.append(actions);
  }
  applicationDialog.showModal();
}

async function updateApplicationStatus(application, status, button, reviewerNotes = null) {
  button.disabled = true;
  setDashboardMessage("");
  const { error } = await supabase.rpc("review_application", {
    p_application_id: application.id,
    p_status: status,
    p_reviewer_notes: reviewerNotes,
  });

  if (error) {
    button.disabled = false;
    setDashboardMessage(`Could not ${status} application: ${error.message}`, true);
    return false;
  }

  await loadDashboard();
  setDashboardMessage(`Application ${status}.`);
  return true;
}

async function deleteApplication(application, button) {
  const programName = programs.find((program) => program.id === application.program_id)?.name ?? "this program";
  if (!window.confirm(
    `Delete ${application.applicant_name}'s application for "${programName}"? This cannot be undone.`,
  )) return;

  button.disabled = true;
  setDashboardMessage("Deleting application…");
  const { data: documents, error: documentsError } = await supabase
    .from("application_documents")
    .select("storage_path")
    .eq("application_id", application.id);
  if (documentsError) {
    button.disabled = false;
    setDashboardMessage(`Could not load application files before deletion: ${documentsError.message}`, true);
    return;
  }

  const filePaths = [...new Set([
    application.id_path,
    application.signature_path,
    ...(documents ?? []).map((document) => document.storage_path),
  ].filter(Boolean))];
  const { data: deleted, error } = await supabase.rpc("delete_application_as_admin", {
    p_application_id: application.id,
  });
  if (error) {
    button.disabled = false;
    setDashboardMessage(`Could not delete application: ${error.message}`, true);
    return;
  }
  if (!deleted) {
    button.disabled = false;
    setDashboardMessage("The application was not found or has already been deleted.", true);
    return;
  }

  const { error: fileError } = filePaths.length
    ? await supabase.storage.from("application-files").remove(filePaths)
    : { error: null };
  await loadDashboard();
  if (fileError) {
    setDashboardMessage(`Application deleted, but some uploaded files could not be removed: ${fileError.message}`, true);
    return;
  }
  setDashboardMessage("Application and uploaded files deleted.");
}

let rejectionApplication = null;

function openRejectionDialog(application) {
  rejectionApplication = application;
  rejectionForm.reset();
  rejectionError.textContent = "";
  confirmRejectionButton.disabled = false;
  rejectionDialog.showModal();
  rejectionComment.focus();
}

rejectionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const reviewerNotes = rejectionComment.value.trim();
  if (!rejectionApplication) return;
  if (!reviewerNotes) {
    rejectionError.textContent = "Please enter a comment before rejecting.";
    rejectionComment.focus();
    return;
  }

  confirmRejectionButton.disabled = true;
  rejectionError.textContent = "";
  const accepted = await updateApplicationStatus(
    rejectionApplication,
    "rejected",
    confirmRejectionButton,
    reviewerNotes,
  );
  if (accepted) {
    rejectionDialog.close();
    if (applicationDialog.open) applicationDialog.close();
  } else {
    confirmRejectionButton.disabled = false;
  }
});

async function loadDashboard() {
  if (isLoading) return;
  const loadingUserId = currentUser?.id;
  if (!loadingUserId) return;
  isLoading = true;
  setDashboardMessage("Loading dashboard data…");
  applicationGroups.replaceChildren();
  applicationGroups.append(makeElement("p", "empty-message", "Loading applications…"));

  try {
    const now = new Date();
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    weekStart.setHours(0, 0, 0, 0);
    const [programResult, applicationResult, totalResult, pendingResult, confirmedResult, weekResult] = await Promise.all([
      supabase
        .from("programs")
        .select("id,name,category,description,eligibility,requirements,application_deadline,slot_limit,is_active")
        .order("created_at", { ascending: false }),
      supabase
        .from("applications")
        .select("id,program_id,applicant_name,applicant_email,applicant_phone,status,submitted_at,first_name,middle_name,last_name,age,sex,address,id_path,signature_path,reviewer_notes")
        .order("submitted_at", { ascending: false })
        .range(0, 499),
      supabase.from("applications").select("id", { count: "exact", head: true }),
      supabase.from("applications").select("id", { count: "exact", head: true }).eq("status", "pending"),
      supabase.from("applications").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
      supabase
        .from("applications")
        .select("submitted_at")
        .gte("submitted_at", weekStart.toISOString())
        .lt("submitted_at", new Date(weekStart.getTime() + 7 * 86400000).toISOString()),
    ]);

    if (programResult.error) throw new Error(`Could not load programs: ${programResult.error.message}`);
    if (applicationResult.error) throw new Error(`Could not load applications: ${applicationResult.error.message}`);
    if (totalResult.error) throw new Error(`Could not count applications: ${totalResult.error.message}`);
    if (pendingResult.error) throw new Error(`Could not count pending applications: ${pendingResult.error.message}`);
    if (confirmedResult.error) throw new Error(`Could not count confirmed applications: ${confirmedResult.error.message}`);
    if (weekResult.error) throw new Error(`Could not load weekly application totals: ${weekResult.error.message}`);
    if (currentUser?.id !== loadingUserId) return;
    programs = programResult.data;
    applications = applicationResult.data.map((application) => ({
      ...application,
      applicant_name: application.applicant_name
        || [application.first_name, application.middle_name, application.last_name].filter(Boolean).join(" ")
        || "Unnamed applicant",
      applicant_email: application.applicant_email || "",
    }));
    totalApplicationCount = totalResult.count ?? 0;
    pendingApplicationCount = pendingResult.count ?? 0;
    confirmedApplicationCount = confirmedResult.count ?? 0;
    weekApplications = weekResult.data ?? [];
    const activePrograms = programs.filter(isAcceptingProgram);
    const programCounts = await Promise.all(activePrograms.map((program) =>
      supabase
        .from("applications")
        .select("id", { count: "exact", head: true })
        .eq("program_id", program.id)
        .in("status", ["pending", "confirmed"]),
    ));
    for (let index = 0; index < programCounts.length; index += 1) {
      if (programCounts[index].error) {
        throw new Error(`Could not count applications for ${activePrograms[index].name}: ${programCounts[index].error.message}`);
      }
    }
    if (currentUser?.id !== loadingUserId) return;
    applicationCountsByProgram = new Map(
      activePrograms.map((program, index) => [program.id, programCounts[index].count ?? 0]),
    );
    updateSummary();
    renderPrograms();
    renderChart();
    renderApplications();
    await loadConfirmedApplicants();
    setDashboardMessage("");
  } catch (error) {
    setDashboardMessage(error instanceof Error ? error.message : "Could not load dashboard data.", true);
    applicationGroups.replaceChildren(makeElement("p", "empty-message", "Dashboard data could not be loaded."));
  } finally {
    isLoading = false;
  }
}

function formatApplicantListName(application) {
  const given = [application.first_name, application.middle_name].filter(Boolean).join(" ");
  if (application.last_name && given) return `${application.last_name}, ${given}`;
  return application.applicant_name || [given, application.last_name].filter(Boolean).join(" ") || "Unnamed applicant";
}

async function loadConfirmedApplicants() {
  const container = document.querySelector("#confirmed-list");
  try {
    const pageSize = 1000;
    const rows = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from("applications")
        .select("program_id,applicant_name,first_name,middle_name,last_name")
        .eq("status", "confirmed")
        .order("id")
        .range(from, from + pageSize - 1);
      if (error) throw error;
      rows.push(...data);
      if (data.length < pageSize) break;
    }
    const programNames = new Map(programs.map((program) => [program.id, program.name]));
    confirmedApplicants = rows
      .map((application) => ({
        programId: application.program_id,
        programName: programNames.get(application.program_id) ?? "Unknown program",
        name: formatApplicantListName(application),
      }))
      .sort((a, b) =>
        a.programName.localeCompare(b.programName, undefined, { sensitivity: "base" })
        || String(a.programId ?? "").localeCompare(String(b.programId ?? ""))
        || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
      );
    renderConfirmedApplicants();
  } catch (error) {
    container.replaceChildren(makeElement("p", "empty-message", `Could not load confirmed applicants: ${error.message}`));
  }
}

function getConfirmedApplicantGroups() {
  const groups = new Map();
  for (const applicant of confirmedApplicants) {
    const group = groups.get(applicant.programId) ?? {
      programName: applicant.programName,
      applicants: [],
    };
    group.applicants.push(applicant.name);
    groups.set(applicant.programId, group);
  }
  return [...groups.values()];
}

function renderConfirmedApplicants() {
  const container = document.querySelector("#confirmed-list");
  const total = confirmedApplicants.length;

  container.replaceChildren();
  setText("#confirmed-count", `${total} confirmed`);
  document.querySelector("#save-confirmed").disabled = total === 0;

  if (total === 0) {
    container.append(makeElement("p", "empty-message", "No confirmed applicants yet."));
    return;
  }

  const groupsContainer = makeElement("div", "confirmed-program-groups");
  for (const group of getConfirmedApplicantGroups()) {
    const groupSection = makeElement("section", "confirmed-program-group");
    const heading = makeElement("div", "confirmed-program-heading");
    heading.append(
      makeElement("h4", "", group.programName),
      makeElement("span", "", `${group.applicants.length} confirmed`),
    );
    const screenList = makeElement("ol", "confirmed-names");
    for (const name of group.applicants) {
      screenList.append(makeElement("li", "", name));
    }
    groupSection.append(heading, screenList);
    groupsContainer.append(groupSection);
  }
  container.append(groupsContainer);
}

// Save a soft copy as a PDF file
document.querySelector("#save-confirmed").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Preparing PDF…";

  try {
    const { jsPDF } = await import("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/+esm");
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 20;
    const lineHeight = 8;
    const today = new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(new Date());
    const groups = getConfirmedApplicantGroups();

    function writeProgramHeading(programName, programTotal, continued = false) {
      doc.setFont("times", "bold");
      doc.setFontSize(18);
      doc.text("Confirmed Applicants", pageWidth / 2, margin, { align: "center" });
      doc.setFont("times", "normal");
      doc.setFontSize(10);
      const countLabel = `${programTotal} confirmed ${programTotal === 1 ? "applicant" : "applicants"} for this program`;
      doc.text(`E-Ayuda - ${today} - ${countLabel}`, pageWidth / 2, margin + 7, { align: "center" });
      doc.setFont("times", "bold");
      doc.setFontSize(14);
      const heading = doc.splitTextToSize(
        `${programName}${continued ? " (continued)" : ""}`,
        pageWidth - margin * 2,
      );
      doc.text(heading, margin, margin + 19);
      return margin + 19 + heading.length * 7;
    }

    let y;
    groups.forEach((group, groupIndex) => {
      if (groupIndex > 0) {
        doc.addPage();
      }
      y = writeProgramHeading(group.programName, group.applicants.length);
      doc.setFont("times", "normal");
      doc.setFontSize(12);
      group.applicants.forEach((name, index) => {
        const lines = doc.splitTextToSize(name, pageWidth - margin * 2 - 12);
        if (y + lines.length * lineHeight > pageHeight - margin) {
          doc.addPage();
          y = writeProgramHeading(group.programName, group.applicants.length, true);
          doc.setFont("times", "normal");
          doc.setFontSize(12);
        }
        doc.text(`${index + 1}.`, margin + 8, y, { align: "right" });
        doc.text(lines, margin + 12, y);
        y += lines.length * lineHeight;
      });
    });

    const pages = doc.getNumberOfPages();
    doc.setFontSize(9);
    for (let page = 1; page <= pages; page += 1) {
      doc.setPage(page);
      doc.text(`Page ${page} of ${pages}`, pageWidth / 2, pageHeight - 10, { align: "center" });
    }

    doc.save(`confirmed-applicants-${new Date().toISOString().slice(0, 10)}.pdf`);
  } catch (error) {
    setDashboardMessage(`Could not create PDF: ${error.message}`, true);
  } finally {
    button.textContent = label;
    button.disabled = confirmedApplicants.length === 0;
  }
});
async function deleteProgram(program, button) {
  if (!window.confirm(
    `Delete "${program.name}" and every application and uploaded document linked to it? This cannot be undone.`,
  )) return;

  button.disabled = true;
  setDashboardMessage("Deleting program and its applications…");
  const { data, error } = await supabase.rpc("delete_program_as_admin", {
    p_program_id: program.id,
  });
  if (error) {
    button.disabled = false;
    setDashboardMessage(`Could not delete program: ${error.message}`, true);
    return;
  }
  if (!data?.deleted) {
    button.disabled = false;
    setDashboardMessage("The program was not found or has already been deleted.", true);
    return;
  }

  const filePaths = Array.isArray(data.file_paths) ? data.file_paths : [];
  const { error: fileError } = filePaths.length
    ? await supabase.storage.from("application-files").remove(filePaths)
    : { error: null };
  await loadDashboard();
  if (fileError) {
    setDashboardMessage(`Program and applications deleted, but some uploaded files could not be removed: ${fileError.message}`, true);
    return;
  }
  setDashboardMessage("Program, applications, and uploaded files deleted.");
}

async function verifyAdmin(user) {
  if (!user) {
    currentUser = undefined;
    redirectToLogin();
    return;
  }

  const { data, error } = await supabase
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    showAccessMessage(`Could not verify admin access: ${error.message}`, true);
    return;
  }
  if (!data) {
    const { error: signOutError } = await supabase.auth.signOut();
    if (signOutError) {
      showAccessMessage(`This account does not have administrator access, and sign-out failed: ${signOutError.message}`, true);
      return;
    }
    redirectToLogin();
    return;
  }

  currentUser = user;
  showDashboard();
  await loadDashboard();
}

function openProgramEditor(program) {
  editingProgram = program;
  programForm.reset();
  programRequirements.replaceChildren();
  document.querySelector("#program-name").value = program.name;
  document.querySelector("#program-category").value = program.category;
  document.querySelector("#program-description").value = program.description;
  document.querySelector("#program-eligibility").value = program.eligibility;
  for (const requirement of program.requirements ?? []) addProgramRequirement(requirement);
  document.querySelector("#program-deadline").value = program.application_deadline ?? "";
  document.querySelector("#program-slots").value = program.slot_limit;
  programDialogTitle.textContent = "Modify program";
  saveProgramButton.textContent = "Save changes";
  programMessage.textContent = "";
  programDialog.showModal();
}

function resetProgramEditor() {
  editingProgram = null;
  programForm.reset();
  programRequirements.replaceChildren();
  programDialogTitle.textContent = "Create a program";
  saveProgramButton.textContent = "Create program";
  programMessage.textContent = "";
  programMessage.classList.remove("error");
}

document.querySelector("#create-program-button").addEventListener("click", () => {
  resetProgramEditor();
  programDialog.showModal();
});

addProgramRequirementButton.addEventListener("click", () => addProgramRequirement());

document.querySelector("#close-program").addEventListener("click", () => {
  programDialog.close();
  resetProgramEditor();
});

programDialog.addEventListener("close", resetProgramEditor);

programForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(programForm);
  let requirements;
  try {
    requirements = readProgramRequirements();
  } catch (error) {
    programMessage.textContent = error.message;
    programMessage.classList.add("error");
    return;
  }

  saveProgramButton.disabled = true;
  programMessage.textContent = editingProgram ? "Saving changes…" : "Creating program…";
  programMessage.classList.remove("error");

  const programValues = {
    name: String(formData.get("name")).trim(),
    category: String(formData.get("category")),
    description: String(formData.get("description")).trim(),
    eligibility: String(formData.get("eligibility")).trim(),
    requirements,
    application_deadline: String(formData.get("application_deadline")) || null,
    slot_limit: Number(formData.get("slot_limit")),
  };
  const result = editingProgram
    ? await supabase
      .from("programs")
      .update(programValues)
      .eq("id", editingProgram.id)
      .select("id")
    : await supabase
      .from("programs")
      .insert({ ...programValues, is_active: true });

  saveProgramButton.disabled = false;
  if (result.error) {
    programMessage.textContent = `Could not ${editingProgram ? "modify" : "create"} program: ${result.error.message}`;
    programMessage.classList.add("error");
    return;
  }
  if (editingProgram && !result.data?.length) {
    programMessage.textContent = "The program was not saved. Your account may be missing an update policy.";
    programMessage.classList.add("error");
    return;
  }

  const wasEditing = Boolean(editingProgram);
  programDialog.close();
  resetProgramEditor();
  await loadDashboard();
  setDashboardMessage(wasEditing ? "Program updated." : "Program created.");
});

if (!configIsPresent) {
  showAccessMessage("Set your Supabase project URL and publishable key in js/supabase-config.js, then reload this page.", true);
} else {
  supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

  document.querySelector("#sign-out").addEventListener("click", async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      setDashboardMessage(`Could not sign out: ${error.message}`, true);
      return;
    }
    applications = [];
    programs = [];
    redirectToLogin();
  });

  searchInput.addEventListener("input", renderApplications);
  statusFilter.addEventListener("change", renderApplications);
  supabase.auth.getSession().then(({ data, error }) => {
    if (error) {
      showAccessMessage(`Could not restore your session: ${error.message}`, true);
      return;
    }
    verifyAdmin(data.session?.user);
  });

  supabase.auth.onAuthStateChange((event, session) => {
    if (event === "SIGNED_OUT" || !session) {
      currentUser = undefined;
      redirectToLogin();
    }
  });
}