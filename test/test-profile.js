// Test profile and resume used by both fill-test.html (browser) and fill.test.js (Node)
(function (root) {
  const TEST_PROFILE = {
    firstName: "Jane", lastName: "Doe", preferredName: "", email: "jane@example.com",
    phone: "+1 555 010 0199", pronouns: "she/her", location: "", address: "12 Main St",
    city: "Boston", state: "Massachusetts", postalCode: "02110", country: "United States",
    linkedin: "https://linkedin.com/in/janedoe", github: "https://github.com/janedoe",
    portfolio: "https://janedoe.dev", currentCompany: "Acme Corp", currentTitle: "Data Analyst",
    yearsExperience: "5", school: "Boston University", degree: "Bachelor of Science", major: "Economics",
    gradYear: "2020", workAuthorized: "Yes", needsSponsorship: "No", salary: "95000",
    startDate: "2 weeks notice", howHeard: "LinkedIn", coverLetter: "Dear hiring team, I am excited to apply.",
    skills: "Python\nSQL, Tableau\nUnderwater basket weaving",
    experiences: [
      { title: "Data Analyst", company: "Acme Corp", location: "Boston, MA", start: "2021-03", end: "", current: true,
        description: "Built reporting dashboards." },
      { title: "Junior Analyst", company: "Globex", location: "New York, NY", start: "2018-06", end: "2021-02",
        current: false, description: "Cleaned and modeled sales data." },
      { title: "Analytics Intern", company: "Initech", location: "Remote", start: "2017-05", end: "2017-08",
        current: false, description: "" },
    ],
  };
  const TEST_RESUME = {
    name: "jane-doe-resume.pdf", type: "application/pdf", size: 8,
    dataUrl: "data:application/pdf;base64,JVBERi0xLjQ=", // "%PDF-1.4"
  };

  const api = { TEST_PROFILE, TEST_RESUME };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof globalThis !== "undefined" ? globalThis : this);
