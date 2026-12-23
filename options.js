const { FIELD_DEFS } = globalThis.JobAutofillFields;
const MAX_RESUME_BYTES = 4 * 1024 * 1024;

const form = document.getElementById("profile-form");
const fieldsContainer = document.getElementById("fields");
const saveStatus = document.getElementById("save-status");
const resumeStatus = document.getElementById("resume-status");
const resumeInput = document.getElementById("resume-file");
const removeResumeButton = document.getElementById("remove-resume");

// Builds the form from the field definitions, one section per group
function buildForm() {
  let section = null, currentGroup = null;
  for (const def of FIELD_DEFS) {
    if (def.fileOnly) continue;
    if (def.group !== currentGroup) {
      currentGroup = def.group;
      section = document.createElement("section");
      const heading = document.createElement("h2");
      heading.textContent = def.group;
      section.appendChild(heading);
      fieldsContainer.appendChild(section);
    }

    const row = document.createElement("label");
    row.className = "field";
    const caption = document.createElement("span");
    caption.textContent = def.label;
    row.appendChild(caption);

    let input;
    if (def.input === "textarea") {
      input = document.createElement("textarea");
      input.rows = 8;
    } else if (def.input === "yesno") {
      input = document.createElement("select");
      for (const [value, text] of [["", "Don't fill"], ["Yes", "Yes"], ["No", "No"]]) {
        input.add(new Option(text, value));
      }
    } else {
      input = document.createElement("input");
      input.type = def.input || "text";
    }
    input.name = def.key;
    if (def.hint) input.placeholder = def.hint;
    row.appendChild(input);
    section.appendChild(row);
    if (def.key === "yearsExperience") section.appendChild(buildExperienceSection());
    if (def.key === "skills") section.appendChild(buildSkillsTools());
  }
}

// ---- Skills, read from the saved resume ----

let skillsStatus;

function buildSkillsTools() {
  const row = document.createElement("div");
  row.className = "skills-tools";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "secondary";
  button.textContent = "Get skills from my resume";
  button.addEventListener("click", () => importSkills({ replace: true }));
  skillsStatus = document.createElement("span");
  skillsStatus.className = "muted";
  skillsStatus.setAttribute("role", "status");
  row.append(button, skillsStatus);
  const wrapper = document.createElement("div");
  missedPanel = document.createElement("div");
  missedPanel.className = "missed-skills";
  missedPanel.hidden = true;
  wrapper.append(row, missedPanel);
  return wrapper;
}

// ---- Skills the last filled page didn't have under these names ----

let missedPanel;

const skillLines = () => form.elements.skills.value.split("\n").map((line) => line.trim()).filter(Boolean);
const hasSkill = (name) => skillLines().some((line) => line.toLowerCase() === name.toLowerCase());

// Lists each missed skill with what the site offered instead. A suggestion adds that wording to the skills box;
// "Remove" takes the original out. Nothing is saved until Save is clicked.
async function showMissedSkills() {
  const { skillsMissed } = await chrome.storage.local.get("skillsMissed");
  const items = (skillsMissed && skillsMissed.items) || [];
  missedPanel.hidden = !items.length;
  missedPanel.replaceChildren();
  if (!items.length) return;

  const heading = document.createElement("h3");
  heading.textContent = `Not found on ${skillsMissed.site} (${new Date(skillsMissed.at).toLocaleDateString()})`;
  const intro = document.createElement("p");
  intro.className = "muted";
  intro.textContent = "These skills weren't listed under your wording. Click one of the site's names to add it to " +
    "your skills, then click Save. Keep your own wording too if other sites use it.";
  missedPanel.append(heading, intro);

  for (const { skill, suggestions } of items) {
    const item = document.createElement("div");
    item.className = "missed-skill";
    const name = document.createElement("strong");
    name.textContent = skill;
    item.append(name);
    for (const suggestion of suggestions) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "chip";
      add.textContent = hasSkill(suggestion) ? `✓ ${suggestion}` : `+ ${suggestion}`;
      add.disabled = hasSkill(suggestion);
      add.addEventListener("click", () => {
        const box = form.elements.skills;
        if (!hasSkill(suggestion)) box.value = [...skillLines(), suggestion].join("\n");
        add.textContent = `✓ ${suggestion}`;
        add.disabled = true;
        flash(`Added "${suggestion}". Click Save to keep it.`);
      });
      item.append(add);
    }
    if (!suggestions.length) {
      const none = document.createElement("span");
      none.className = "muted";
      none.textContent = "The site listed nothing similar.";
      item.append(none);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "link";
    remove.textContent = `Remove "${skill}"`;
    remove.hidden = !hasSkill(skill);
    remove.addEventListener("click", () => {
      form.elements.skills.value = skillLines().filter((line) => line.toLowerCase() !== skill.toLowerCase()).join("\n");
      remove.hidden = true;
      flash(`Removed "${skill}". Click Save to keep the change.`);
    });
    item.append(remove);
    missedPanel.append(item);
  }

  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "link";
  clear.textContent = "Clear this list";
  clear.addEventListener("click", async () => {
    await chrome.storage.local.remove("skillsMissed");
    missedPanel.hidden = true;
  });
  missedPanel.append(clear);
}

