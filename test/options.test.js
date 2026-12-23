// Runs the profile page (options.html) in a simulated browser with fake extension storage, and checks the
// "Not found on <site>" panel: suggestions add the site's wording to the skills box, "Remove" drops a skill.
// Run with: npm test   (or: node test/options.test.js)
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
let failures = 0, total = 0;
function check(name, actual, expected) {
  total++;
  if (actual !== expected) {
    failures++;
    console.log(`FAIL ${name}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

async function main() {
  const stored = {
    profile: { firstName: "Jane", skills: "HTML/CSS\nPython\nVercel" },
    skillsMissed: {
      url: "https://example.wd1.myworkdayjobs.com/apply", site: "example.wd1.myworkdayjobs.com", at: Date.now(),
      items: [
        { skill: "HTML/CSS", suggestions: ["CSS HTML", "Cascading Style Sheets (CSS)"] },
        { skill: "Vercel", suggestions: [] },
      ],
    },
  };
  // The page's own <script> tags are replaced by the scripts below, run after the fake chrome API exists
  const html = read("options.html").replace(/<script[^>]*><\/script>/g, "");
  const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true });
  const { window } = dom;
  window.chrome = {
    runtime: { getURL: (p) => p },
    storage: { local: {
      get: async (keys) => Object.fromEntries([].concat(keys).filter((k) => k in stored).map((k) => [k, stored[k]])),
      set: async (items) => Object.assign(stored, items),
      remove: async (key) => { delete stored[key]; },
    } },
  };
  for (const file of ["profile-fields.js", "skills.js", "resume-text.js", "options.js"]) window.eval(read(file));
  await new Promise((resolve) => setTimeout(resolve, 50));

  const doc = window.document;
  const panel = doc.querySelector(".missed-skills");
  const box = doc.querySelector("[name=skills]");
  check("panel shown", panel && !panel.hidden, true);
  check("panel names the site", panel.querySelector("h3").textContent.startsWith("Not found on example.wd1.myworkdayjobs.com"), true);
  const chips = [...panel.querySelectorAll("button.chip")];
  check("one button per suggestion", chips.map((c) => c.textContent).join(" | "), "+ CSS HTML | + Cascading Style Sheets (CSS)");
  check("skill with no suggestions says so", panel.textContent.includes("The site listed nothing similar."), true);

  chips[0].click();
  check("suggestion added to the skills box", box.value, "HTML/CSS\nPython\nVercel\nCSS HTML");
  check("added suggestion marked done", chips[0].textContent + " " + chips[0].disabled, "✓ CSS HTML true");
  check("not saved until Save", stored.profile.skills, "HTML/CSS\nPython\nVercel");

  const removeVercel = [...panel.querySelectorAll("button.link")].find((b) => b.textContent === 'Remove "Vercel"');
  removeVercel.click();
  check("original skill removed", box.value, "HTML/CSS\nPython\nCSS HTML");

  doc.getElementById("profile-form").dispatchEvent(new window.Event("submit", { cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 20));
  check("saved after Save", stored.profile.skills, "HTML/CSS\nPython\nCSS HTML");

  [...panel.querySelectorAll("button.link")].find((b) => b.textContent === "Clear this list").click();
  await new Promise((resolve) => setTimeout(resolve, 20));
  check("list cleared", "skillsMissed" in stored || !panel.hidden, false);

  console.log(failures ? `${failures} of ${total} checks failed` : `All ${total} checks passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
