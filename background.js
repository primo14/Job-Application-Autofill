// Talks to the Job App Tracker (a Python program on this computer) through the browser's native messaging.
// Runs in the background so a job is still saved if the popup closes while the tracker works (it takes a few seconds).
// The tracker is registered with `add-job --connect-browser <this extension's ID>`; see the tracker's README.

const HOST = "com.jobtracker.native";

// "not-connected" when the tracker isn't registered with this browser, so the popup can show setup steps
function describeError(err) {
  const message = String((err && err.message) || err);
  if (/not found|forbidden|access to the specified native messaging host/i.test(message)) {
    return { ok: false, notConnected: true, error: "The job tracker isn't connected to this browser yet." };
  }
  if (/exited|native host has exited/i.test(message)) {
    return { ok: false, error: "The job tracker stopped unexpectedly. Check that it still runs with `add-job --list`." };
  }
  return { ok: false, error: message };
}

// Reading the job and saving it to Notion takes a few seconds; checking the connection is instant
const TIMEOUTS = { ping: 15000, track: 90000 };

// The usual reason the tracker starts but never answers: macOS blocks programs started by the browser
// from reading the Desktop, Documents and Downloads folders until you allow it
const NO_ANSWER = "The job tracker didn't answer. If it's stored in your Desktop, Documents or Downloads folder, " +
  "macOS may be blocking your browser from opening it: allow access in System Settings > Privacy & Security > " +
  "Files and Folders, or move the tracker to another folder (see its README).";

async function askTracker(message) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, error: NO_ANSWER }), TIMEOUTS[message.action] || 30000);
  });
  try {
    return await Promise.race([chrome.runtime.sendNativeMessage(HOST, message), timeout]);
  } catch (err) {
    return describeError(err);
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === "tracker-ping") {
    askTracker({ action: "ping" }).then(sendResponse);
    return true;
  }
  if (request.type === "tracker-track") {
    const { url, text, status } = request;
    (async () => {
      await chrome.storage.local.set({ lastTrack: { url, pending: true, at: Date.now() } });
      const reply = await askTracker({ action: "track", url, text, status });
      // Saved so a reopened popup can show what happened
      await chrome.storage.local.set({ lastTrack: { url, reply, at: Date.now() } });
      sendResponse(reply);
    })();
    return true;
  }
  return false;
});