// Reads the saved resume, lists the skills found in it, and saves them to the profile.
// With replace off, only fills the skills box if it's empty (used automatically on load and after uploading).
async function importSkills({ replace }) {
  const box = form.elements.skills;
  if (!replace && box.value.trim()) return;
  const { resume = null, profile = {} } = await chrome.storage.local.get(["resume", "profile"]);
  if (!resume) {
    if (replace) skillsStatus.textContent = "Upload your resume below first.";
    return;
  }
  skillsStatus.textContent = "Reading your resume…";
  try {
    const text = await globalThis.JobAutofillResume.readResumeText(resume);
    const skills = globalThis.JobAutofillSkills.extractSkills(text);
    if (!skills.length) {
      skillsStatus.textContent = "No skills found in your resume. You can type them in.";
      return;
    }
    box.value = skills.join("\n");
    await chrome.storage.local.set({ profile: { ...profile, skills: box.value } });
    skillsStatus.textContent = `Found ${skills.length} skills in ${resume.name} and saved them. Remove any that don't fit.`;
  } catch (err) {
    skillsStatus.textContent = err.message;
  }
}

// ---- Work experience: a list of jobs, most recent first ----

const EXPERIENCE_INPUTS = [
  { key: "title", label: "Job title" },
  { key: "company", label: "Company" },
  { key: "location", label: "Location", hint: "e.g. Boston, MA or Remote" },
  { key: "start", label: "Start date", type: "month" },
  { key: "end", label: "End date", type: "month" },
  { key: "current", label: "I currently work here", type: "checkbox" },
  { key: "description", label: "Description", type: "textarea", hint: "What you did and achieved in this role" },
];
let experienceList;

function buildExperienceSection() {
  const wrapper = document.createElement("div");
  const heading = document.createElement("h3");
  heading.textContent = "Work experience";
  const note = document.createElement("p");
  note.className = "muted";
  note.textContent = "Most recent first. Filled into forms that ask for each job separately.";
  experienceList = document.createElement("div");
  const addButton = document.createElement("button");
  addButton.type = "button";
  addButton.className = "secondary";
  addButton.textContent = "+ Add a job";
  addButton.addEventListener("click", () => addExperienceCard({}).querySelector("input").focus());
  wrapper.append(heading, note, experienceList, addButton);
  return wrapper;
}

