// Run with: node test/skills.test.js
// Reading resume text (.docx, .txt) and finding the skills in it.
const fs = require("node:fs");
const path = require("node:path");
const { extractSkills } = require("../skills.js");
const { readResumeText } = require("../resume-text.js");

let failures = 0, total = 0;
function check(description, actual, expected) {
  total++;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures++;
    console.error(`FAIL ${description}:\n  expected ${JSON.stringify(expected)}\n  got      ${JSON.stringify(actual)}`);
  }
}

const asResume = (name, type, buffer) => ({ name, type, dataUrl: `data:${type};base64,${buffer.toString("base64")}` });

async function main() {
  // A skills section with category labels, brackets and mixed separators; tools mentioned in the
  // experience section (Looker, Airflow) are added after it. "R" alone is kept because it's in the section.
  const docx = asResume("resume.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    fs.readFileSync(path.join(__dirname, "fixtures/resume.docx")));
  const docxText = await readResumeText(docx);
  check("docx text has paragraphs as lines", docxText.split("\n").includes("TECHNICAL SKILLS"), true);
  check("docx skills", extractSkills(docxText),
    ["Python", "Pandas", "NumPy", "SQL", "R", "Tableau", "Power BI", "Excel", "Git", "Airflow", "Looker"]);

  // PDF, read with pdf.js. The extension loads lib/pdf.min.mjs (the browser build); Node needs pdf.js's
  // "legacy" build of the same version, so the extension's file lookup is pointed at that here.
  const { pathToFileURL } = require("node:url");
  globalThis.chrome = { runtime: { getURL: (file) => pathToFileURL(path.join(__dirname, "../node_modules/pdfjs-dist/legacy/build",
    path.basename(file).replace(".min", ""))).href } };
  const pdf = asResume("resume.pdf", "application/pdf", fs.readFileSync(path.join(__dirname, "fixtures/resume.pdf")));
  const pdfText = await readResumeText(pdf);
  check("pdf text has lines", pdfText.split("\n").includes("TECHNICAL SKILLS"), true);
  check("pdf skills", extractSkills(pdfText), ["Python", "Pandas", "SQL", "Tableau", "Excel", "Looker"]);
  delete globalThis.chrome;

  // Inline "Skills:" line, and prose lead-ins
  check("inline skills line", extractSkills("Jane Doe\nSkills: JavaScript, React, Node.js\nProjects\nBuilt a Django app"),
    ["JavaScript", "React", "Node.js", "Django"]);
  check("lead-in phrases", extractSkills("Core Competencies\nProficient in Python and SQL\nFamiliar with Docker\nEducation\nMIT"),
    ["Python", "SQL", "Docker"]);

  // No skills section: only well-known skill names found anywhere
  check("no section", extractSkills("Analyst at Acme. Used Excel, Tableau and some C++ daily. Went to a Java café."),
    ["Java", "C++", "Tableau", "Excel"]);
  check("no false matches", extractSkills("Reactive person, Gitter user, expressive writer"), []);
  check("empty text", extractSkills(""), []);

  // Plain text resumes
  const txt = asResume("resume.txt", "text/plain", Buffer.from("SKILLS\nFigma • Sketch • Prototyping\n\nEXPERIENCE\nDesigner"));
  check("txt skills", extractSkills(await readResumeText(txt)), ["Figma", "Sketch", "Prototyping"]);

  // Old .doc files can't be read, with a message saying what to do
  try {
    await readResumeText(asResume("resume.doc", "application/msword", Buffer.from("x")));
    check(".doc rejected", "no error", "error");
  } catch (err) {
    check(".doc rejected", /\.docx or PDF/.test(err.message), true);
  }

  console.log(failures ? `${failures} of ${total} checks failed` : `All ${total} checks passed`);
  process.exit(failures ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(1); });
