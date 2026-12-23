// Finds a list of skills in the text of a resume.
// Used by the options page and popup (extension pages only) and by the Node tests.
(function (root) {
  // A line that starts a skills section: "Skills", "Technical Skills", "Skills & Tools:", "Core Competencies"...
  const SKILLS_HEADING = /^(technical\s+|core\s+|key\s+|professional\s+|relevant\s+|computer\s+|software\s+|hard\s+)?(skills?|skill\s*set|competenc(y|ies)|technologies|tech(nical)?\s*stack|tools(\s*(and|&)\s*technologies)?|technical\s*proficienc(y|ies)|areas\s*of\s*expertise|expertise|proficienc(y|ies))(\s*(and|&|\/|,)\s*[a-z]+){0,3}\s*:?/i;

  // A line that starts the next resume section, ending the skills section
  const OTHER_HEADING = /^(work\s+|professional\s+|relevant\s+|research\s+|selected\s+|academic\s+)?(experience|employment(\s*history)?|work\s*history|education|projects?|certifications?|licenses?|awards?|honou?rs|publications|summary|profile|objective|interests|hobbies|activities|volunteer(ing)?|references|leadership|achievements|courses|coursework|affiliations|memberships)\b/i;

  // Phrases that introduce skills in prose lines ("Proficient in Python and SQL")
  const LEAD_IN = /^(highly\s+|very\s+)?(proficient|experienced|skilled|familiar|fluent|expert|knowledge(able)?|strong|excellent|working\s+knowledge|experience|advanced|intermediate|basic)(\s+(in|with|of|at))?\s+/i;

  // Common skills, found anywhere in the resume when it has no skills section (and added after its section otherwise).
  // Kept to names that are unambiguous as words; one-letter languages like "R" or "C" are left out on purpose.
  const KNOWN_SKILLS = [
    "Python", "Java", "JavaScript", "TypeScript", "C++", "C#", "Golang", "Rust", "Ruby", "PHP", "Swift", "Kotlin",
    "Scala", "MATLAB", "SQL", "NoSQL", "PostgreSQL", "MySQL", "SQLite", "MongoDB", "Redis", "Oracle", "Snowflake",
    "BigQuery", "Redshift", "HTML", "CSS", "Sass", "React", "React Native", "Angular", "Vue.js", "Next.js", "Node.js",
    "Express", "Django", "Flask", "FastAPI", "Spring Boot", ".NET", "GraphQL", "REST APIs", "jQuery", "Tailwind CSS",
    "Bootstrap", "AWS", "Azure", "Google Cloud", "GCP", "Docker", "Kubernetes", "Terraform", "Ansible", "Jenkins",
    "CI/CD", "Git", "GitHub", "GitLab", "Linux", "Bash", "PowerShell", "Jira", "Confluence", "Agile", "Scrum",
    "Kanban", "Pandas", "NumPy", "SciPy", "scikit-learn", "TensorFlow", "PyTorch", "Keras", "Spark", "PySpark",
    "Hadoop", "Kafka", "Airflow", "dbt", "Databricks", "ETL", "Machine Learning", "Deep Learning", "NLP",
    "Natural Language Processing", "Computer Vision", "Data Analysis", "Data Visualization", "Data Modeling",
    "Statistics", "A/B Testing", "Tableau", "Power BI", "Looker", "Excel", "VBA", "Google Analytics", "SAS", "SPSS",
    "Stata", "Figma", "Sketch", "Adobe XD", "Photoshop", "Illustrator", "InDesign", "Salesforce", "HubSpot", "SAP",
    "QuickBooks", "Microsoft Office", "PowerPoint", "Project Management", "Product Management", "Unit Testing",
    "Selenium", "Cypress", "Jest", "Webpack", "Unity", "Unreal Engine", "Solidity", "Blockchain", "Cybersecurity",
    "SEO", "Copywriting", "UX Research", "Wireframing", "Prototyping", "Six Sigma", "Lean", "AutoCAD", "SolidWorks",
  ];

  function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // The skills section's lines: the heading line's own text after a colon, then the following lines up to the next section
  function skillsSectionLines(lines) {
    const start = lines.findIndex((line) => {
      const match = SKILLS_HEADING.exec(line);
      if (!match) return false;
      const rest = line.slice(match[0].length).trim();
      // A heading alone on its line, or a heading with a colon followed by skills ("Skills: Python, SQL")
      return !rest || /:\s*$/.test(match[0]);
    });
    if (start < 0) return [];
    const first = lines[start].slice(SKILLS_HEADING.exec(lines[start])[0].length).trim();
    const section = first ? [first] : [];
    for (const line of lines.slice(start + 1, start + 30)) {
      const words = line.split(/\s+/).length;
      if (OTHER_HEADING.test(line) && words <= 4 && !line.includes(",")) break;
      section.push(line);
    }
    return section;
  }

  // "Languages: Python (Pandas, NumPy), SQL; Tableau" -> ["Python", "Pandas", "NumPy", "SQL", "Tableau"]
  function splitSkillLine(line) {
    let text = line.replace(/^[\s•·▪●◦○■□➢►✓*>\-–—]+/, "").trim();
    const label = /^([^:]{1,40}):\s*(.*)$/.exec(text);
    if (label) text = label[2]; // drop category labels like "Programming languages:"
    const items = [];
    for (let item of text.replace(/[()[\]]/g, ",").split(/[,;|•·▪●◦\t]|\s[–—-]\s|\s{3,}/)) {
      item = item.trim().replace(LEAD_IN, "").replace(/^(and|&)\s+/i, "").replace(/[.:]+$/, "").trim();
      items.push(...item.split(/\s+(?:and|&)\s+/i).map((part) => part.trim()));
    }
    return items.filter((item) => item.length >= 1 && item.length <= 40 && item.split(/\s+/).length <= 4 &&
      /[a-z0-9]/i.test(item) && !/^\d+$/.test(item) && !/^(etc|others?|more|various|including)$/i.test(item));
  }

  // Skills in a resume's text, in the order they appear, without duplicates (at most `limit`)
  function extractSkills(text, limit = 40) {
    const lines = String(text || "").split(/\r?\n/).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
    const found = [], seen = new Set();
    const add = (skill) => {
      const key = skill.toLowerCase();
      if (!seen.has(key) && found.length < limit) { seen.add(key); found.push(skill); }
    };
    for (const line of skillsSectionLines(lines)) splitSkillLine(line).forEach(add);

    const flat = lines.join("\n");
    for (const skill of KNOWN_SKILLS) {
      const pattern = new RegExp(`(^|[^\\w+#.])${escapeRegex(skill)}(?![\\w+#]|\\.\\w)`, "i");
      if (pattern.test(flat)) add(skill);
    }
    return found;
  }

  const api = { extractSkills, splitSkillLine };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JobAutofillSkills = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