function addExperienceCard(job) {
  const card = document.createElement("fieldset");
  card.className = "experience";
  card.appendChild(document.createElement("legend"));

  for (const spec of EXPERIENCE_INPUTS) {
    const row = document.createElement("label");
    row.className = spec.type === "checkbox" ? "checkbox" : "field";
    let input;
    if (spec.type === "textarea") {
      input = document.createElement("textarea");
      input.rows = 4;
    } else {
      input = document.createElement("input");
      input.type = spec.type || "text";
    }
    input.dataset.key = spec.key;
    if (spec.type === "month") input.placeholder = "YYYY-MM";
    if (spec.hint) input.placeholder = spec.hint;
    if (spec.type === "checkbox") input.checked = !!job.current;
    else input.value = job[spec.key] || "";

    const caption = document.createElement("span");
    caption.textContent = spec.label;
    if (spec.type === "checkbox") row.append(input, caption);
    else row.append(caption, input);
    card.appendChild(row);
  }

  const current = card.querySelector("[data-key=current]");
  const end = card.querySelector("[data-key=end]");
  const syncEnd = () => { end.disabled = current.checked; };
  current.addEventListener("change", syncEnd);
  syncEnd();

  const controls = document.createElement("div");
  controls.className = "card-controls";
  for (const [text, action] of [["Move up", -1], ["Move down", 1], ["Remove", 0]]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link";
    button.textContent = text;
    button.addEventListener("click", () => {
      if (action === 0) card.remove();
      else if (action < 0 && card.previousElementSibling) card.previousElementSibling.before(card);
      else if (action > 0 && card.nextElementSibling) card.nextElementSibling.after(card);
      renumberExperiences();
    });
    controls.appendChild(button);
  }
  card.appendChild(controls);

  experienceList.appendChild(card);
  renumberExperiences();
  return card;
}

function renumberExperiences() {
  [...experienceList.children].forEach((card, i) => { card.querySelector("legend").textContent = `Job ${i + 1}`; });
}

function readExperiences() {
  return [...experienceList.children].map((card) => {
    const job = {};
    for (const input of card.querySelectorAll("[data-key]")) {
      job[input.dataset.key] = input.type === "checkbox" ? input.checked : input.value.trim();
    }
    if (job.current) job.end = "";
    return job;
  }).filter((job) => EXPERIENCE_INPUTS.some(({ key }) => key !== "current" && job[key]));
}

function showResumeStatus(resume) {
  resumeStatus.textContent = resume
    ? `Saved: ${resume.name} (${Math.round((resume.size || 0) / 1024)} KB)`
    : "No resume saved.";
  removeResumeButton.hidden = !resume;
}

async function load() {
  const { profile = {}, resume = null } = await chrome.storage.local.get(["profile", "resume"]);
  for (const [key, value] of Object.entries(profile)) {
    if (key !== "experiences" && form.elements[key]) form.elements[key].value = value;
  }
  for (const job of profile.experiences || []) addExperienceCard(job);
  if (!experienceList.children.length) addExperienceCard({});
  showResumeStatus(resume);
  importSkills({ replace: false });
  showMissedSkills();
}

function flash(message) {
  saveStatus.textContent = message;
  setTimeout(() => { if (saveStatus.textContent === message) saveStatus.textContent = ""; }, 2500);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const profile = {};
  for (const def of FIELD_DEFS) {
    if (!def.fileOnly) profile[def.key] = form.elements[def.key].value.trim();
  }
  profile.experiences = readExperiences();
  const badDate = profile.experiences.find((job) => [job.start, job.end].some((d) => d && !/^\d{4}-\d{2}$/.test(d)));
  if (badDate) {
    flash(`Please enter dates for "${badDate.title || badDate.company || "a job"}" as YYYY-MM.`);
    return;
  }
  await chrome.storage.local.set({ profile });
  flash("Saved.");
});

resumeInput.addEventListener("change", () => {
  const file = resumeInput.files[0];
  if (!file) return;
  if (file.size > MAX_RESUME_BYTES) {
    flash("That file is over 4 MB. Please choose a smaller one.");
    resumeInput.value = "";
    return;
  }
  const reader = new FileReader();
  reader.onload = async () => {
    const resume = { name: file.name, type: file.type, size: file.size, dataUrl: reader.result };
    await chrome.storage.local.set({ resume });
    showResumeStatus(resume);
    resumeInput.value = "";
    flash("Resume saved.");
    importSkills({ replace: false });
  };
  reader.readAsDataURL(file);
});

removeResumeButton.addEventListener("click", async () => {
  await chrome.storage.local.remove("resume");
  showResumeStatus(null);
  flash("Resume removed.");
});

buildForm();
load();
