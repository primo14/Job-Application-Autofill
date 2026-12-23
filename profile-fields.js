// Profile fields: what the options page shows, and how each field is recognized on a job application.
// Shared by the options page, the page-filling script and the Node tests.
(function (root) {
  // Order matters: each piece of label text is tested against the fields from top to bottom,
  // so more specific fields must come first (e.g. "preferred first name" before "first name").
  //   patterns     - regexes tested against the normalized label text
  //   exclude      - regexes that rule the field out even if a pattern matches
  //   autocomplete - HTML autocomplete values that identify the field directly
  //   question     - may match long question-style labels (other fields only match short labels)
  //   input        - how the field is edited on the options page
  const FIELD_DEFS = [
    // Personal
    { key: "preferredName", label: "Preferred name", group: "Personal",
      patterns: [/\bpreferred\s*(first\s*)?name\b/, /\bnickname\b/] },
    { key: "firstName", label: "First name", group: "Personal",
      patterns: [/\bfirst\s*name\b/, /\bgiven\s*name\b/, /\bfname\b/, /\bforename\b/],
      autocomplete: ["given-name"] },
    { key: "lastName", label: "Last name", group: "Personal",
      patterns: [/\blast\s*name\b/, /\bsurname\b/, /\bfamily\s*name\b/, /\blname\b/],
      autocomplete: ["family-name"] },
    { key: "fullName", label: "Full name", group: "Personal", hint: "Leave blank to use first + last name",
      patterns: [/\bfull\s*name\b/, /^name$/, /\byour\s*(full\s*)?name\b/, /\blegal\s*name\b/],
      autocomplete: ["name"] },
    { key: "email", label: "Email", group: "Personal", input: "email",
      patterns: [/\be\s*mail\b/],
      autocomplete: ["email"] },
    { key: "phone", label: "Phone", group: "Personal", input: "tel",
      patterns: [/\b(phone|mobile|cell|telephone)\b/],
      exclude: [/country\s*code/, /\bextension\b/, /\btype\b/],
      autocomplete: ["tel", "tel-national"] },
    { key: "pronouns", label: "Pronouns", group: "Personal",
      patterns: [/\bpronouns?\b/] },

    // Address
    { key: "location", label: "Location", group: "Address", hint: "e.g. Boston, MA (leave blank to use city + state)",
      patterns: [/\blocation\b/, /\bcity\s*(,|and|\/)\s*state\b/, /\bwhere\s*are\s*you\s*(located|based)\b/] },
    { key: "address", label: "Street address", group: "Address",
      patterns: [/\baddress\b/],
      exclude: [/\be\s*mail\b/, /\bweb\b/, /\burl\b/, /\bline\s*2\b/, /\bip\b/],
      autocomplete: ["street-address", "address-line1"] },
    { key: "city", label: "City", group: "Address",
      patterns: [/\bcity\b/, /\btown\b/],
      autocomplete: ["address-level2"] },
    { key: "state", label: "State / province", group: "Address", hint: "Full name, e.g. California",
      patterns: [/\bstate\b/, /\bprovince\b/],
      exclude: [/\bunited\s*states\b/],
      autocomplete: ["address-level1"] },
    { key: "postalCode", label: "ZIP / postal code", group: "Address",
      patterns: [/\b(zip|postal)(\s*code)?\b/, /\bpostcode\b/],
      autocomplete: ["postal-code"] },
    { key: "country", label: "Country", group: "Address", hint: "e.g. United States",
      patterns: [/\bcountry\b/],
      exclude: [/\bcode\b/],
      autocomplete: ["country", "country-name"] },

    // Links
    { key: "linkedin", label: "LinkedIn URL", group: "Links", input: "url",
      patterns: [/\blinked\s*in\b/] },
    { key: "github", label: "GitHub URL", group: "Links", input: "url",
      patterns: [/\bgit\s*hub\b/] },
    { key: "portfolio", label: "Portfolio / website", group: "Links", input: "url",
      patterns: [/\bportfolio\b/, /\bweb\s*site\b/, /\bpersonal\s*(site|url|link|page)\b/, /\bblog\b/],
      autocomplete: ["url"] },

    // Experience
    { key: "currentCompany", label: "Current company", group: "Experience", hint: "Leave blank to use your latest job below",
      patterns: [/\b(current|most\s*recent|present)\s*(company|employer)\b/, /^(company|employer)(\s*name)?$/],
      autocomplete: ["organization"] },
    { key: "currentTitle", label: "Current job title", group: "Experience", hint: "Leave blank to use your latest job below",
      patterns: [/\b(current|most\s*recent|present)\s*(job\s*)?(title|role|position)\b/, /^(job\s*)?title$/, /\bjob\s*title\b/],
      autocomplete: ["organization-title"] },
    { key: "yearsExperience", label: "Years of experience", group: "Experience", question: true, hint: "e.g. 5",
      patterns: [/\byears?\s*(of\s*)?(total\s*|relevant\s*|professional\s*|work\s*)?experience\b/, /\bhow\s*many\s*years\b/],
      exclude: [/\bwith\b/] },

    // Education
    { key: "school", label: "School / university", group: "Education",
      patterns: [/\b(school|university|college|institution)\b/] },
    { key: "degree", label: "Degree", group: "Education", hint: "e.g. Bachelor of Science",
      patterns: [/\bdegree\b/] },
    { key: "major", label: "Major / field of study", group: "Education",
      patterns: [/\bmajor\b/, /\bfield\s*of\s*study\b/, /\bdiscipline\b/, /\barea\s*of\s*study\b/] },
    { key: "gradYear", label: "Graduation year", group: "Education", hint: "e.g. 2024",
      patterns: [/\bgraduat(ion|ed|e)\b/] },

    // Skills: a list, filled as "Python, SQL, Tableau" into text boxes, or one by one into Workday's skills picker
    { key: "skills", label: "Skills", group: "Skills", input: "textarea", multiline: true,
      hint: "One per line, or separated by commas",
      patterns: [/\bskills?\b/, /\bskill\s*set\b/, /\bcompetenc(y|ies)\b/, /\btech(nical)?\s*stack\b/],
      exclude: [/\b(how|what|why|which|describe|tell|explain|years?|rate|rating|level)\b/] },

    // Application questions
    { key: "workAuthorized", label: "Authorized to work in the country you're applying in?", group: "Application questions",
      input: "yesno", question: true,
      patterns: [/\bauthori[sz]ed\s*to\s*work\b/, /\bwork\s*authori[sz]ation\b/, /\beligible\s*to\s*work\b/,
                 /\bright\s*to\s*work\b/, /\blegally\s*(able|permitted)\s*to\s*work\b/] },
    { key: "needsSponsorship", label: "Need visa sponsorship now or in the future?", group: "Application questions",
      input: "yesno", question: true,
      patterns: [/\bsponsor(ship)?\b/, /\bvisa\b/] },
    { key: "salary", label: "Desired salary", group: "Application questions", question: true, hint: "e.g. 120000",
      patterns: [/\bsalary\b/, /\bcompensation\b/, /\bdesired\s*pay\b/, /\bpay\s*expectations?\b/] },
    { key: "startDate", label: "Available start date / notice", group: "Application questions", question: true,
      hint: "e.g. 2 weeks notice",
      patterns: [/\bstart\s*date\b/, /\bwhen\s*(can|could|would)\s*you\s*start\b/, /\bavailable\s*to\s*start\b/,
                 /\bnotice\s*period\b/, /\bearliest\s*(start|availability)\b/] },
    { key: "howHeard", label: "How did you hear about us?", group: "Application questions", question: true,
      hint: "e.g. LinkedIn",
      patterns: [/\bhow\s*did\s*you\s*(hear|find|learn)\b/, /\bwhere\s*did\s*you\s*(hear|find)\b/, /\breferral\s*source\b/] },
    { key: "coverLetter", label: "Cover letter", group: "Application questions", question: true, input: "textarea",
      patterns: [/\bcover\s*letter\b/] },

    // File upload only: stored separately on the options page, never typed into text fields
    { key: "resume", label: "Resume", fileOnly: true,
      patterns: [/\bresume\b/, /\bcv\b/, /\bcurriculum\s*vitae\b/],
      exclude: [/\bcover\b/] },
  ];

  // Labels longer than this are treated as questions, which only "question" fields may match
  const LONG_LABEL = 70;

  // "first_name", "firstName" and "First Name *" all become "first name"
  function normalize(text) {
    return String(text || "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_\-.[\]:*()?#"']+/g, " ")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();
  }

  // Returns the key of the first field matching the label texts, tried in priority order, or null
  function matchField(sources) {
    for (const raw of sources) {
      const text = normalize(raw);
      if (!text) continue;
      const isLong = text.length > LONG_LABEL;
      for (const def of FIELD_DEFS) {
        if (isLong && !def.question) continue;
        if (def.exclude && def.exclude.some((re) => re.test(text))) continue;
        if (def.patterns.some((re) => re.test(text))) return def.key;
      }
    }
    return null;
  }

  // Maps an HTML autocomplete value (e.g. "section-x shipping given-name") to a field key, or null
  function matchAutocomplete(value) {
    const tokens = String(value || "").toLowerCase().split(/\s+/);
    for (const def of FIELD_DEFS) {
      if (def.autocomplete && def.autocomplete.some((a) => tokens.includes(a))) return def.key;
    }
    return null;
  }

  // Work experience entries: repeated groups of fields, one group per job
  //   Each experience is { title, company, location, start: "YYYY-MM", end: "YYYY-MM", current: bool, description }
  // Fields in a group are recognized by these rules, top to bottom (description first, since "role description"
  // would otherwise look like a job title).
  const EXPERIENCE_KINDS = [
    { kind: "description", patterns: [/\bdescription\b/, /\bresponsibilit/, /\bduties\b/, /\bsummary\b/,
      /\baccomplishments?\b/, /\bachievements?\b/, /\bdescribe\b/] },
    { kind: "start", patterns: [/\bstart(ed|ing)?\b/, /^from\b/, /\bfrom$/, /\b(date|month|year)\s*from\b/, /\bbegan\b/,
      /\bjoined\b/] },
    { kind: "end", patterns: [/\bend(ed|ing)?\b/, /^to\b/, /\bto$/, /\b(date|month|year)\s*to\b/, /\buntil\b/,
      /\bfinish(ed)?\b/] },
    { kind: "company", patterns: [/\bcompany\b/, /\bemployer\b/, /\borgani[sz]ation\b/, /\bbusiness\s*name\b/] },
    { kind: "title", patterns: [/\btitle\b/, /\bposition\b/, /\brole\b/, /\bjob\b/] },
    { kind: "location", patterns: [/\blocation\b/, /\bcity\b/, /\bwhere\b/] },
  ];
  // Label of an "I currently work here" checkbox
  const CURRENT_JOB = [/\bcurrent(ly)?\b/, /\bpresent\b/, /\bstill\s*(work|employed)\b/, /\bwork\s*here\b/];

  // Headings and container names that mark a section of the form
  const SECTION_PATTERNS = {
    experience: [/\b(work|employment|professional|job|career)\s*(experience|history)\b/, /\bemployment\b/,
      /^(work\s*)?experiences?\b/, /\b(previous|past|prior)\s*(jobs?|positions?|roles?|employers?)\b/,
      /^(position|job|employer)\s*\d+$/],
    education: [/\beducation\b/, /\bacademic\b/, /^(school|university)\s*\d*$/],
  };

  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september",
    "october", "november", "december"];

  // Which part of an experience entry a field is for, from its label texts in priority order, or null
  function matchExperienceKind(sources) {
    for (const raw of sources) {
      const text = normalize(raw);
      if (!text || text.length > LONG_LABEL) continue;
      for (const { kind, patterns } of EXPERIENCE_KINDS) {
        if (patterns.some((re) => re.test(text))) return kind;
      }
    }
    return null;
  }

  function isCurrentJobLabel(sources) {
    return sources.some((raw) => CURRENT_JOB.some((re) => re.test(normalize(raw))));
  }

  // Whether a date field takes only the day, month or year, or the full date
  function datePart(sources) {
    const texts = sources.map(normalize);
    const day = texts.some((t) => /\bday\b/.test(t) || t === "dd");
    const month = texts.some((t) => /\bmonth\b/.test(t) || t === "mm");
    const year = texts.some((t) => /\byear\b/.test(t) || t === "yyyy" || t === "yy");
    if (day + month + year !== 1) return "full";
    return day ? "day" : month ? "month" : "year";
  }

  // "experience" or "education" for a heading or container name, or null
  function classifySection(text) {
    const value = normalize(text);
    if (!value || value.length > 60) return null;
    for (const [section, patterns] of Object.entries(SECTION_PATTERNS)) {
      if (patterns.some((re) => re.test(value))) return section;
    }
    return null;
  }

  // "2021-03" -> { year: "2021", month: 3 }
  function parseYearMonth(value) {
    const match = /^(\d{4})-(\d{1,2})/.exec(String(value || "").trim());
    if (!match || +match[2] < 1 || +match[2] > 12) return null;
    return { year: match[1], month: +match[2] };
  }

  // A date format like "MM/YYYY" found in a placeholder or label, or null
  function dateFormatFromHint(text) {
    const match = /\b(MM|DD|YYYY|YY)([/.\- ])(MM|DD|YYYY|YY)(?:\2(MM|DD|YYYY|YY))?\b/.exec(String(text || "").toUpperCase());
    return match && match[0].includes("MM") && match[0].includes("YY") ? match[0] : null;
  }

  // Formats "2021-03" with a pattern such as "MM/YYYY" (the day is always the 1st)
  function formatYearMonth(value, pattern = "MM/YYYY") {
    const date = parseYearMonth(value);
    if (!date) return "";
    const mm = String(date.month).padStart(2, "0");
    return pattern.replace(/YYYY|YY|MM|DD/g, (t) => (t === "YYYY" ? date.year : t === "YY" ? date.year.slice(2) : t === "MM" ? mm : "01"));
  }

  // Month number (1-12) named by option text like "March", "Mar", "03" or "3 - March", or null
  function monthFromText(text) {
    const value = normalize(text);
    const number = /^(\d{1,2})\b/.exec(value);
    if (number) return +number[1] >= 1 && +number[1] <= 12 ? +number[1] : null;
    const word = (/^[a-z]+/.exec(value) || [""])[0];
    const index = word.length >= 3 ? MONTHS.findIndex((m) => m.startsWith(word)) : -1;
    return index >= 0 ? index + 1 : null;
  }

  // The job to use for "current company" / "current title" when those are left blank
  function mostRecentJob(profile) {
    const jobs = Array.isArray(profile.experiences) ? profile.experiences : [];
    return jobs.find((job) => job.current) || jobs[0] || null;
  }

  // "Python, SQL\nTableau" -> ["Python", "SQL", "Tableau"]
  function splitSkills(text) {
    const seen = new Set();
    return String(text || "").split(/[\n,;]+/).map((s) => s.trim()).filter((s) => {
      const key = s.toLowerCase();
      if (!s || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  // The value to fill for a field, including fallbacks built from other fields
  function resolveValue(key, profile) {
    const value = (profile[key] || "").trim();
    if (value && key !== "skills") return value;
    if (key === "fullName") return [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim();
    if (key === "location") return [profile.city, profile.state].filter(Boolean).join(", ").trim();
    if (key === "skills") return splitSkills(value).join(", ");
    if (key === "currentCompany" || key === "currentTitle") {
      const job = mostRecentJob(profile);
      return job ? String(job[key === "currentCompany" ? "company" : "title"] || "").trim() : "";
    }
    return "";
  }

  // The saved experiences, or one built from current company / title for profiles saved before experiences existed
  function experiencesOf(profile) {
    if (Array.isArray(profile.experiences) && profile.experiences.length) return profile.experiences;
    const company = (profile.currentCompany || "").trim(), title = (profile.currentTitle || "").trim();
    return company || title ? [{ company, title }] : [];
  }

  const api = {
    FIELD_DEFS, normalize, matchField, matchAutocomplete, resolveValue,
    matchExperienceKind, isCurrentJobLabel, datePart, classifySection, parseYearMonth, dateFormatFromHint,
    formatYearMonth, monthFromText, experiencesOf, splitSkills,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JobAutofillFields = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
