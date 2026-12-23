// Run with: node test/matcher.test.js
const assert = require("node:assert/strict");
const {
  matchField, matchAutocomplete, resolveValue, matchExperienceKind, isCurrentJobLabel, datePart, classifySection,
  dateFormatFromHint, formatYearMonth, monthFromText, experiencesOf, splitSkills,
} = require("../profile-fields.js");

// [label text(s) in priority order, expected field key or null]
const labelCases = [
  [["First Name *"], "firstName"],
  [["first_name"], "firstName"],
  [["firstname"], "firstName"],
  [["Legal first name"], "firstName"],
  [["Preferred first name"], "preferredName"],
  [["Last name"], "lastName"],
  [["Name"], "fullName"],
  [["Full legal name"], "fullName"],
  [["Email address"], "email"],
  [["E-mail"], "email"],
  [["Phone number"], "phone"],
  [["Phone country code"], null],
  [["Pronouns"], "pronouns"],
  [["Address line 1"], "address"],
  [["Address line 2"], null],
  [["City"], "city"],
  [["Current location"], "location"],
  [["City, State"], "location"],
  [["State / Province"], "state"],
  [["ZIP code"], "postalCode"],
  [["Country"], "country"],
  [["LinkedIn Profile"], "linkedin"],
  [["urls[LinkedIn]"], "linkedin"],
  [["urls[GitHub]"], "github"],
  [["Website"], "portfolio"],
  [["Portfolio URL"], "portfolio"],
  [["Current company"], "currentCompany"],
  [["Company"], "currentCompany"],
  [["Current job title"], "currentTitle"],
  [["How many years of professional experience do you have?"], "yearsExperience"],
  [["How many years of experience do you have with Python?"], null],
  [["School"], "school"],
  [["Name of university"], "school"],
  [["Degree"], "degree"],
  [["Field of study"], "major"],
  [["Graduation year"], "gradYear"],
  [["Are you legally authorized to work in the United States?"], "workAuthorized"],
  [["Will you now or in the future require sponsorship for employment visa status (e.g., H-1B visa status)?"], "needsSponsorship"],
  [["Desired salary"], "salary"],
  [["When can you start?"], "startDate"],
  [["How did you hear about this job?"], "howHeard"],
  [["Cover letter"], "coverLetter"],
  [["Resume/CV"], "resume"],
  [["Cover letter (upload)"], "coverLetter"],
  [["Skills"], "skills"],
  [["Type to Add Skills"], "skills"],
  [["Technical skills"], "skills"],
  [["Rate your skills"], null],
  // Should not be filled
  [["Why do you want to work at our company?"], null],
  [["What are you most proud of in your career? Please describe a project you led and the impact it had."], null],
  [["input-17"], null],
  // Falls back to later sources when the first one doesn't match
  [["", "q_123", "Email"], "email"],
];

const autocompleteCases = [
  ["given-name", "firstName"],
  ["family-name", "lastName"],
  ["name", "fullName"],
  ["section-apply email", "email"],
  ["tel", "phone"],
  ["address-line1", "address"],
  ["address-level2", "city"],
  ["address-level1", "state"],
  ["postal-code", "postalCode"],
  ["country-name", "country"],
  ["organization", "currentCompany"],
  ["off", null],
];

let failures = 0;
function check(description, actual, expected) {
  try {
    assert.equal(actual, expected);
  } catch {
    failures++;
    console.error(`FAIL ${description}: expected ${expected}, got ${actual}`);
  }
}

for (const [sources, expected] of labelCases) check(`label ${JSON.stringify(sources)}`, matchField(sources), expected);
for (const [value, expected] of autocompleteCases) check(`autocomplete "${value}"`, matchAutocomplete(value), expected);

const profile = { firstName: "Jane", lastName: "Doe", city: "Boston", state: "MA", email: " jane@example.com " };
check("fullName fallback", resolveValue("fullName", profile), "Jane Doe");
check("location fallback", resolveValue("location", profile), "Boston, MA");
check("trims values", resolveValue("email", profile), "jane@example.com");
check("empty value", resolveValue("phone", profile), "");

