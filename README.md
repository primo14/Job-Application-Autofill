# Job App Autofill

A Chrome extension (Manifest V3) that saves your details once and fills them into job application forms.

## Features

- **Profile page** for your name, contact details, address, links, experience, education, common application questions (work authorization, sponsorship, salary, start date, how you heard about the job) and a cover letter.
- **Work experience, one job at a time:** add each job (title, company, location, start and end dates, "I currently work here", description) on the profile page. On forms that ask for each job separately, like Workday or Greenhouse, job 1 goes into the first entry, job 2 into the second, and so on. If the form has fewer entries than you have jobs, the extension clicks its "Add another" button. Dates are filled as month and year dropdowns, separate inputs, `MM/YYYY` text (or whatever format the placeholder shows) or date pickers.
- **Skills from your resume:** the profile page reads your saved resume and lists the skills it finds (from its Skills / Technical Skills section, plus well-known tools mentioned anywhere). Edit the list, then it's filled as "Python, SQL, Tableau" into skills text boxes, or one skill at a time into Workday's "Type to Add Skills" picker, which searches for each skill and picks the result with the same name. A bracketed extra or a company name in front still counts ("React (Software)" for React, "Anthropic Claude Code" for Claude Code); a different skill that starts the same way ("React VR") doesn't.
- **Skills a site doesn't list** are skipped and shown in the popup with what the site offered instead. On the profile page, under Skills, click one of the site's names to add that wording to your skills (then Save), so it's found next time. **Copy skills report** in the popup copies a line per skill describing what happened, for troubleshooting.
- **Job tracker:** with the [Job App Tracker](../Job-App-Tracker-Automation) connected, **Track this job** adds the page you're on to your Notion tracker, and filling a form can add it automatically as "In progress". See the tracker's README to connect it.
- **One-click fill** from the toolbar popup. Every filled field is outlined so you can review it before submitting.
- **Resume upload:** a saved resume is attached to resume/CV file inputs.
- **Works with many form styles:** `<label for>`, wrapping labels, `aria-label`, placeholders, `name`/`id` attributes, `autocomplete` attributes and Lever/Workday-style separate label elements. It also handles dropdowns and Yes/No radio questions, and sets values in a way that React-based forms recognize.
- **Safe by default:** fields that already have an answer are left alone unless you tick "Overwrite". Free-text questions like "Why do you want to work here?" are never filled.

## Privacy

- Your profile and resume are stored only in `chrome.storage.local` on your computer. The extension makes no network requests.
- The only other program it talks to is the Job App Tracker on your computer, if you connect it. It sends that program the address and text of the page when you track a job.
- It has no access to websites in the background. It uses the `activeTab` permission, so it can only read or change the page you're on, and only when you click **Fill this page**.

## Reading PDF resumes

Word (.docx), .txt and .rtf resumes are read with the browser's built-in tools. PDFs need pdf.js, Mozilla's PDF reader, copied into a `lib/` folder once:

```bash
npm install --save-dev pdfjs-dist@4.10.38
mkdir -p lib
cp node_modules/pdfjs-dist/build/pdf.min.mjs node_modules/pdfjs-dist/build/pdf.worker.min.mjs lib/
```

Without it, everything else still works, and the profile page says that PDFs can't be read yet. Old .doc files can't be read; save them as .docx or PDF.

## Install (developer mode)

1. Open `chrome://extensions` (this also works in Edge and Brave).
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select this `job-app-autofill` folder.
4. Pin the extension, click its icon, and choose **Edit my profile** to add your details.

## Use

1. Open a job application page.
2. Click the extension icon, then **Fill this page**.
3. Review every outlined field, and answer anything left empty, before submitting.

## Project structure

| File | Purpose |
|---|---|
| `manifest.json` | Extension configuration and permissions |
| `profile-fields.js` | The profile fields and the rules for recognizing each one on a page (shared by every part) |
| `skills.js` | Finds skills in a resume's text |
| `resume-text.js` | Reads the text of the saved resume (.pdf, .docx, .txt, .rtf) |
| `lib/` | pdf.js, for reading PDF resumes (see above) |
| `background.js` | Passes jobs to the Job App Tracker (native messaging), so tracking finishes even if the popup closes |
| `fill.js` | Finds and fills form fields on the page; injected only when you click Fill |
| `popup.html` / `popup.js` | Toolbar popup with the Fill button |
| `options.html` / `options.js` | Profile page |
| `styles.css` | Styles for the popup and profile page |
| `icons/` | Extension icons; `make_icons.py` redraws them (needs Pillow) |
| `test/` | Automated tests, a sample application form and a browser test page |

To recognize a new kind of field, add or edit an entry in `FIELD_DEFS` in `profile-fields.js`. Work experience fields are recognized by `EXPERIENCE_KINDS`, and only inside a section whose heading or container name matches `SECTION_PATTERNS` (for example "Work Experience" or "Employment"). Entries are checked from top to bottom, so put more specific fields first. Add a matching case to `test/matcher.test.js`.

## Tests

```bash
npm install   # once, installs jsdom for the page test
npm test      # field-matching rules, resume skills + filling the sample form
```

To try the fill script in a real browser, serve the folder and open the test page:

```bash
python3 -m http.server 8000
# then open http://localhost:8000/test/fill-test.html
```

You can also open `http://localhost:8000/test/sample-form.html` with the extension installed and click **Fill this page**.

## Known limitations

- Application forms inside an iframe from another site (e.g. some embedded Greenhouse boards) may not be reachable with `activeTab` alone. If so, open the form's own page (the iframe's URL) and fill it there.
- Forms built inside shadow DOM, and custom dropdowns that aren't real `<select>` elements (e.g. some Workday fields), aren't filled yet.
- Some sites reject files attached by script. If the resume doesn't attach, upload it manually.
- Matching is based on label wording, so unusual labels may be missed. Always review the form before submitting.
