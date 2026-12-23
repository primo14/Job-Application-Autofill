const fillButton = document.getElementById("fill");
const overwriteBox = document.getElementById("overwrite");
const statusText = document.getElementById("profile-status");
const resultBox = document.getElementById("result");
const trackOnFillBox = document.getElementById("track-on-fill");
const trackButton = document.getElementById("track");
const trackerStatus = document.getElementById("tracker-status");
const trackerSetup = document.getElementById("tracker-setup");
const trackResult = document.getElementById("track-result");
const PAGE_TEXT_LIMIT = 20000; // enough for the job title, company and location, and keeps the AI request small
let trackerConnected = false;

function showResult(message, isError = false) {
  resultBox.hidden = false;
  resultBox.classList.toggle("error", isError);
  resultBox.textContent = message;
}

async function saveSettings(changes) {
  const { settings = {} } = await chrome.storage.local.get("settings");
  await chrome.storage.local.set({ settings: { ...settings, ...changes } });
}

// ---- Job tracker ----

function showTrackResult(reply) {
  trackResult.hidden = false;
  trackResult.classList.toggle("error", !reply.ok);
  trackResult.replaceChildren();
  if (!reply.ok) {
    trackResult.textContent = reply.error || "The job tracker didn't answer.";
    if (reply.notConnected) showTrackerStatus({ ok: false, notConnected: true });
    return;
  }
  const job = [reply.role, reply.company].filter(Boolean).join(" at ") || "This job";
  const text = {
    added: `Added to your tracker: ${job} (${reply.status}).`,
    updated: `${job} is now marked as Applied in your tracker.`,
    duplicate: `Already in your tracker: ${job} (${reply.status}).`,
  }[reply.result] || "Done.";
  trackResult.append(text);
  if (reply.notionUrl) {
    const link = document.createElement("a");
    link.href = reply.notionUrl;
    link.target = "_blank";
    link.textContent = "Open in Notion";
    trackResult.append(" ", link);
  }
}

function showTrackerStatus(reply) {
  trackerConnected = !!reply.ok;
  trackButton.disabled = !trackerConnected;
  trackerSetup.hidden = !reply.notConnected;
  if (reply.ok) {
    trackerStatus.textContent = "Job tracker connected.";
  } else if (reply.notConnected) {
    trackerStatus.textContent = "The job tracker isn't connected to this browser yet.";
    document.getElementById("connect-command").textContent = `.venv/bin/add-job --connect-browser ${chrome.runtime.id}`;
  } else if (reply.missing && reply.missing.length) {
    trackerStatus.textContent = `Job tracker found, but its .env file is missing ${reply.missing.join(", ")}.`;
  } else {
    trackerStatus.textContent = reply.error || "The job tracker didn't answer.";
  }
}

async function checkTracker() {
  showTrackerStatus(await chrome.runtime.sendMessage({ type: "tracker-ping" }));
}

// The current tab's address and text; the job description is in the main page, not in an embedded form
async function currentJobPage(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: (limit) => ({ url: location.href, text: `${document.title}\n${document.body.innerText}`.slice(0, limit) }),
    args: [PAGE_TEXT_LIMIT],
  });
  return result;
}

// Sends the job to the tracker. The background script finishes the job even if the popup closes.
async function trackJob(tab, status) {
  trackResult.hidden = false;
  trackResult.classList.remove("error");
  trackResult.textContent = "Adding to your job tracker… (this takes a few seconds)";
  try {
    const page = await currentJobPage(tab);
    showTrackResult(await chrome.runtime.sendMessage({ type: "tracker-track", ...page, status }));
  } catch (err) {
    showTrackResult({ ok: false, error: `Couldn't read this page: ${err.message}` });
  }
}

async function init() {
  const { profile = {}, settings = {} } = await chrome.storage.local.get(["profile", "settings"]);
  overwriteBox.checked = !!settings.overwrite;
  trackOnFillBox.checked = settings.trackOnFill !== false;
  checkTracker();

  const name = profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(" ");
  const savedCount = Object.values(profile).filter((v) => typeof v === "string" && v.trim()).length +
    (profile.experiences || []).length;
  if (savedCount === 0) {
    statusText.textContent = "No profile saved yet. Add your details first.";
    return;
  }
  statusText.textContent = `Profile: ${name || "unnamed"} (${savedCount} fields saved)`;
  fillButton.disabled = false;
}

// If no skills are saved yet, finds them in the saved resume and saves them (they can be edited on the profile page)
async function addSkillsFromResume(profile, resume) {
  if ((profile.skills || "").trim() || !resume) return;
  try {
    const text = await globalThis.JobAutofillResume.readResumeText(resume);
    const skills = globalThis.JobAutofillSkills.extractSkills(text);
    if (!skills.length) return;
    profile.skills = skills.join("\n");
    await chrome.storage.local.set({ profile });
  } catch (err) {
    console.warn("[Job App Autofill] Couldn't read skills from the resume:", err);
  }
}

