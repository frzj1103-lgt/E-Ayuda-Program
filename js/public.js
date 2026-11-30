import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./supabase-config.js";

const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const cardsElement = document.querySelector("#program-cards");
const programMessage = document.querySelector("#program-message");
const programCount = document.querySelector("#program-count");
const applyDialog = document.querySelector("#apply-dialog");
const applyForm = document.querySelector("#apply-form");
const applyMessage = document.querySelector("#apply-message");
const submitButton = document.querySelector("#submit-application");
const programDocumentRequirements = document.querySelector("#program-document-requirements");
let programs = [];
let selectedCategory = "all";
let selectedProgram;
let userApplicationsByProgram = new Map();

const signatureCanvas = document.querySelector("#signature-canvas");
const signatureContext = signatureCanvas.getContext("2d");
let isDrawing = false;
let hasDrawn = false;

function clearSignature() {
  signatureContext.fillStyle = "#fff";
  signatureContext.fillRect(0, 0, signatureCanvas.width, signatureCanvas.height);
  signatureContext.strokeStyle = "#000";
  signatureContext.lineWidth = 2.5;
  signatureContext.lineCap = "round";
  hasDrawn = false;
}
clearSignature();

function signaturePoint(event) {
  const rect = signatureCanvas.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) * signatureCanvas.width) / rect.width,
    y: ((event.clientY - rect.top) * signatureCanvas.height) / rect.height,
  };
}

signatureCanvas.addEventListener("pointerdown", (event) => {
  isDrawing = true;
  const { x, y } = signaturePoint(event);
  signatureContext.beginPath();
  signatureContext.moveTo(x, y);
});
signatureCanvas.addEventListener("pointermove", (event) => {
  if (!isDrawing) return;
  const { x, y } = signaturePoint(event);
  signatureContext.lineTo(x, y);
  signatureContext.stroke();
  hasDrawn = true;
});
signatureCanvas.addEventListener("pointerup", () => { isDrawing = false; });
signatureCanvas.addEventListener("pointerleave", () => { isDrawing = false; });
document.querySelector("#clear-signature").addEventListener("click", clearSignature);

function updateSignatureMode() {
  const mode = document.querySelector('input[name="signature-mode"]:checked').value;
  document.querySelector("#signature-draw-box").hidden = mode !== "draw";
  document.querySelector("#signature-upload-box").hidden = mode !== "upload";
}
for (const radio of document.querySelectorAll('input[name="signature-mode"]')) {
  radio.addEventListener("change", updateSignatureMode);
}

async function uploadFile(file, userId, label) {
  const extension = file.name ? file.name.split(".").pop() : "png";
  const safeLabel = label.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
  const path = `${userId}/${crypto.randomUUID()}-${safeLabel}.${extension}`;
  const { error } = await supabase.storage.from("application-files").upload(path, file);
  if (error) throw error;
  return path;
}

