// Runs fill.js on test/sample-form.html in a simulated browser (jsdom) and checks every field.
// Run with: npm test   (or: node test/fill.test.js)
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const { TEST_PROFILE, TEST_RESUME } = require("./test-profile.js");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

// Loads the sample form with the extension scripts injected, filling in browser features jsdom lacks
// The sample form's own script (its "Add another" button) runs too, like in a real page
function loadPage(html = read("test/sample-form.html")) {
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true });
  const { window } = dom;

  // jsdom doesn't do layout, so treat elements as visible unless they sit inside display:none
  window.Element.prototype.getClientRects = function () {
    for (let node = this; node; node = node.parentElement) {
      if (node.style && node.style.display === "none") return [];
    }
    return [{}];
  };
  window.CSS = { escape: (value) => String(value).replace(/["\\]/g, "\\$&") };
  // Minimal DataTransfer; file inputs accept its file list through an overridden setter
  window.DataTransfer = class {
    constructor() { const files = []; this.files = files; this.items = { add: (file) => files.push(file) }; }
  };
  Object.defineProperty(window.HTMLInputElement.prototype, "files", {
    get() { return this._testFiles || []; },
    set(list) { this._testFiles = list; },
  });

  // Injected twice on purpose: clicking "Fill" again must not break the page
  for (let i = 0; i < 2; i++) {
    window.eval(read("profile-fields.js"));
    window.eval(read("fill.js"));
  }
  return window;
}

let failures = 0, total = 0;
function check(description, actual, expected) {
  total++;
  if (actual !== expected) {
    failures++;
    console.error(`FAIL ${description}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function describe(el) {
  return el.id || el.name || el.getAttribute("placeholder") || el.getAttribute("aria-label") ||
    el.getAttribute("autocomplete") || el.outerHTML.slice(0, 60);
}

async function main() {
// 1. Fill a fresh form and compare every field with its data-expect value
{
  const window = loadPage();
  const { document } = window;
  const events = [];
  document.addEventListener("input", (e) => events.push(e.target), true);

  const result = await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: TEST_RESUME, overwrite: false });

  for (const el of document.querySelectorAll("[data-expect]")) check(describe(el), el.value, el.dataset.expect);
  for (const el of document.querySelectorAll("[data-expect-checked]")) {
    check(`radio ${el.name}=${el.value}`, el.checked, el.dataset.expectChecked === "true");
  }
  for (const el of document.querySelectorAll("[data-expect-file]")) {
    check(`file ${describe(el)}`, el.files.length ? el.files[0].name : "", el.dataset.expectFile);
  }
  check("input events fired for filled text fields", events.includes(document.getElementById("first_name")), true);
  console.log(`Filled ${result.filled.length} fields: ${[...new Set(result.filled)].join(", ")}`);

  // Entries 2 and 3 only exist after the fill clicked "Add another" twice
  const value = (id) => { const el = document.getElementById(id); return el ? el.value : "(missing)"; };
  check("form now has 3 experience entries", document.querySelectorAll(".experience-entry").length, 3);
  check("entry 2 title", value("exp-1-title"), "Junior Analyst");
  check("entry 2 company", value("exp-1-company"), "Globex");
  check("entry 2 location", value("exp-1-location"), "New York, NY");
  check("entry 2 start month", value("exp-1-start-month"), "6");
  check("entry 2 start year", value("exp-1-start-year"), "2018");
  check("entry 2 end month", value("exp-1-end-month"), "2");
  check("entry 2 end year", value("exp-1-end-year"), "2021");
  check("entry 2 not current", document.getElementById("exp-1-current").checked, false);
  check("entry 2 description", value("exp-1-description"), "Cleaned and modeled sales data.");
  check("entry 3 title", value("exp-2-title"), "Analytics Intern");
  check("entry 3 company", value("exp-2-company"), "Initech");
  check("entry 3 end month", value("exp-2-end-month"), "8");
  check("entry 3 end year", value("exp-2-end-year"), "2017");
  check("entry 3 description left empty", value("exp-2-description"), "");

  // Skills picker: each skill searched and picked; one the site doesn't list is skipped
  const pills = () => [...document.querySelectorAll("#skills-picked li")].map((li) => li.textContent);
  check("skills picked", pills().join(" | "), "Python (Programming Language) | SQL | Tableau (Software)");
  check("skills search box cleared", document.getElementById("skills-search").value, "");

  // 2. Filling again changes nothing, fills nothing new and adds no more entries
  const again = await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: TEST_RESUME, overwrite: false });
  check("second fill finds nothing left to fill", again.filled.length, 0);
  check("second fill adds no entries", document.querySelectorAll(".experience-entry").length, 3);
  check("second fill picks no skills twice", pills().length, 3);
}

// 3. With overwrite on, existing answers are replaced
{
  const window = loadPage();
  const pronouns = [...window.document.querySelectorAll("label")]
    .find((label) => label.textContent.trim().startsWith("Pronouns")).querySelector("input");
  await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: null, overwrite: true });
  check("overwrite replaces an existing answer", pronouns.value, "she/her");
}

// 4. An empty profile fills nothing
{
  const window = loadPage();
  const result = await window.JobAutofill.fill({ profile: {}, resume: null, overwrite: false });
  check("empty profile fills nothing", result.filled.length, 0);
  check("empty profile adds no entries", window.document.querySelectorAll(".experience-entry").length, 1);
}

// 5. A flat, Greenhouse-style employment section: no wrapper per job, full-date inputs, no "Add" button.
//    Fields outside the section ("Location", "When can you start?") still get the personal answers.
{
  const window = loadPage(`<!doctype html><body><form>
    <h2>Personal</h2>
    <div><label for="loc">Location</label><input id="loc"></div>
    <h2>Employment</h2>
    <div><label for="company-name-0">Company name</label><input id="company-name-0"></div>
    <div><label for="title-0">Title</label><input id="title-0"></div>
    <div><label for="start-0">Start date</label><input id="start-0" placeholder="MM/YYYY"></div>
    <div><label for="end-0">End date</label><input id="end-0" type="month"></div>
    <div><label><input type="checkbox" id="current-0"> Current role</label></div>
    <div><label for="company-name-1">Company name</label><input id="company-name-1"></div>
    <div><label for="title-1">Title</label><input id="title-1"></div>
    <div><label for="start-1">Start date</label><input id="start-1" placeholder="MM/YYYY"></div>
    <div><label for="end-1">End date</label><input id="end-1" type="month"></div>
    <div><label><input type="checkbox" id="current-1"> Current role</label></div>
    <h2>Skills</h2>
    <div><label for="skills">Skills</label><textarea id="skills"></textarea></div>
    <div><label for="skills-why">Which of your skills are most relevant to this role?</label><textarea id="skills-why"></textarea></div>
    <h2>Voluntary questions</h2>
    <div><label for="start">When can you start?</label><input id="start"></div>
  </form></body>`);
  const { document } = window;
  await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: null, overwrite: false });
  const value = (id) => document.getElementById(id).value;
  check("flat: personal location", value("loc"), "Boston, Massachusetts");
  check("flat: job 1 company", value("company-name-0"), "Acme Corp");
  check("flat: job 1 title", value("title-0"), "Data Analyst");
  check("flat: job 1 start (MM/YYYY)", value("start-0"), "03/2021");
  check("flat: job 1 end left empty (current)", value("end-0"), "");
  check("flat: job 1 current", document.getElementById("current-0").checked, true);
  check("flat: job 2 company", value("company-name-1"), "Globex");
  check("flat: job 2 start (MM/YYYY)", value("start-1"), "06/2018");
  check("flat: job 2 end (month input)", value("end-1"), "2021-02");
  check("flat: job 2 not current", document.getElementById("current-1").checked, false);
  check("flat: availability question", value("start"), "2 weeks notice");
  check("flat: skills text box", value("skills"), "Python, SQL, Tableau, Underwater basket weaving");
  check("flat: skills question left for the applicant", value("skills-why"), "");
}

// 6. Dates that also ask for the day get the 1st of the month: separate Month / Day / Year dropdowns,
//    a separate Day text box, and MM/DD/YYYY or DD/MM/YYYY text boxes.
{
  const window = loadPage(`<!doctype html><body><form>
    <h2>Work history</h2>
    <div><label for="t0">Job title</label><input id="t0"></div>
    <fieldset><legend>Start date</legend>
      <select id="s0m" aria-label="Month"><option value="">Month</option><option value="jan">January</option><option value="feb">February</option><option value="mar">March</option><option value="apr">April</option><option value="may">May</option><option value="jun">June</option><option value="jul">July</option><option value="aug">August</option><option value="sep">September</option><option value="oct">October</option><option value="nov">November</option><option value="dec">December</option></select>
      <select id="s0d" aria-label="Day"><option value="">Day</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4</option><option value="5">5</option><option value="6">6</option><option value="7">7</option><option value="8">8</option><option value="9">9</option><option value="10">10</option><option value="11">11</option><option value="12">12</option><option value="13">13</option><option value="14">14</option><option value="15">15</option><option value="16">16</option><option value="17">17</option><option value="18">18</option><option value="19">19</option><option value="20">20</option><option value="21">21</option><option value="22">22</option><option value="23">23</option><option value="24">24</option><option value="25">25</option><option value="26">26</option><option value="27">27</option><option value="28">28</option><option value="29">29</option><option value="30">30</option><option value="31">31</option></select>
      <select id="s0y" aria-label="Year"><option value="">Year</option><option>2025</option><option>2024</option><option>2023</option><option>2022</option><option>2021</option><option>2020</option><option>2019</option><option>2018</option><option>2017</option><option>2016</option><option>2015</option><option>2014</option><option>2013</option><option>2012</option><option>2011</option><option>2010</option></select>
    </fieldset>
    <div><label><input type="checkbox" id="c0"> I currently work here</label></div>
    <div><label for="t1">Job title</label><input id="t1"></div>
    <fieldset><legend>Start date</legend>
      <input id="s1m" placeholder="MM"><input id="s1d" placeholder="DD"><input id="s1y" placeholder="YYYY">
    </fieldset>
    <div><label for="e1">End date</label><input id="e1" placeholder="MM/DD/YYYY"></div>
    <div><label for="t2">Job title</label><input id="t2"></div>
    <div><label for="s2">Start date (DD/MM/YYYY)</label><input id="s2"></div>
    <div><label for="e2">End date</label><input id="e2" type="date"></div>
  </form></body>`);
  await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: null, overwrite: false });
  const value = (id) => window.document.getElementById(id).value;
  check("day: dropdown month", value("s0m"), "mar");
  check("day: dropdown day is the 1st", value("s0d"), "1");
  check("day: dropdown year", value("s0y"), "2021");
  check("day: text month", value("s1m"), "06");
  check("day: text day is the 1st", value("s1d"), "01");
  check("day: text year", value("s1y"), "2018");
  check("day: MM/DD/YYYY", value("e1"), "02/01/2021");
  check("day: DD/MM/YYYY", value("s2"), "01/05/2017");
  check("day: date picker", value("e2"), "2017-08-01");
}

// 7. Gem-style form (jobs.gem.com): labels are plain <span>s, not <label>s, with the input three wrappers down
//    and no name, id, placeholder or aria-label. The hidden resume input sits under a "Resume *" span the same way.
{
  const field = (label, input) => `<div class="flex-30"><span class="bodyImportant-47">${label}</span>
    <div class="textField-77"><div class="inputWrapper-80"><div class="inputElementAndIconWrapper-81">${input}</div></div></div></div>`;
  const upload = (label) => `<div class="flex-30"><span class="bodyImportant-47">${label}</span><div><div>
    <div class="container-105" role="presentation"><input type="file" style="display: none;">
    <div><span>Click to upload or drag and drop here</span></div></div></div></div></div>`;
  const required = (text) => `${text}<span class="requiredAsterisk-76"> *</span>`;
  const window = loadPage(`<!doctype html><body><div class="form-38">
    ${field(required("First name"), '<input type="text" value="">')}
    ${field(required("Last name"), '<input type="text" value="">')}
    ${field(required("Email"), '<input type="text" value="">')}
    ${field(required("LinkedIn URL"), '<input type="text" value="">')}
    ${field(required("Phone number"), '<input type="text" value="">')}
    ${field("Location", '<input type="text" value="">')}
    ${upload(required("Resume"))}
    ${upload("Cover letter")}
  </div></body>`);
  await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: TEST_RESUME, overwrite: false });
  const [first, last, email, linkedin, phone, location] = window.document.querySelectorAll("input[type=text]");
  const [resume, cover] = window.document.querySelectorAll("input[type=file]");
  check("gem: first name", first.value, "Jane");
  check("gem: last name", last.value, "Doe");
  check("gem: email", email.value, "jane@example.com");
  check("gem: LinkedIn", linkedin.value, "https://linkedin.com/in/janedoe");
  check("gem: phone", phone.value, "+1 555 010 0199");
  check("gem: location", location.value, "Boston, Massachusetts");
  check("gem: resume attached", resume.files.length ? resume.files[0].name : "", "jane-doe-resume.pdf");
  check("gem: cover letter upload left empty", cover.files.length, 0);
}

// 8. Workday multi-select list where only the row's checkbox adds a skill, and clicking it again removes it.
//    Each skill must end up added exactly once (a second click would undo it).
{
  // A chosen item in another field, marked up exactly like Workday's (it looks like a search result)
  const window = loadPage(`<!doctype html><body>
    <h2>Education</h2>
    <div data-automation-id="formField-fieldOfStudy"><label>Field of Study</label>
      <ul role="listbox" data-automation-id="selectedItemList"><li role="presentation" data-automation-id="menuItem">
        <div role="option" data-automation-id="selectedItem" aria-label="Python, press delete to clear value.">
          <p data-automation-id="promptOption" data-automation-label="Python">Python</p></div></li></ul></div>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="s">Type to Add Skills</label>
      <ul id="picked"></ul><input id="s" data-automation-id="searchBox"></div>
    <div id="list" role="listbox"></div>
    <script>
      const catalog = ["Python", "SQL"], picked = new Set();
      const render = () => { document.getElementById("picked").innerHTML =
        [...picked].map((n) => '<li data-automation-id="selectedItem">' + n + "</li>").join(""); };
      document.getElementById("s").addEventListener("keydown", (event) => {
        const list = document.getElementById("list");
        if (event.key === "Escape") { list.innerHTML = ""; return; }
        if (event.key !== "Enter") return;
        const q = event.target.value.trim().toLowerCase();
        list.innerHTML = catalog.filter((n) => n.toLowerCase().includes(q)).map((n) =>
          '<div role="option" data-automation-id="menuItem"><input type="checkbox" data-name="' + n + '">' +
          '<div data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</div></div>").join("");
      });
      document.addEventListener("click", (event) => {
        const box = event.target.closest && event.target.closest("#list input[type=checkbox]");
        if (!box) return;
        const name = box.dataset.name;
        picked.has(name) ? picked.delete(name) : picked.add(name);
        render();
      });
    </script></body>`);
  const result = await window.JobAutofill.fill({ profile: TEST_PROFILE, resume: null, overwrite: false });
  const pills = [...window.document.querySelectorAll("#picked li")].map((li) => li.textContent);
  check("checkbox list: each skill added once", pills.join(" | "), "Python | SQL");
  check("checkbox list: reports only skills actually added", result.filled.filter((f) => f === "Skills").length, 2);
}

// 9. Only the exact skill is picked: "React" never becomes "React VR" (listed first here), and a skill with
//    no exact result ("React Router", "Node") is skipped. Results load after a delay and the list stays open
//    after a pick, like Workday. Clicking "Kotlin" adds the wrong skill, which must be removed again.
{
  const window = loadPage(`<!doctype html><body>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="s">Type to Add Skills</label>
      <ul id="picked" data-automation-id="selectedItemList"></ul><input id="s" data-automation-id="searchBox"></div>
    <div id="list" role="listbox"></div>
    <script>
      const catalog = ["React VR", "React( software)", "React Native", "React Router DOM", "Node.js", "Kotlin", "Claude Code Router", "Anthropic Claude Code"];
      const list = document.getElementById("list"), picked = document.getElementById("picked");
      const addPill = (name) => picked.insertAdjacentHTML("beforeend", '<li data-automation-id="selectedItem">' +
        '<p data-automation-id="promptOption" data-automation-label="' + name + '">' + name + "</p>" +
        '<span data-automation-id="DELETE_charm" role="presentation"></span></li>');
      document.getElementById("s").addEventListener("keydown", (event) => {
        if (event.key === "Escape") { list.innerHTML = ""; return; }
        if (event.key !== "Enter") return;
        const q = event.target.value.trim().toLowerCase();
        setTimeout(() => {
          list.innerHTML = catalog.filter((n) => n.toLowerCase().includes(q)).map((n) =>
            '<div role="option" data-automation-id="menuItem"><div data-automation-id="promptOption" data-automation-label="' +
            n + '">' + n + "</div></div>").join("");
        }, 400);
      });
      document.addEventListener("click", (event) => {
        const remove = event.target.closest && event.target.closest("[data-automation-id=DELETE_charm]");
        if (remove) { remove.parentElement.remove(); return; }
        const option = event.target.closest && event.target.closest("#list [data-automation-id=promptOption]");
        if (!option) return;
        const name = option.dataset.automationLabel;
        addPill(name === "Kotlin" ? "Kotlin Coroutines" : name); // the list stays open
      });
    </script></body>`);
  const saved = {};
  window.chrome = { storage: { local: { set: (items) => Object.assign(saved, items) } } };
  const profile = { ...TEST_PROFILE, skills: "React\nReact Router\nNode\nKotlin\nClaude Code" };
  const result = await window.JobAutofill.fill({ profile, resume: null, overwrite: false });
  const missed = (saved.skillsMissed?.items || []).map((m) => `${m.skill}: ${m.suggestions.join(", ")}`);
  check("missed skills saved with the site's suggestions", missed.join(" / "),
    "React Router: React Router DOM / Node: Node.js / Kotlin: Kotlin");
  check("skills report saved", (saved.skillsReport || "").includes('Skill "Kotlin"'), true);
  const pills = [...window.document.querySelectorAll("#picked li")].map((li) => li.textContent);
  check("exact skills: only React added, wrong pick removed", pills.join(" | "), "React( software) | Anthropic Claude Code");
  check("exact skills: reports two skills", result.filled.filter((f) => f === "Skills").length, 2);
}

// 10. Workday redraws its results as the first click starts (e.g. to tick skills already added), so that click
//     lands on a row that's gone. The skill must still get added, by finding the result again.
{
  const window = loadPage(`<!doctype html><body>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="s">Type to Add Skills</label>
      <ul id="picked" data-automation-id="selectedItemList"></ul><input id="s" data-automation-id="searchBox"></div>
    <div id="list" role="listbox"></div>
    <script>
      const catalog = ["Express.js", "eXpressApp Framework", "Node.js"], chosen = new Set();
      const list = document.getElementById("list");
      let query = "", redrawn = false;
      const render = () => {
        list.innerHTML = catalog.filter((n) => n.toLowerCase().includes(query)).map((n) =>
          '<div role="option" data-automation-id="menuItem"><div data-automation-id="promptLeafNode">' +
          '<input type="checkbox"' + (chosen.has(n) ? " checked" : "") + ">" +
          '<div data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</div></div></div>").join("");
      };
      document.getElementById("s").addEventListener("keydown", (event) => {
        if (event.key === "Escape") { list.innerHTML = ""; return; }
        if (event.key !== "Enter") return;
        query = event.target.value.trim().toLowerCase();
        setTimeout(render, 200);
      });
      document.addEventListener("pointerdown", () => { if (!redrawn) { redrawn = true; render(); } });
      document.addEventListener("click", (event) => {
        const leaf = event.target.closest && event.target.closest("#list [data-automation-id=promptLeafNode]");
        if (!leaf || !leaf.isConnected) return;
        const name = leaf.querySelector("[data-automation-label]").dataset.automationLabel;
        if (chosen.has(name)) chosen.delete(name); else chosen.add(name);
        document.getElementById("picked").innerHTML = [...chosen].map((n) =>
          '<li data-automation-id="selectedItem"><p data-automation-label="' + n + '">' + n + "</p></li>").join("");
        render();
      });
    </script></body>`);
  const profile = { ...TEST_PROFILE, skills: "Express.js" };
  await window.JobAutofill.fill({ profile, resume: null, overwrite: false });
  const pills = [...window.document.querySelectorAll("#picked li")].map((li) => li.textContent);
  check("redrawn results: skill still added once", pills.join(" | "), "Express.js");
}

// 11. A list that ignores scripted clicks and only works with the keyboard: arrow keys move the highlight
//     (aria-activedescendant), Enter picks the highlighted skill, or searches when nothing is highlighted.
{
  const window = loadPage(`<!doctype html><body>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="s">Type to Add Skills</label>
      <ul id="picked" data-automation-id="selectedItemList"></ul><input id="s" data-automation-id="searchBox"></div>
    <div id="list" role="listbox"></div>
    <script>
      const catalog = ["Express.js", "eXpressApp Framework", "Node.js", "Vue.js"];
      const input = document.getElementById("s"), list = document.getElementById("list");
      let active = -1;
      input.addEventListener("keydown", (event) => {
        const rows = [...list.querySelectorAll("[role=option]")];
        if (event.key === "Escape") { list.innerHTML = ""; active = -1; input.removeAttribute("aria-activedescendant"); return; }
        if (event.key === "ArrowDown" && rows.length) {
          active = Math.min(active + 1, rows.length - 1);
          input.setAttribute("aria-activedescendant", rows[active].id);
          return;
        }
        if (event.key !== "Enter") return;
        if (active >= 0 && rows[active]) {
          const name = rows[active].querySelector("[data-automation-label]").dataset.automationLabel;
          document.getElementById("picked").insertAdjacentHTML("beforeend",
            '<li data-automation-id="selectedItem"><p data-automation-label="' + name + '">' + name + "</p></li>");
          return;
        }
        const q = input.value.trim().toLowerCase().replace(".js", "");
        setTimeout(() => {
          active = -1;
          list.innerHTML = catalog.filter((n) => n.toLowerCase().includes(q) || n.endsWith(".js")).map((n, i) =>
            '<div role="option" id="row' + i + '" data-automation-id="menuItem"><div data-automation-id="promptOption" data-automation-label="' +
            n + '">' + n + "</div></div>").join("");
        }, 200);
      });
    </script></body>`);
  const profile = { ...TEST_PROFILE, skills: "Node.js\nVue.js" };
  const result = await window.JobAutofill.fill({ profile, resume: null, overwrite: false });
  const pills = [...window.document.querySelectorAll("#picked li")].map((li) => li.textContent);
  check("keyboard-only list: skills added with arrow keys and Enter", pills.join(" | "), "Node.js | Vue.js");
  check("keyboard-only list: reports both skills", result.filled.filter((f) => f === "Skills").length, 2);
}

// 12. Real Workday result rows (markup copied from a Workday application). Workday sets aria-selected="true" on
//     the highlighted top result even when it isn't ticked; the tick is data-automation-checked / the checkbox.
//     "C# (C Sharp)" must match "C Sharp (Programming Language)", not "C (Programming Language)".
{
  const window = loadPage(`<!doctype html><body>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="skills--skills">Type to Add Skills</label>
      <ul role="listbox" data-automation-id="selectedItemList" id="picked"></ul>
      <input id="skills--skills" data-automation-id="searchBox" data-uxi-multiselect-id="ms1" placeholder="Search"></div>
    <div data-associated-widget="ms1" data-automation-id="responsiveMonikerPrompt"><div id="list"></div></div>
    <script>
      const catalog = ["JavaScript", "JavaScript API", "C (Programming Language)", "C Sharp (Programming Language)", "C#.NET"];
      const chosen = new Set(), list = document.getElementById("list"), input = document.getElementById("skills--skills");
      let query = "";
      const words = (text) => text.toLowerCase().replace("#", " sharp").split(/[^a-z]+/).filter(Boolean);
      const row = (name, i) => {
        const ticked = chosen.has(name);
        return '<div id="menuItem-' + i + '" data-automation-id="menuItem" role="option" aria-selected="' + (i === 0) + '"' +
          ' data-automation-selected="false" aria-label="' + name + (ticked ? " checked" : " not checked") + '">' +
          '<div data-automation-id="promptLeafNode" data-automation-checked="' + (ticked ? "Checked" : "Not Checked") + '"' +
          ' data-uxi-multiselectlistitem-isselected="' + ticked + '">' +
          '<div data-automation-id="checkbox" data-automationcheckboxchecked="' + ticked + '"><input type="checkbox" aria-checked="' + ticked + '"' +
          ' data-automation-id="checkboxPanel" tabindex="-1"></div>' +
          '<div data-automation-id="promptOption" data-automation-label="' + name + '">' + name + "</div></div></div>";
      };
      const render = () => {
        const want = words(query);
        list.innerHTML = catalog.filter((n) => words(n).some((w) => want.includes(w))).map(row).join("");
      };
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { list.innerHTML = ""; return; }
        if (event.key === "Enter") { query = input.value; setTimeout(render, 150); }
      });
      document.addEventListener("click", (event) => {
        const option = event.target.closest && event.target.closest("#list [data-automation-id=promptOption]");
        if (!option) return;
        const name = option.dataset.automationLabel;
        if (chosen.has(name)) chosen.delete(name); else chosen.add(name);
        document.getElementById("picked").innerHTML = [...chosen].map((n) =>
          '<li data-automation-id="menuItem"><div role="option" data-automation-id="selectedItem">' +
          '<p data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</p></div></li>").join("");
        render();
      });
    </script></body>`);
  const profile = { ...TEST_PROFILE, skills: "JavaScript\nC# (C Sharp)" };
  const result = await window.JobAutofill.fill({ profile, resume: null, overwrite: false });
  const pills = [...window.document.querySelectorAll("#picked [data-automation-id=selectedItem]")].map((p) => p.textContent);
  check("workday rows: highlighted top result still gets ticked", pills.join(" | "), "JavaScript | C Sharp (Programming Language)");
  check("workday rows: reports both skills", result.filled.filter((f) => f === "Skills").length, 2);
}

// 13. A search box that only searches when Enter's keyCode is 13.
for (const mode of ["keyCode"]) {
  const window = loadPage(`<!doctype html><body>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="skills--skills">Type to Add Skills</label>
      <ul role="listbox" data-automation-id="selectedItemList" id="picked"></ul>
      <input id="skills--skills" data-automation-id="searchBox" data-uxi-multiselect-id="ms1">
      <span data-automation-id="promptSearchButton" data-uxi-multiselect-id="ms1"></span></div>
    <div data-associated-widget="ms1"><div id="list"></div></div>
    <script>
      const mode = "${mode}", catalog = ["Linux", "Ubuntu", "Linux Kernel"];
      const input = document.getElementById("skills--skills"), list = document.getElementById("list");
      const search = () => setTimeout(() => {
        const q = input.value.toLowerCase();
        list.innerHTML = catalog.filter((n) => n.toLowerCase().includes(q)).map((n) =>
          '<div data-automation-id="menuItem" role="option"><div data-automation-id="promptLeafNode">' +
          '<div data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</div></div></div>").join("");
      }, 150);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { list.innerHTML = ""; return; }
        if (mode === "keyCode" && event.keyCode === 13) search();
      });
      document.querySelector("[data-automation-id=promptSearchButton]").addEventListener("click", () => {
        if (mode === "button") search();
      });
      document.addEventListener("click", (event) => {
        const option = event.target.closest && event.target.closest("#list [data-automation-id=promptOption]");
        if (!option) return;
        const n = option.dataset.automationLabel;
        document.getElementById("picked").insertAdjacentHTML("beforeend",
          '<li data-automation-id="menuItem"><div role="option" data-automation-id="selectedItem">' +
          '<p data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</p></div></li>");
      });
    </script></body>`);
  const profile = { ...TEST_PROFILE, skills: "Linux\nUbuntu" };
  await window.JobAutofill.fill({ profile, resume: null, overwrite: false });
  const pills = [...window.document.querySelectorAll("#picked [data-automation-id=selectedItem]")].map((p) => p.textContent);
  check("search needing Enter's keyCode: skills added", pills.join(" | "), "Linux | Ubuntu");
}

// 15. Workday's skills panel as seen on a real application: searches are ignored until the box has been clicked
//     (which shows a "No Items." row, markup copied from Workday) and then closed with Escape. The placeholder
//     isn't a result. Pressing Workday's search button breaks the panel, so it must never be pressed.
{
  const window = loadPage(`<!doctype html><body>
    <h2>Skills</h2>
    <div data-automation-id="formField-skills"><label for="skills--skills">Type to Add Skills</label>
      <ul role="listbox" data-automation-id="selectedItemList" id="picked"></ul>
      <input id="skills--skills" data-automation-id="searchBox" data-uxi-multiselect-id="ms1"></div>
    <div data-associated-widget="ms1"><div id="list"></div></div>
    <script>
      const input = document.getElementById("skills--skills"), list = document.getElementById("list");
      const row = (n, type) => '<div data-automation-id="menuItem" role="option" aria-label="' + n + '"><div data-automation-id="promptLeafNode"' +
        ' data-uxi-multiselectlistitem-type="' + type + '"><div data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</div></div></div>";
      let opened = false, ready = false;
      input.addEventListener("click", () => { opened = true; list.innerHTML = row("No Items.", 2); });
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { if (opened) ready = true; list.innerHTML = ""; return; }
        if (event.key !== "Enter" || !ready) return; // ignored until opened and closed once
        const q = input.value.toLowerCase();
        setTimeout(() => { list.innerHTML = ["JavaScript", "JavaScript API"].filter((n) => n.toLowerCase().includes(q))
          .map((n) => row(n, 0)).join("") || row("No Items.", 2); }, 150);
      });
      document.addEventListener("click", (event) => {
        const option = event.target.closest && event.target.closest("#list [data-automation-id=promptOption]");
        if (!option || option.dataset.automationLabel === "No Items.") return;
        const n = option.dataset.automationLabel;
        document.getElementById("picked").insertAdjacentHTML("beforeend",
          '<li data-automation-id="menuItem"><div role="option" data-automation-id="selectedItem">' +
          '<p data-automation-id="promptOption" data-automation-label="' + n + '">' + n + "</p></div></li>");
      });
    </script></body>`);
  const profile = { ...TEST_PROFILE, skills: "JavaScript\nJavaScript API" };
  await window.JobAutofill.fill({ profile, resume: null, overwrite: false });
  const pills = [...window.document.querySelectorAll("#picked [data-automation-id=selectedItem]")].map((p) => p.textContent);
  check("workday panel opened then closed before searching: skills added", pills.join(" | "), "JavaScript | JavaScript API");
}

console.log(failures ? `${failures} of ${total} checks failed` : `All ${total} checks passed`);
process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
