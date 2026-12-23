// Fills the form fields on the current page from the saved profile.
// Injected on demand by the popup (after profile-fields.js), so it only runs when the user clicks "Fill".
(function (root) {
  if (root.JobAutofill) return; // already injected into this page

  const {
    FIELD_DEFS, matchField, matchAutocomplete, normalize, resolveValue, matchExperienceKind, isCurrentJobLabel,
    datePart, classifySection, parseYearMonth, dateFormatFromHint, formatYearMonth, monthFromText, experiencesOf,
    splitSkills,
  } = root.JobAutofillFields;
  const DEFS = Object.fromEntries(FIELD_DEFS.map((def) => [def.key, def]));
  const TEXT_TYPES = new Set(["", "text", "email", "tel", "url", "number"]);
  const LABEL_LIKE = "label, legend, [class*='label' i], [class*='question' i], [data-automation-id*='label' i]";
  const HIGHLIGHT = "2px solid #6366f1";

  // Text of an element, without the text of any form controls inside it (e.g. a label wrapping a select)
  function textOf(node) {
    const clone = node.cloneNode(true);
    clone.querySelectorAll("input, select, textarea, option, script, style").forEach((n) => n.remove());
    return clone.textContent.replace(/\s+/g, " ").trim();
  }

  function isVisible(el) {
    return el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  }

  function isFormField(node) {
    return node.matches && node.matches("input:not([type=hidden]), select, textarea");
  }

  // The last piece of visible text before the field inside `ancestor`, for forms whose labels are plain
  // <span>s or <div>s with no label-like class (e.g. Gem: <span>First name *</span> above wrapped inputs).
  // Ignored if another form field sits between the text and this field, or if it's too short or long to be a label.
  function precedingText(ancestor, el, fields) {
    const walker = document.createTreeWalker(ancestor, NodeFilter.SHOW_TEXT);
    let last = null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!(node.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) break; // past the field
      const parent = node.parentElement;
      if (!parent || parent.closest("script, style, option, select, textarea, button")) continue;
      if (/[a-z]{2,}/i.test(node.textContent)) last = node;
    }
    if (!last) return "";
    const between = fields.some((f) => f !== el && (last.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      (f.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    const text = between ? "" : textOf(last.parentElement);
    return text.length <= 150 ? text : "";
  }

  // Nearest label-like text before the field in the surrounding markup, for forms that don't use <label for>.
  // A candidate is rejected if another form field sits between it, since it then belongs to that field.
  // With no label-like element at a level, plain text just before the field is used instead.
  function contextText(el, maxLevels = 4) {
    let ancestor = el.parentElement;
    for (let level = 0; ancestor && level < maxLevels; level++, ancestor = ancestor.parentElement) {
      const fields = [...ancestor.querySelectorAll("input:not([type=hidden]), select, textarea")];
      const candidates = [...ancestor.querySelectorAll(LABEL_LIKE)].filter((node) => {
        if (node.contains(el)) return false;
        if (!(node.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        if (node.tagName === "LABEL" && node.control) return false; // a field's own label is read via el.labels
        return !fields.some((f) => f !== el && !node.contains(f) &&
          (node.compareDocumentPosition(f) & Node.DOCUMENT_POSITION_FOLLOWING) &&
          (f.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      const text = candidates.length ? textOf(candidates[candidates.length - 1]) : precedingText(ancestor, el, fields);
      if (text) return text;
    }
    return "";
  }

  // Everything that describes a field, most reliable first
  function labelSources(el) {
    const sources = [];
    if (el.labels) for (const label of el.labels) sources.push(textOf(label));
    sources.push(el.getAttribute("aria-label"));
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      sources.push(labelledBy.split(/\s+/).map((id) => document.getElementById(id)).filter(Boolean).map(textOf).join(" "));
    }
    sources.push(el.getAttribute("placeholder"), el.name, el.id, contextText(el));
    return sources.filter(Boolean);
  }

  function identify(el) {
    return matchAutocomplete(el.getAttribute("autocomplete")) || matchField(labelSources(el));
  }

  // Sets a value so that frameworks like React notice the change
  function setValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    for (const type of ["input", "change", "blur"]) el.dispatchEvent(new Event(type, { bubbles: true }));
  }

  // Best matching option for a value: exact match first, then starts with, then contains
  function pickOption(select, value, isYesNo) {
    const want = normalize(value);
    const startsWithWant = new RegExp("^" + want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b");
    let best = null, bestScore = 0;
    for (const option of select.options) {
      if (option.disabled || option.value === "") continue;
      const text = normalize(option.textContent), val = normalize(option.value);
      let score = 0;
      if (text === want || val === want) score = 3;
      else if (startsWithWant.test(text)) score = 2;              // "Yes, I am authorized" for "Yes"
      else if (!isYesNo && want.length > 2 && text.includes(want)) score = 1;
      if (score > bestScore) { best = option; bestScore = score; }
    }
    return best;
  }

  function highlight(el) {
    el.style.outline = HIGHLIGHT;
    el.style.outlineOffset = "1px";
  }

  // Radio buttons: only Yes/No questions, answered by clicking the matching option
  function fillRadioGroup(radio, profile, overwrite) {
    const group = radio.name
      ? [...document.querySelectorAll(`input[type=radio][name="${CSS.escape(radio.name)}"]`)]
      : [radio];
    if (!overwrite && group.some((r) => r.checked)) return null;

    const legend = radio.closest("fieldset")?.querySelector("legend");
    const radioGroup = radio.closest("[role=radiogroup]");
    const key = matchField([
      legend && textOf(legend),
      radioGroup && radioGroup.getAttribute("aria-label"),
      contextText(radio, 6),
      radio.name,
    ].filter(Boolean));
    if (!key || DEFS[key].input !== "yesno") return null;

    const value = resolveValue(key, profile);
    if (!value) return null;
    const startsWithWant = new RegExp("^" + normalize(value) + "\\b");
    const choice = group.find((r) => {
      const optionText = r.labels && r.labels.length ? textOf(r.labels[0]) : r.value;
      return startsWithWant.test(normalize(optionText)) || normalize(r.value) === normalize(value);
    });
    if (!choice) return null;
    if (!choice.checked) choice.click();
    highlight(choice.closest("label") || choice);
    return key;
  }

  // File inputs: only the resume, rebuilt from the saved copy
  function fillFile(input, resume) {
    if (!resume || identify(input) !== "resume") return null;
    if (input.files && input.files.length) return null;
    const bytes = Uint8Array.from(atob(resume.dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], resume.name, { type: resume.type }));
    input.files = transfer.files;
    for (const type of ["input", "change"]) input.dispatchEvent(new Event(type, { bubbles: true }));
    highlight(input.parentElement || input);
    return "resume";
  }

  // ---- Skills pickers (Workday and other search-and-pick fields) ----

  const OPTION_SELECTOR = "[role=option], [data-automation-id=promptOption], [data-automation-id=promptLeafNode], " +
    "[data-automation-id=menuItem]";
  const PILL_SELECTOR = "[data-automation-id*=selectedItem i]";

  // Search results on the page. Workday marks already-chosen items ("pills") the same way as results
  // (role=option, promptOption), so anything inside a chosen-items list is left out.
  // Workday's own markers for chosen skills, matched exactly so a results list is never mistaken for them
  const CHOSEN_SELECTOR = "[data-automation-id=selectedItem], [data-automation-id=selectedItemList]";

  // Rows that only say there's nothing to show, e.g. Workday's "No Items." (it shows one when the panel has
  // just opened, before a search has run)
  const PLACEHOLDER = /^(no (items|results|matches|options)( found)?|nothing found|loading)\b/i;

  function searchResults() {
    return [...document.querySelectorAll(OPTION_SELECTOR)]
      .filter((o) => !o.closest(CHOSEN_SELECTOR) && isVisible(o) && !PLACEHOLDER.test(textOf(o)));
  }

  // For the report when a search shows no results: what's on the page instead
  // A short summary on every skill with no results, plus the results list's HTML when `full`
  function noResultsDiagnosis(input, full) {
    const all = [...document.querySelectorAll(OPTION_SELECTOR)];
    const chosen = all.filter((o) => o.closest(CHOSEN_SELECTOR)).length;
    const hidden = all.filter((o) => !o.closest(CHOSEN_SELECTOR) && !isVisible(o)).length;
    const id = input.getAttribute("data-uxi-multiselect-id");
    const popup = (id && document.querySelector(`[data-associated-widget="${CSS.escape(id)}"]`)) ||
      document.querySelector("[data-automation-id=activeListContainer], [role=listbox]:not([data-automation-id=selectedItemList])");
    const focused = document.activeElement === input ? "focused" : `focus on ${document.activeElement?.tagName.toLowerCase()}`;
    let text = `${all.length} result-like elements (${chosen} chosen skills, ${hidden} hidden); ` +
      `search box "${input.value}", ${input.isConnected ? "" : "REMOVED from page, "}${focused}; results list ` +
      (popup ? `found (mode "${popup.getAttribute("data-automation-mode") || "?"}", ${isVisible(popup) ? "visible" : "not visible"}, ` +
        `${popup.querySelectorAll(OPTION_SELECTOR).length} options)` : "not found");
    if (full) {
      const html = popup ? popup.outerHTML : document.body.outerHTML;
      text += "; HTML: " + (html.length > 4000 ? html.slice(0, 4000) + "…" : html);
    }
    return text;
  }
  const MAX_PICKED_SKILLS = 30;

  // A search box where you type a skill and pick it from a list, rather than a plain text box
  function isPicker(input) {
    return input.getAttribute("data-automation-id") === "searchBox" || input.getAttribute("role") === "combobox" ||
      ["list", "both"].includes(input.getAttribute("aria-autocomplete")) ||
      !!input.closest("[data-uxi-widget-type=multiselect], [data-automation-id*=multiselect i]");
  }

  // The name shown for a result or a picked skill; Workday puts the clean name in data-automation-label
  function itemName(el) {
    const labelled = el.matches("[data-automation-label]") ? el : el.querySelector("[data-automation-label]");
    return labelled ? labelled.getAttribute("data-automation-label") : textOf(el);
  }

  // Company names Workday and others put in front of a product ("Anthropic Claude Code", "Microsoft Excel")
  const VENDORS = /^(anthropic|microsoft|ms|google|amazon|aws|adobe|apache|oracle|ibm|salesforce|atlassian|autodesk|sap|meta|facebook|openai|apple|github|jetbrains|hashicorp|cisco|intuit|tableau|sas) (?=\S)/;

  // A name without what may differ between sites: a trailing qualifier in brackets ("Python (Programming
  // Language)") and a company name in front ("Anthropic Claude Code"). Never strips a name down to nothing.
  // Like normalize, but keeps what tells languages apart: "C#" is "c sharp", "C++" is "c plus plus", not "c"
  function skillText(text) {
    return normalize(String(text).replace(/#/g, " sharp ").replace(/\+/g, " plus "));
  }

  function bareSkill(text) {
    const name = skillText(String(text).replace(/\s*\([^)]*\)\s*$/, ""));
    return name.replace(VENDORS, "") || name;
  }

  // How well a listed name matches the skill: 2 = the same name, 1 = the same apart from brackets or the
  // company name, 0 = a different skill ("React VR" and "React Native" are not "React")
  function skillMatch(name, skill) {
    if (skillText(name) === skillText(skill)) return 2;
    return bareSkill(name) === bareSkill(skill) ? 1 : 0;
  }

  const sameSkill = (name, skill) => skillMatch(name, skill) > 0;

  function fieldOf(input) {
    return input.closest("[data-automation-id^=formField], [role=group], fieldset") ||
      input.parentElement?.parentElement?.parentElement || input.parentElement;
  }

  // Skills already picked in this field (shown as removable "pills")
  function pickedSkills(input) {
    const field = fieldOf(input);
    return field ? [...field.querySelectorAll(`${PILL_SELECTOR}, [role=listitem]`)] : [];
  }

  // All picked-skill pills on the page; Workday may show them outside the field's own container
  function allPills(input) {
    const field = fieldOf(input);
    return new Set([...document.querySelectorAll(PILL_SELECTOR), ...(field ? field.querySelectorAll("[role=listitem]") : [])]);
  }

  // Types into a field the way a person would, without leaving it (leaving would close the results list)
  function typeInto(input, text) {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // keyCode/which are set on each event as well as `key`, for sites that check the old codes (some browsers
  // leave them 0 on scripted events). keypress only happens for keys that type something, like Enter.
  function pressKey(input, key) {
    const keyCode = { Enter: 13, Escape: 27, ArrowDown: 40 }[key];
    for (const type of ["keydown", "keypress", "keyup"]) {
      if (type === "keypress" && key !== "Enter") continue;
      const event = new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true, composed: true });
      for (const prop of ["keyCode", "which"]) Object.defineProperty(event, prop, { get: () => keyCode });
      if (type === "keypress") Object.defineProperty(event, "charCode", { get: () => keyCode });
      input.dispatchEvent(event);
    }
  }


  // The full sequence a real click produces, aimed at the element's middle (some sites check where you clicked)
  // No scrolling first: Workday reuses list rows as the list scrolls, so a row can change to another skill.
  function clickLikeAPerson(el) {
    const rect = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, composed: true, view: window, button: 0,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    const Pointer = typeof PointerEvent === "function" ? PointerEvent : MouseEvent;
    const pointer = { ...at, pointerId: 1, pointerType: "mouse", isPrimary: true };
    el.dispatchEvent(new Pointer("pointerover", pointer));
    el.dispatchEvent(new MouseEvent("mouseover", at));
    el.dispatchEvent(new Pointer("pointerdown", { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...at, buttons: 1 }));
    el.dispatchEvent(new Pointer("pointerup", pointer));
    el.dispatchEvent(new MouseEvent("mouseup", at));
    el.dispatchEvent(new MouseEvent("click", at));
  }

  // The search result that is exactly the skill, or null (never a different skill that starts the same way).
  // Results are often nested (a row containing the name); the innermost element is returned, because a
  // scripted click only reaches the clicked element and the ones around it, and Workday acts on the inner one.
  function matchingOption(skill, results) {
    // An exact name wins over one that only matches without brackets or company name
    const match = results.find((o) => skillMatch(itemName(o), skill) === 2) ||
      results.find((o) => skillMatch(itemName(o), skill) === 1);
    if (!match) return null;
    const name = itemName(match);
    const inner = [...match.querySelectorAll(OPTION_SELECTOR)].filter((o) => isVisible(o) && itemName(o) === name);
    return inner.length ? inner[inner.length - 1] : match;
  }

  const resultNames = () => searchResults().map(itemName).join("|");

  // Rows of the open results list, including "No Items." (a sign the site answered the search)
  const listRows = () => [...document.querySelectorAll(OPTION_SELECTOR)]
    .filter((o) => !o.closest(CHOSEN_SELECTOR) && isVisible(o));
  const showsPlaceholder = () => listRows().some((o) => PLACEHOLDER.test(textOf(o)));

  // Waits for the search results to finish loading: they must differ from what was showing before the search
  // (or enough time must pass) and stop changing. With no results, waits longer in case they're slow.
  // Workday's search can take several seconds, so an empty list is only accepted after 6 seconds, unless the
  // site has answered with "No Items." (then 1.5 seconds is enough).
  async function settledResults(before) {
    const start = Date.now();
    let last = null, stableSince = start;
    while (Date.now() - start < 8000) {
      await delay(100);
      const names = resultNames();
      if (names !== last) { last = names; stableSince = Date.now(); continue; }
      const stableFor = Date.now() - stableSince, elapsed = Date.now() - start;
      if (names === before && elapsed < 2000) continue;
      if (names ? stableFor >= 300 : elapsed >= (showsPlaceholder() ? 1500 : 6000)) break;
    }
    return searchResults();
  }

  // Places to click for a result, most likely first: the name itself, its checkbox (multi-select lists), then the row
  function clickTargets(option) {
    const row = option.closest("[role=option], [data-automation-id=menuItem]") || option;
    const checkbox = row.querySelector("input[type=checkbox], [role=checkbox]");
    const leaf = option.closest("[data-automation-id=promptLeafNode]");
    return [...new Set([option, checkbox, leaf, row].filter(Boolean))];
  }

  // Whether a result is ticked. Not aria-selected: Workday sets that on the highlighted result, ticked or not.
  function isSelected(option) {
    const row = option.closest("[role=option], [data-automation-id=menuItem]") || option;
    const leaf = option.closest("[data-automation-id=promptLeafNode]") || row.querySelector("[data-automation-id=promptLeafNode]");
    if (leaf && (leaf.getAttribute("data-automation-checked") === "Checked" ||
      leaf.getAttribute("data-uxi-multiselectlistitem-isselected") === "true")) return true;
    return [option, row].some((el) => el.getAttribute("aria-checked") === "true") ||
      !!row.querySelector("input[type=checkbox]:checked, input[type=checkbox][aria-checked=true], " +
        "[role=checkbox][aria-checked=true], [data-automationcheckboxchecked=true]");
  }

  // Removes a skill that was added by mistake, with its remove ("x") button
  async function removePill(pill) {
    const remove = pill.querySelector("[data-automation-id*=delete i], [aria-label*=remove i], [aria-label*=delete i], button");
    if (!remove) return false;
    clickLikeAPerson(remove);
    return waitFor(() => !pill.isConnected, 1000, 50);
  }

  // Clicks the skill's result and confirms the right skill was added. The result is found again before every
  // click, because Workday redraws its results (e.g. to tick skills already added) and a click on a row that was
  // replaced does nothing. Before each click it checks the skill isn't already added, because clicking an added
  // skill again would remove it. Tries the name, its checkbox, then the whole row. If a different skill was
  // added, removes it.
  // Short description of an element for the report, e.g. "promptOption" or "input[checkbox]"
  function describe(el) {
    return el.getAttribute("data-automation-id") || el.getAttribute("role") ||
      el.tagName.toLowerCase() + (el.type ? `[${el.type}]` : "");
  }

  const rowOf = (option) => option.closest("[role=option], [data-automation-id=menuItem]") || option;

  // The result the list currently highlights, as reported to screen readers (aria-activedescendant)
  function highlightedResult(input) {
    for (const el of [input, ...document.querySelectorAll("[aria-activedescendant]")]) {
      const id = el.getAttribute("aria-activedescendant");
      const active = id && document.getElementById(id);
      if (active) return active;
    }
    return null;
  }

  // Keyboard fallback: moves down the results to the skill and presses Enter. Enter is only pressed once the
  // list reports the skill's own row as highlighted, so it can't pick a different skill.
  async function pickWithKeyboard(input, skill, added, report) {
    input.focus();
    for (let i = 0; i < 40; i++) {
      pressKey(input, "ArrowDown");
      await delay(80);
      const option = matchingOption(skill, searchResults());
      const active = highlightedResult(input);
      if (!option || !active) continue;
      const row = rowOf(option);
      if (row.contains(active) || active.contains(row)) {
        pressKey(input, "Enter");
        const ok = await waitFor(added, 1500, 50);
        report.push(`keyboard (${i + 1} down) ${ok ? "added" : "no change"}`);
        return ok;
      }
    }
    report.push(`keyboard: ${highlightedResult(input) ? "never reached it" : "list reports no highlighted result"}`);
    return false;
  }

  // Clicks the skill's result and confirms the right skill was added. The result is found again before every
  // click, because Workday redraws its results (e.g. to tick skills already added) and a click on a row that was
  // replaced does nothing. Before each click it checks the skill isn't already added, because clicking an added
  // skill again would remove it. Tries the name, its checkbox, its row, then the keyboard. If a different skill
  // was added, removes it. `report` collects what happened, for the console.
  async function pickResult(input, skill, report) {
    // Compared by name, not element: pages may redraw every pill when one is added
    const remaining = new Map();
    for (const pill of allPills(input)) remaining.set(itemName(pill), (remaining.get(itemName(pill)) || 0) + 1);
    const newPills = () => {
      const seen = new Map(remaining);
      return [...allPills(input)].filter((pill) => {
        const left = seen.get(itemName(pill)) || 0;
        seen.set(itemName(pill), left - 1);
        return left <= 0;
      });
    };
    const current = () => matchingOption(skill, searchResults());
    const added = () => newPills().length > 0 || (current() && isSelected(current()));

    for (let attempt = 0; attempt < 6 && !added(); attempt++) {
      const option = current();
      if (!option) { report.push("result gone"); await delay(250); continue; } // the list is being redrawn
      const targets = clickTargets(option);
      const target = targets[attempt % targets.length];
      clickLikeAPerson(target);
      const ok = await waitFor(added, 1000, 50);
      report.push(`click ${describe(target)} ${ok ? "added" : "no change"}`);
    }
    if (!added() && current()) {
      const html = rowOf(current()).outerHTML;
      await pickWithKeyboard(input, skill, added, report);
      if (!added()) report.push("row: " + (html.length > 2500 ? html.slice(0, 2500) + "…" : html));
    }
    if (!added()) return false;

    await delay(150); // let the new pill finish rendering its name
    const wrong = newPills().filter((p) => !sameSkill(itemName(p), skill));
    for (const pill of wrong) {
      report.push(`added "${itemName(pill)}" by mistake, removing it`);
      await removePill(pill);
    }
    return wrong.length === 0;
  }

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Saves the skills report so the popup can copy it, and the skills that weren't added with what the site
  // offered instead, for the popup and profile page (saved as it goes: the fill keeps running if the popup closes)
  function saveSkillsReport(lines, missed) {
    try {
      if (!globalThis.chrome?.storage?.local) return;
      chrome.storage.local.set({
        skillsReport: lines.join("\n"),
        skillsMissed: { url: location.href, site: location.hostname, at: Date.now(), items: missed },
      });
    } catch (err) { /* reporting must never break filling */ }
  }

  const alreadyPickedNow = (input, skill) => pickedSkills(input).some((pill) => sameSkill(itemName(pill), skill));

  // Searches for each skill and picks it from the results. Skills the site doesn't list are skipped.
  async function fillPicker(input, skills) {
    const workday = input.getAttribute("data-automation-id") === "searchBox";
    let count = 0, diagnosed = false;
    const lines = [`Skills report for ${location.href} (${new Date().toLocaleString()})`];
    const missed = []; // { skill, suggestions: names the site listed for it }
    for (const skill of skills.slice(0, MAX_PICKED_SKILLS)) {
      if (alreadyPickedNow(input, skill)) lines.push(`Skill "${skill}": already added, skipped`);
    }
    // Click into the box first, like a person: Workday's skills panel doesn't search until it's been opened
    input.focus();
    clickLikeAPerson(input);
    await delay(300);
    // Workday sometimes ignores a search. Ways to search, tried in turn until one shows results; the one that
    // worked is tried first for the next skill. "after Escape" closes the list first (what worked on Workday
    // after its first search answered "No Items."); "after clicking the box" reopens the panel.
    const ways = workday ? ["plain", "after Escape", "after clicking the box"] : ["plain"];
    let firstWay = 0;
    // Picked skills show the site's name for them, e.g. "Python (Programming Language)" for "Python".
    // Clicking a picked skill again would remove it on Workday, so those are skipped.
    for (const skill of skills.slice(0, MAX_PICKED_SKILLS)) {
      if (alreadyPickedNow(input, skill)) continue;
      const report = [];
      let results = [];
      for (let i = 0; i < ways.length; i++) {
        const w = (firstWay + i) % ways.length, way = ways[w];
        // Close the previous search's list (results or "No Items.") so it can't be mistaken for this one's
        if (listRows().length || way === "after Escape") {
          pressKey(input, "Escape");
          await waitFor(() => listRows().length === 0, 1000, 50);
          await delay(way === "after Escape" ? 300 : 0);
        }
        if (way === "after clicking the box") {
          typeInto(input, "");
          clickLikeAPerson(input);
          await delay(500);
        }
        const before = resultNames();
        typeInto(input, skill);
        if (workday) pressKey(input, "Enter"); // Workday searches on Enter; other pickers search as you type
        results = await settledResults(before);
        if (results.length) {
          if (i) report.push(`searched again ${way}`);
          firstWay = w;
          break;
        }
        report.push(`search ${way}: ${showsPlaceholder() ? '"No Items."' : "no answer"}`);
      }
      const option = matchingOption(skill, results);
      report.unshift(`${new Set(results.map(rowOf)).size} results`);
      report.push(option ? `matched "${itemName(option)}"` : "no exact match");
      if (!option && results.length) {
        const names = [...new Set(results.map(rowOf))].slice(0, 10).map((row) => `"${itemName(row)}"`);
        report.push(`results were ${names.join(", ")}`);
        if (!diagnosed) { diagnosed = true; report.push("first result row: " + rowOf(results[0]).outerHTML.slice(0, 3000)); }
      }
      if (!results.length) { report.push(noResultsDiagnosis(input, !diagnosed)); diagnosed = true; }
      const ok = !!option && await pickResult(input, skill, report);
      // One line per skill, so a failure can be diagnosed; also saved for the popup's "Copy skills report"
      const line = `Skill "${skill}": ${report.join("; ")} => ${ok ? "ADDED" : "not added"}`;
      console.info(`[Job App Autofill] ${line}`);
      lines.push(line);
      if (!ok) {
        const suggestions = [...new Set(results.map((o) => itemName(rowOf(o))))].filter(Boolean).slice(0, 8);
        missed.push({ skill, suggestions });
      }
      saveSkillsReport(lines, missed);
      if (ok) {
        count++;
        await delay(250);
      } else {
        pressKey(input, "Escape");
      }
    }
    typeInto(input, "");
    if (count) highlight(input);
    return count;
  }

  function fillField(el, profile, overwrite, pickers) {
    const isSelect = el instanceof HTMLSelectElement;
    const isTextArea = el instanceof HTMLTextAreaElement;
    if (!isSelect && !isTextArea && !TEXT_TYPES.has((el.getAttribute("type") || "").toLowerCase())) return null;
    if (!isVisible(el) || el.disabled || el.readOnly) return null;

    const key = identify(el);
    if (!key || DEFS[key].fileOnly) return null;
    const def = DEFS[key];
    // Long free-text boxes are only filled for fields meant for them, not e.g. "Why this company?"
    if (isTextArea && !def.question && !def.multiline && key !== "address") return null;
    if (key === "skills" && !isSelect && !isTextArea && isPicker(el)) {
      pickers.push(el); // filled one skill at a time after the rest of the page
      return null;
    }

    const value = resolveValue(key, profile);
    if (!value) return null;

    if (isSelect) {
      // The first option is usually a "Select..." placeholder, so anything after it counts as already answered
      if (!overwrite && el.selectedIndex > 0) return null;
      const option = pickOption(el, value, def.input === "yesno");
      if (!option) return null;
      if (!option.selected) setValue(el, option.value);
    } else {
      if (!overwrite && el.value.trim()) return null;
      setValue(el, value);
    }
    highlight(el);
    return key;
  }

  // ---- Work experience ----

  const HEADINGS = "h1, h2, h3, h4, h5, h6, legend, [role=heading]";
  const sectionCache = new WeakMap();

  // "experience", "education" or null: the form section a field sits in.
  // Walks up from the field; at each level checks the container's own name (id, class, Workday's
  // data-automation-id, aria-label), then the nearest heading before the field that isn't inside a
  // level already checked. So a "From" legend around a date is passed over for the "Experience 1" heading above it,
  // and a field after a "Skills" or "Education" heading isn't counted as experience.
  function sectionOf(el) {
    if (sectionCache.has(el)) return sectionCache.get(el);
    let section = null;
    for (let inner = el, node = el.parentElement; node && node !== document.documentElement && !section;
      inner = node, node = node.parentElement) {
      const names = [node.id, node.getAttribute("data-automation-id"), node.getAttribute("aria-label"),
        ...String(node.getAttribute("class") || "").split(/\s+/)];
      section = names.map(classifySection).find(Boolean) || null;
      if (section) break;
      // A legend only describes its own fieldset, so legends of other fieldsets are skipped
      const headings = [...node.querySelectorAll(HEADINGS)].filter((h) => !inner.contains(h) &&
        (h.tagName !== "LEGEND" || h.parentElement.contains(el)) &&
        (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      const nearest = headings[headings.length - 1];
      if (nearest) {
        section = classifySection(textOf(nearest));
        // A real heading like "Skills" starts a new section, so stop; a legend like "From" may sit inside one
        if (!section && nearest.tagName !== "LEGEND") break;
      }
    }
    sectionCache.set(el, section);
    return section;
  }

  // Day dropdowns list 1-31; checked before months, since 1-12 would also look like months
  function isDaySelect(select) {
    return [...select.options].filter((o) => /^\d{1,2}$/.test(o.value.trim() || o.textContent.trim()) &&
      +(o.value.trim() || o.textContent.trim()) <= 31).length >= 28;
  }

  function isMonthSelect(select) {
    return [...select.options].filter((o) => monthFromText(o.textContent) || monthFromText(o.value)).length >= 12;
  }

  function isYearSelect(select) {
    return [...select.options].filter((o) => /^\d{4}$/.test(o.value.trim()) || /^\d{4}$/.test(o.textContent.trim())).length >= 3;
  }

  // What an experience field is for: { kind, part } with part "month" / "year" / "full" for dates, or null
  function experienceSlot(el) {
    const sources = labelSources(el);
    const legend = el.closest("fieldset")?.querySelector("legend");
    if (legend) sources.push(textOf(legend));
    const group = el.closest("[role=group]");
    if (group && group.getAttribute("aria-label")) sources.push(group.getAttribute("aria-label"));

    if ((el.getAttribute("type") || "").toLowerCase() === "checkbox") {
      return isCurrentJobLabel(sources) ? { kind: "current" } : null;
    }
    const kind = matchExperienceKind(sources);
    if (!kind) return null;
    if (kind !== "start" && kind !== "end") return { kind };
    let part = datePart(sources);
    if (el instanceof HTMLSelectElement) {
      part = isDaySelect(el) ? "day" : isMonthSelect(el) ? "month" : isYearSelect(el) ? "year" : part;
    }
    return { kind, part };
  }

  function isExperienceInput(el) {
    const type = (el.getAttribute("type") || "").toLowerCase();
    const editable = el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ||
      TEXT_TYPES.has(type) || ["checkbox", "month", "date"].includes(type);
    return editable && isVisible(el) && !el.disabled && !el.readOnly && sectionOf(el) === "experience";
  }

  // Groups the experience fields on the page into entries, one per job, in page order.
  // A new entry starts whenever a field repeats something the current entry already has (a second "Job title").
  function experienceEntries() {
    const entries = [];
    let entry = null;
    for (const el of document.querySelectorAll("input, select, textarea")) {
      if (!isExperienceInput(el)) continue;
      const slot = experienceSlot(el);
      if (!slot) continue;
      const id = slot.part ? `${slot.kind}.${slot.part}` : slot.kind;
      if (!entry || entry.ids.has(id)) entries.push(entry = { ids: new Set(), fields: [] });
      entry.ids.add(id);
      entry.fields.push({ el, slot });
    }
    return entries;
  }

  // The value to put in a date field (or the option to pick in a date dropdown) for "YYYY-MM".
  // Only month and year are saved, so whenever a form also asks for the day, it gets the 1st.
  function dateValue(el, yearMonth, part) {
    const date = parseYearMonth(yearMonth);
    if (!date) return null;
    const mm = String(date.month).padStart(2, "0");
    if (el instanceof HTMLSelectElement) {
      const options = [...el.options].filter((o) => !o.disabled && o.value !== "");
      if (part === "day") return options.find((o) => +o.value.trim() === 1 || +o.textContent.trim() === 1);
      if (part === "month") return options.find((o) => monthFromText(o.textContent) === date.month || monthFromText(o.value) === date.month);
      if (part === "year") return options.find((o) => o.value.trim() === date.year || o.textContent.trim() === date.year);
      return pickOption(el, formatYearMonth(yearMonth, "MM/YYYY"), false);
    }
    const type = (el.getAttribute("type") || "").toLowerCase();
    if (type === "month") return `${date.year}-${mm}`;
    if (type === "date") return `${date.year}-${mm}-01`;
    const hint = [el.getAttribute("placeholder"), ...labelSources(el)].map(dateFormatFromHint).find(Boolean);
    if (part === "day") return type === "number" ? "1" : "01";
    if (part === "month") return type === "number" ? String(date.month) : mm;
    if (part === "year") return /^yy$/i.test((el.getAttribute("placeholder") || "").trim()) ? date.year.slice(2) : date.year;
    return formatYearMonth(yearMonth, hint || "MM/YYYY");
  }

  // Fills one experience field from one job; returns true if it changed something
  function fillExperienceField(el, slot, job, overwrite) {
    if (slot.kind === "current") {
      const want = !!job.current;
      if (el.checked === want || (el.checked && !overwrite)) return false;
      el.click();
      highlight(el.closest("label") || el);
      return true;
    }
    if (slot.kind === "end" && job.current) return false;

    const isSelect = el instanceof HTMLSelectElement;
    if (!overwrite && (isSelect ? el.selectedIndex > 0 : el.value.trim())) return false;

    let value;
    if (slot.kind === "start" || slot.kind === "end") {
      value = dateValue(el, job[slot.kind], slot.part);
    } else {
      const text = String(job[slot.kind] || "").trim();
      value = text && isSelect ? pickOption(el, text, false) : text;
    }
    if (!value) return false;
    if (isSelect) {
      if (value.selected) return false;
      setValue(el, value.value);
    } else {
      if (el.value === value) return false;
      setValue(el, value);
    }
    highlight(el);
    return true;
  }

  // An "Add" / "Add another" button in the experience section, for forms that start with fewer entries than needed
  function findAddButton() {
    const buttons = [...document.querySelectorAll("button, [role=button], input[type=button], a")].filter((b) => {
      const text = normalize((textOf(b) || b.value || b.getAttribute("aria-label") || "").replace(/^\s*\+\s*/, ""));
      return /^add(\s+(another|more|new|an?))?(\s+(work\s*)?(experience|employment|position|job|employer|role|work\s*history))?$/.test(text) &&
        isVisible(b) && !b.disabled && sectionOf(b) === "experience";
    });
    return buttons[buttons.length - 1] || null;
  }

  function waitFor(check, timeout = 3000, interval = 150) {
    return new Promise((resolve) => {
      const start = Date.now();
      (function poll() {
        if (check()) resolve(true);
        else if (Date.now() - start > timeout) resolve(false);
        else setTimeout(poll, interval);
      })();
    });
  }

  // Fills entry 1 from the first job, entry 2 from the second, and so on, adding entries when the form allows it
  async function fillExperiences(jobs, overwrite) {
    const filled = [];
    let done = 0;
    for (let round = 0; round <= jobs.length && done < jobs.length; round++) {
      const entries = experienceEntries();
      let touchedLast = false;
      for (let i = done; i < entries.length && i < jobs.length; i++) {
        for (const { el, slot } of entries[i].fields) {
          try {
            if (fillExperienceField(el, slot, jobs[i], overwrite)) {
              filled.push(`Work experience ${i + 1}`);
              if (i === entries.length - 1) touchedLast = true;
            }
          } catch (err) {
            console.warn("[Job App Autofill] Skipped an experience field:", err);
          }
        }
      }
      done = Math.max(done, Math.min(entries.length, jobs.length));
      if (done >= jobs.length) break;
      // Only add entries while this run is filling them, so clicking Fill again doesn't add blank ones
      if (entries.length && !touchedLast) break;
      const addButton = findAddButton();
      if (!addButton) break;
      addButton.click();
      if (!(await waitFor(() => experienceEntries().length > entries.length))) break;
    }
    return filled;
  }

  async function fill({ profile = {}, resume = null, overwrite = false } = {}) {
    const filled = [];
    const doneRadioGroups = new Set();
    const pickers = [];

    for (const el of document.querySelectorAll("input, select, textarea")) {
      let key = null;
      try {
        // Work experience fields are filled per entry below
        if (sectionOf(el) === "experience" && experienceSlot(el)) continue;
        const type = (el.getAttribute("type") || "").toLowerCase();
        if (type === "radio") {
          const groupId = el.name || el;
          if (doneRadioGroups.has(groupId)) continue;
          doneRadioGroups.add(groupId);
          key = fillRadioGroup(el, profile, overwrite);
        } else if (type === "file") {
          key = fillFile(el, resume);
        } else {
          key = fillField(el, profile, overwrite, pickers);
        }
      } catch (err) {
        console.warn("[Job App Autofill] Skipped a field:", err);
      }
      if (key) filled.push(DEFS[key].label);
    }

    try {
      filled.push(...await fillExperiences(experiencesOf(profile), overwrite));
    } catch (err) {
      console.warn("[Job App Autofill] Couldn't fill work experience:", err);
    }

    const skills = splitSkills(profile.skills);
    for (const picker of skills.length ? pickers : []) {
      try {
        const count = await fillPicker(picker, skills);
        for (let i = 0; i < count; i++) filled.push(DEFS.skills.label);
      } catch (err) {
        console.warn("[Job App Autofill] Couldn't fill skills:", err);
      }
    }
    return { filled, url: location.href };
  }

  root.JobAutofill = { fill, identify };
})(globalThis);