function renderProgramDocumentRequirements(requirements = []) {
  programDocumentRequirements.replaceChildren();
  for (const [index, requirement] of requirements.entries()) {
    const label = createElement("label", "program-document-label", requirement);
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,image/*";
    input.required = true;
    input.dataset.requirementName = requirement;
    input.id = `program-document-${index}`;
    label.htmlFor = input.id;
    programDocumentRequirements.append(label, input);
  }
  programDocumentRequirements.hidden = requirements.length === 0;
}
function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function formatDeadline(value) {
  if (!value) return "No deadline listed";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "Deadline not available";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function categoryKey(value) {
  const category = String(value ?? "").toLowerCase();
  if (category.includes("food")) return "food";
  if (category.includes("education") || category.includes("school")) return "education";
  if (category.includes("financial") || category.includes("cash")) return "financial";
  return "other";
}

function renderPrograms() {
  cardsElement.replaceChildren();
  const today = new Date().toISOString().slice(0, 10);
  const visiblePrograms = programs.filter((program) => {
    const accepting = program.is_active && (!program.application_deadline || program.application_deadline >= today);
    return accepting && (selectedCategory === "all" || categoryKey(program.category) === selectedCategory);
  });

  if (visiblePrograms.length === 0) {
    cardsElement.append(createElement("p", "program-message", "No programs are currently available in this category."));
    return;
  }

  for (const program of visiblePrograms) {
    const card = createElement("article", "program-card");
    const top = createElement("div", "program-top");
    const categoryLabel = categoryKey(program.category) === "other"
      ? String(program.category).toUpperCase()
      : `${categoryKey(program.category).toUpperCase()} ASSISTANCE`;
    top.append(
      createElement("span", "program-tag", categoryLabel),
      createElement("span", "slots", `${program.slot_limit} slots`),
    );
    const title = createElement("h3", "", program.name);
    const description = createElement("p", "program-description", program.description);
    const eligibility = createElement("div", "eligibility-box");
    eligibility.append(
      createElement("span", "mini-icon", "◌"),
      createElement("span", "eligibility-title", "Who can apply"),
      createElement("span", "muted", program.eligibility),
    );
    const deadline = createElement("div", "meta-row");
    deadline.append(
      createElement("span", "meta-icon", "◷"),
      createElement("span", "", "Application deadline"),
      createElement("strong", "", formatDeadline(program.application_deadline)),
    );
    const requirements = createElement("ul", "requirement-list");
    for (const requirement of program.requirements ?? []) {
      requirements.append(createElement("li", "", requirement));
    }

    const applicationStatus = userApplicationsByProgram.get(program.id)?.status;
    const hasActiveApplication = applicationStatus === "pending" || applicationStatus === "confirmed";
    const isRejected = applicationStatus === "rejected";
    const button = createElement(
      "button",
      "apply-btn",
      hasActiveApplication
        ? applicationStatus === "confirmed" ? "Application confirmed" : "Application pending"
        : isRejected ? "Apply again →" : "Apply for this program →",
    );
    button.type = "button";
    button.disabled = hasActiveApplication;
    if (!hasActiveApplication) {
      button.addEventListener("click", () => openApplication(program));
    }
    card.append(top, title, description, eligibility, deadline, requirements, button);
    cardsElement.append(card);
  }
}

function setMessage(message, isError = false) {
  programMessage.textContent = message;
  programMessage.classList.toggle("error-message", isError);
}

async function loadPrograms() {
  setMessage("");
  userApplicationsByProgram = new Map();
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    setMessage(`Could not verify sign-in: ${sessionError.message}`, true);
    return;
  }

  const userId = sessionData.session?.user.id;
  let applicationStatusError = "";
  if (userId) {
    const { data: applications, error: applicationsError } = await supabase
      .from("applications")
      .select("program_id,status")
      .eq("applicant_user_id", userId)
      .in("status", ["pending", "confirmed", "rejected"]);
    if (applicationsError) {
      applicationStatusError = `Could not check your existing applications: ${applicationsError.message}`;
    } else {
      for (const application of applications ?? []) {
        const previous = userApplicationsByProgram.get(application.program_id);
        if (!previous || application.status === "pending" || application.status === "confirmed") {
          userApplicationsByProgram.set(application.program_id, application);
        }
      }
    }
  }
  const { data, error } = await supabase
    .from("programs")
    .select("id,name,category,description,eligibility,requirements,application_deadline,slot_limit,is_active")
    .eq("is_active", true)
    .order("created_at", { ascending: false });

  if (error) {
    programCount.textContent = "Programs unavailable";
    cardsElement.replaceChildren(createElement("p", "program-message", "Programs could not be loaded."));
    setMessage(`Could not load programs: ${error.message}`, true);
    return;
  }

  programs = data ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const acceptingCount = programs.filter((program) =>
    program.is_active && (!program.application_deadline || program.application_deadline >= today),
  ).length;
  programCount.textContent = `${acceptingCount} active ${acceptingCount === 1 ? "program" : "programs"}`;
  renderPrograms();
  if (applicationStatusError) setMessage(applicationStatusError, true);
}

async function openApplication(program) {
  selectedProgram = program;
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    setMessage(`Could not verify sign-in: ${error.message}`, true);
    return;
  }
  if (!data.session) {
    const loginUrl = new URL("../index.html", window.location.href);
    loginUrl.searchParams.set("program", program.id);
    window.location.href = loginUrl.href;
    return;
  }

  const existing = await supabase
    .from("applications")
    .select("status")
    .eq("applicant_user_id", data.session.user.id)
    .eq("program_id", program.id)
    .in("status", ["pending", "confirmed"])
    .limit(1);
  if (existing.error) {
    setMessage(`Could not check your existing application: ${existing.error.message}`, true);
    return;
  }
  if (existing.data?.length) {
    setMessage(
      existing.data[0].status === "confirmed"
        ? "This application has already been confirmed."
        : "You already have a pending application for this program.",
      true,
    );
    await loadPrograms();
    return;
  }

  document.querySelector("#apply-program-name").textContent = program.name;
  document.querySelector("#apply-account").textContent = `Applying as ${data.session.user.email}`;
  applyForm.reset();
  renderProgramDocumentRequirements(program.requirements ?? []);
  clearSignature();
  updateSignatureMode();
  document.querySelector("#applicant-email").value = data.session.user.email ?? "";
  document.querySelector("#apply-message").textContent = "Your email is taken from your signed-in account.";
  applyDialog.showModal();
}

document.querySelector("#close-apply").addEventListener("click", () => applyDialog.close());

const signOutButton = document.querySelector("#home-sign-out");
signOutButton.addEventListener("click", async () => {
  signOutButton.disabled = true;
  const { error } = await supabase.auth.signOut();
  signOutButton.disabled = false;
  if (error) {
    setMessage(`Could not sign out: ${error.message}`, true);
    return;
  }
  window.location.replace(new URL("../index.html", import.meta.url).href);
});

for (const tab of document.querySelectorAll(".filter-tabs .tab")) {
  tab.addEventListener("click", () => {
    selectedCategory = tab.dataset.category;
    for (const item of document.querySelectorAll(".filter-tabs .tab")) {
      const active = item === tab;
      item.classList.toggle("active", active);
      item.setAttribute("aria-pressed", String(active));
    }
    renderPrograms();
  });
}

applyForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!selectedProgram) return;

  const sessionResult = await supabase.auth.getSession();
  if (sessionResult.error) {
    applyMessage.textContent = `Could not verify sign-in: ${sessionResult.error.message}`;
    return;
  }
  const session = sessionResult.data.session;
  if (!session) {
    applyMessage.textContent = "Your session expired. Sign in again to submit your application.";
    return;
  }

  const firstName = document.querySelector("#applicant-first-name").value.trim();
  const middleName = document.querySelector("#applicant-middle-name").value.trim();
  const lastName = document.querySelector("#applicant-last-name").value.trim();
  const age = Number(document.querySelector("#applicant-age").value);
  const sex = document.querySelector("#applicant-sex").value;
  const address = document.querySelector("#applicant-address").value.trim();
  const signatureMode = document.querySelector('input[name="signature-mode"]:checked').value;
  const signatureFile = document.querySelector("#signature-file").files[0];
  const requiredDocuments = [...programDocumentRequirements.querySelectorAll("input[type='file']")];

  if (firstName.length < 2 || lastName.length < 2) {
    applyMessage.textContent = "Enter your first and last name.";
    return;
  }
  if (!Number.isInteger(age) || age < 1 || age > 120) {
    applyMessage.textContent = "Enter a valid age.";
    return;
  }
  if (!sex) {
    applyMessage.textContent = "Select your sex.";
    return;
  }
  if (address.length < 10) {
    applyMessage.textContent = "Enter your complete address.";
    return;
  }
  if (signatureMode === "draw" && !hasDrawn) {
    applyMessage.textContent = "Please draw your signature.";
    return;
  }
  if (signatureMode === "upload" && !signatureFile) {
    applyMessage.textContent = "Upload a photo of your signature.";
    return;
  }
  if (requiredDocuments.some((input) => !input.files.length)) {
    applyMessage.textContent = "Upload every required program document.";
    return;
  }

  submitButton.disabled = true;
  applyMessage.textContent = "Submitting your application…";

  const uploadedPaths = [];
  let replacedFilePaths = [];
  try {
    const userId = session.user.id;
    const signature = signatureMode === "draw"
      ? await new Promise((resolve) => signatureCanvas.toBlob(resolve, "image/png"))
      : signatureFile;
    const signaturePath = await uploadFile(signature, userId, "signature");
    uploadedPaths.push(signaturePath);
    const documents = [];
    let idPath = null;
    for (const input of requiredDocuments) {
      const path = await uploadFile(input.files[0], userId, "program-document");
      uploadedPaths.push(path);
      if (/^(valid )?government id$/i.test(input.dataset.requirementName.trim())) idPath = path;
      documents.push({
        requirement_name: input.dataset.requirementName,
        storage_path: path,
      });
    }

    const { data: rejectedApplications, error: rejectedApplicationsError } = await supabase
      .from("applications")
      .select("id,id_path,signature_path")
      .eq("applicant_user_id", userId)
      .eq("program_id", selectedProgram.id)
      .eq("status", "rejected");
    if (rejectedApplicationsError) throw rejectedApplicationsError;

    replacedFilePaths = (rejectedApplications ?? []).flatMap((application) => [
      application.id_path,
      application.signature_path,
    ]).filter(Boolean);
    const rejectedApplicationIds = (rejectedApplications ?? []).map((application) => application.id);
    if (rejectedApplicationIds.length) {
      const { data: rejectedDocuments, error: rejectedDocumentsError } = await supabase
        .from("application_documents")
        .select("storage_path")
        .in("application_id", rejectedApplicationIds);
      if (rejectedDocumentsError) throw rejectedDocumentsError;
      replacedFilePaths.push(...(rejectedDocuments ?? []).map((document) => document.storage_path));
      replacedFilePaths = [...new Set(replacedFilePaths)];
    }

    const { error } = await supabase.rpc("submit_application_with_documents", {
      p_program_id: selectedProgram.id,
      p_first_name: firstName,
      p_middle_name: middleName,
      p_last_name: lastName,
      p_age: age,
      p_sex: sex,
      p_address: address,
      p_id_path: idPath,
      p_signature_path: signaturePath,
      p_documents: documents,
    });
    if (error) throw error;
  } catch (error) {
    submitButton.disabled = false;
    let cleanupMessage = "";
    if (uploadedPaths.length) {
      try {
        const { error: cleanupError } = await supabase.storage.from("application-files").remove(uploadedPaths);
        if (cleanupError) cleanupMessage = ` Uploaded files could not be cleaned up: ${cleanupError.message}`;
      } catch (cleanupError) {
        cleanupMessage = ` Uploaded files could not be cleaned up: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`;
      }
    }
    applyMessage.textContent = `Could not submit application: ${error.message}.${cleanupMessage}`;
    return;
  }

  let replacementCleanupWarning = "";
  if (replacedFilePaths.length) {
    applyMessage.textContent = "Application submitted. Cleaning up replaced application files…";
    try {
      const { error } = await supabase.storage.from("application-files").remove(replacedFilePaths);
      if (error) replacementCleanupWarning = ` Previous rejected files could not be removed: ${error.message}`;
    } catch (error) {
      replacementCleanupWarning = ` Previous rejected files could not be removed: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  submitButton.disabled = false;
  applyDialog.close();
  applyForm.reset();
  clearSignature();
  updateSignatureMode();
  userApplicationsByProgram.set(selectedProgram.id, { status: "pending" });
  renderPrograms();
  setMessage(
    `Application submitted. Sign in to your account to track its status.${replacementCleanupWarning}`,
    Boolean(replacementCleanupWarning),
  );
});
async function initializeHomePage() {
  const { data, error } = await supabase.auth.getSession();
  if (error) {
    programCount.textContent = "Sign-in could not be verified";
    setMessage(`Could not verify sign-in: ${error.message}`, true);
    return;
  }
  if (!data.session) {
    const loginUrl = new URL("../index.html", window.location.href);
    const programId = new URLSearchParams(window.location.search).get("apply");
    if (programId) loginUrl.searchParams.set("program", programId);
    window.location.replace(loginUrl.href);
    return;
  }

  const programToApply = new URLSearchParams(window.location.search).get("apply");
  if (programToApply) {
    window.history.replaceState({}, "", window.location.pathname);
    await loadPrograms();
    const program = programs.find((item) => item.id === programToApply);
    if (program) await openApplication(program);
    return;
  }
  await loadPrograms();
}

initializeHomePage();