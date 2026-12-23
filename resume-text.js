// Reads the plain text of the saved resume, so skills can be found in it.
// Works on the options page and popup, and in Node for tests. Nothing is sent anywhere.
//   .docx      - unzipped with the browser's built-in DecompressionStream
//   .txt/.rtf  - read directly
//   .pdf       - read with pdf.js (Mozilla's PDF reader), bundled in lib/
(function (root) {
  const PDFJS = "lib/pdf.min.mjs";
  const PDFJS_WORKER = "lib/pdf.worker.min.mjs";

  function bytesOf(resume) {
    const base64 = String(resume.dataUrl || "").split(",")[1] || "";
    return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  }

  function kindOf(resume) {
    const name = String(resume.name || "").toLowerCase(), type = String(resume.type || "").toLowerCase();
    if (name.endsWith(".pdf") || type === "application/pdf") return "pdf";
    if (name.endsWith(".docx") || type.includes("wordprocessingml")) return "docx";
    if (name.endsWith(".rtf") || type.includes("rtf")) return "rtf";
    if (name.endsWith(".txt") || type.startsWith("text/")) return "txt";
    if (name.endsWith(".doc") || type === "application/msword") return "doc";
    return "unknown";
  }

  // One file from a zip archive (a .docx is a zip of XML files), as text
  async function readZipEntry(bytes, wanted) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw new Error("This file isn't a valid Word document.");
    const count = view.getUint16(end + 10, true);
    let pointer = view.getUint32(end + 16, true);
    for (let n = 0; n < count && view.getUint32(pointer, true) === 0x02014b50; n++) {
      const method = view.getUint16(pointer + 10, true);
      const size = view.getUint32(pointer + 20, true);
      const nameLength = view.getUint16(pointer + 28, true);
      const extraLength = view.getUint16(pointer + 30, true);
      const commentLength = view.getUint16(pointer + 32, true);
      const localHeader = view.getUint32(pointer + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
      if (name === wanted) {
        const start = localHeader + 30 + view.getUint16(localHeader + 26, true) + view.getUint16(localHeader + 28, true);
        const data = bytes.subarray(start, start + size);
        if (method === 0) return new TextDecoder().decode(data);
        if (method !== 8) throw new Error("This Word document uses an unsupported compression method.");
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return new Response(stream).text();
      }
      pointer += 46 + nameLength + extraLength + commentLength;
    }
    throw new Error("This file isn't a valid Word document.");
  }

  function decodeEntities(text) {
    return text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(+dec))
      .replace(/&amp;/g, "&");
  }

  async function docxText(bytes) {
    const xml = await readZipEntry(bytes, "word/document.xml");
    return decodeEntities(xml
      .replace(/<w:tab\/>/g, "\t")
      .replace(/<w:br\/>|<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""));
  }

  function rtfText(bytes) {
    const rtf = new TextDecoder("latin1").decode(bytes);
    return rtf
      .replace(/\{\\\*[^{}]*\}/g, "")
      .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\(par|line)\b ?/g, "\n")
      .replace(/\\tab\b ?/g, "\t")
      .replace(/\\[a-z]+-?\d* ?/gi, "")
      .replace(/[{}]/g, "");
  }

  async function pdfText(bytes) {
    let pdfjs;
    try {
      pdfjs = await import(chrome.runtime.getURL(PDFJS));
    } catch {
      throw new Error("Reading PDF resumes needs pdf.js in the extension's lib/ folder (see README).");
    }
    pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL(PDFJS_WORKER);
    // Only text is needed, so warnings about fonts for drawing the pages are silenced
    const doc = await pdfjs.getDocument({
      data: bytes, isEvalSupported: false, verbosity: pdfjs.VerbosityLevel.ERRORS,
    }).promise;
    const pages = [];
    for (let number = 1; number <= doc.numPages; number++) {
      const content = await (await doc.getPage(number)).getTextContent();
      pages.push(content.items.map((item) => item.str + (item.hasEOL ? "\n" : "")).join(""));
    }
    return pages.join("\n");
  }

  // The resume's text, or an error explaining why it can't be read
  async function readResumeText(resume) {
    if (!resume || !resume.dataUrl) throw new Error("No resume saved.");
    const bytes = bytesOf(resume);
    switch (kindOf(resume)) {
      case "pdf": return pdfText(bytes);
      case "docx": return docxText(bytes);
      case "rtf": return rtfText(bytes);
      case "txt": return new TextDecoder().decode(bytes);
      case "doc": throw new Error("Old .doc files can't be read. Save your resume as .docx or PDF and upload it again.");
      default: throw new Error("This resume's file type can't be read.");
    }
  }

  const api = { readResumeText, kindOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.JobAutofillResume = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