// Injects the fill script into every frame of the current tab it can reach, then runs it there.
// Application forms are often embedded in an iframe (e.g. a Greenhouse board on a company site).
async function fillPage() {
  fillButton.disabled = true;
  resultBox.hidden = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const { profile = {}, resume = null } = await chrome.storage.local.get(["profile", "resume"]);
    const overwrite = overwriteBox.checked;
    await addSkillsFromResume(profile, resume);

    const run = (target) => chrome.scripting
      .executeScript({ target, files: ["profile-fields.js", "fill.js"] })
      .then(() => chrome.scripting.executeScript({
        target,
        func: (data) => globalThis.JobAutofill.fill(data),
        args: [{ profile, resume, overwrite }],
      }));

    let results;
    try {
      results = await run({ tabId: tab.id, allFrames: true });
    } catch {
      // Some frames can't be accessed without extra permissions; fall back to the main page
      results = await run({ tabId: tab.id });
    }

    const filled = results.flatMap((r) => (r.result && r.result.filled) || []);
    if (filled.length === 0) {
      showResult("No matching empty fields found on this page.");
    } else {
      showResult(`Filled ${filled.length} field${filled.length === 1 ? "" : "s"}: ${[...new Set(filled)].join(", ")}. ` +
        "Please review everything before submitting.");
    }
    // Filling means you've started applying; "Track this job" after submitting marks it Applied
    // (Not waiting for the connection check: if the tracker isn't set up, the reply says so)
    if (filled.length && trackOnFillBox.checked) trackJob(tab, "In progress");
  } catch (err) {
    showResult(`Couldn't fill this page: ${err.message}`, true);
  } finally {
    fillButton.disabled = false;
  }
}

fillButton.addEventListener("click", fillPage);
overwriteBox.addEventListener("change", () => saveSettings({ overwrite: overwriteBox.checked }));
trackOnFillBox.addEventListener("change", () => saveSettings({ trackOnFill: trackOnFillBox.checked }));
trackButton.addEventListener("click", async () => {
  trackButton.disabled = true;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await trackJob(tab, "Applied");
  trackButton.disabled = !trackerConnected;
});
document.getElementById("copy-command").addEventListener("click", async (event) => {
  await navigator.clipboard.writeText(document.getElementById("connect-command").textContent);
  event.target.textContent = "Copied";
});
document.getElementById("edit-profile").addEventListener("click", () => chrome.runtime.openOptionsPage());

// What happened with each skill on the last page filled, to send when skills aren't picked correctly.
// Saved by the page as it goes, so it's there even if this popup closed during filling.
const copyReportButton = document.getElementById("copy-skills-report");
async function showSkillsReportButton() {
  const { skillsReport } = await chrome.storage.local.get("skillsReport");
  copyReportButton.hidden = !skillsReport;
}
copyReportButton.addEventListener("click", async () => {
  const { skillsReport = "" } = await chrome.storage.local.get("skillsReport");
  await navigator.clipboard.writeText(skillsReport);
  copyReportButton.textContent = "Copied skills report";
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.skillsReport) showSkillsReportButton();
  if (changes.skillsMissed) showMissedSkills();
});
showSkillsReportButton();

// Skills the last filled page didn't have under the profile's wording, with what it offered instead,
// so they can be added by hand or reworded on the profile page
const missedBox = document.getElementById("skills-missed");
async function showMissedSkills() {
  const { skillsMissed } = await chrome.storage.local.get("skillsMissed");
  const items = (skillsMissed && skillsMissed.items) || [];
  missedBox.hidden = !items.length;
  missedBox.replaceChildren();
  if (!items.length) return;
  const heading = document.createElement("strong");
  heading.textContent = `${items.length} skill${items.length === 1 ? "" : "s"} not added on ${skillsMissed.site}:`;
  const list = document.createElement("ul");
  for (const { skill, suggestions } of items) {
    const li = document.createElement("li");
    li.textContent = suggestions.length
      ? `${skill}: the site offers ${suggestions.slice(0, 4).map((s) => `"${s}"`).join(", ")}`
      : `${skill}: the site listed nothing for it`;
    list.appendChild(li);
  }
  const fix = document.createElement("button");
  fix.className = "link";
  fix.type = "button";
  fix.textContent = "Reword them on my profile";
  fix.addEventListener("click", () => chrome.runtime.openOptionsPage());
  missedBox.append(heading, list, "Add them on the page yourself, or ", fix, ".");
}
showMissedSkills();

init();