// Work experience fields: [label texts, expected kind]
const experienceCases = [
  [["Job title"], "title"],
  [["Position title"], "title"],
  [["Company name"], "company"],
  [["Employer"], "company"],
  [["Location"], "location"],
  [["Start date"], "start"],
  [["Month", "From"], "start"],
  [["To"], "end"],
  [["End date"], "end"],
  [["start-date-month-0"], "start"],
  [["workExperience-5--jobTitle"], "title"],
  [["Role description"], "description"],
  [["Describe your responsibilities"], "description"],
  [["Reason for leaving"], null],
];
for (const [sources, expected] of experienceCases) {
  check(`experience ${JSON.stringify(sources)}`, matchExperienceKind(sources), expected);
}
check("current checkbox", isCurrentJobLabel(["I currently work here"]), true);
check("current role checkbox", isCurrentJobLabel(["Current role"]), true);
check("other checkbox", isCurrentJobLabel(["I agree to the terms"]), false);

for (const [sources, expected] of [
  [["Month", "From"], "month"], [["Year"], "year"], [["YYYY"], "year"], [["Start date", "MM/YYYY"], "full"],
  [["start-date-year-0"], "year"], [["Start date"], "full"],
  [["Day", "From"], "day"], [["DD"], "day"], [["dateSectionDay-input"], "day"], [["Start date", "MM/DD/YYYY"], "full"],
]) check(`date part ${JSON.stringify(sources)}`, datePart(sources), expected);

for (const [text, expected] of [
  ["Work Experience", "experience"], ["Work Experience 1", "experience"], ["Employment history", "experience"],
  ["workExperienceSection", "experience"], ["Experience", "experience"], ["Education", "education"],
  ["candidate-experience", null], ["Personal information", null], ["From", null],
]) check(`section "${text}"`, classifySection(text), expected);

check("format default", formatYearMonth("2021-03"), "03/2021");
check("format YYYY-MM", formatYearMonth("2021-03", "YYYY-MM"), "2021-03");
check("format MM/DD/YYYY", formatYearMonth("2021-03", "MM/DD/YYYY"), "03/01/2021");
check("format DD/MM/YYYY", formatYearMonth("2021-03", "DD/MM/YYYY"), "01/03/2021");
check("hint with day", dateFormatFromHint("mm/dd/yyyy"), "MM/DD/YYYY");
check("format bad date", formatYearMonth("March 2021"), "");
check("hint mm/yyyy", dateFormatFromHint("mm/yyyy"), "MM/YYYY");
check("hint in label", dateFormatFromHint("Start date (MM/YY)"), "MM/YY");
check("no hint", dateFormatFromHint("Start date"), null);
for (const [text, expected] of [["March", 3], ["Mar", 3], ["sept", 9], ["03", 3], ["12 - December", 12],
  ["Month", null], ["13", null], ["Select...", null]]) check(`month "${text}"`, monthFromText(text), expected);

const jobs = [{ title: "Intern", company: "Old Co" }, { title: "Analyst", company: "New Co", current: true }];
check("current company falls back to current job", resolveValue("currentCompany", { experiences: jobs }), "New Co");
check("current title falls back to current job", resolveValue("currentTitle", { experiences: jobs }), "Analyst");
check("saved current company wins", resolveValue("currentCompany", { currentCompany: "X", experiences: jobs }), "X");
check("older profiles get one job", experiencesOf({ currentCompany: "Acme", currentTitle: "Analyst" })[0].company, "Acme");
check("no jobs", experiencesOf({}).length, 0);

check("split skills", splitSkills("Python, SQL\n\nsql; Tableau ").join("|"), "Python|SQL|Tableau");
check("skills value", resolveValue("skills", { skills: "Python\nSQL" }), "Python, SQL");

const total = 2 + 4 + 2 + labelCases.length + autocompleteCases.length + 4 + experienceCases.length + 3 + 6 + 9 + 7 + 8 + 5;
console.log(failures ? `${failures} of ${total} checks failed` : `All ${total} checks passed`);
process.exit(failures ? 1 : 0);
