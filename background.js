// Service worker: owns the user gesture (tab capture must start from the
// toolbar button or the keyboard shortcut), the badge, and the offscreen
// document's lifetime. The audio itself lives in offscreen.js.

const OFFSCREEN_URL = "offscreen.html";

async function hasOffscreen() {
  return chrome.offscreen.hasDocument();
}

async function ensureOffscreen() {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["USER_MEDIA"],
    justification: "Stream the captured tab's audio to Oxo Simple / Oxo Drums on this computer (127.0.0.1)."
  });
}

function toOffscreen(message) {
  return chrome.runtime.sendMessage({ ...message, target: "offscreen" });
}

async function status() {
  if (!(await hasOffscreen())) return { capturing: false, connection: "idle" };
  return (await toOffscreen({ type: "status" })) || { capturing: false, connection: "idle" };
}

// Page values are untrusted: plain text, no control characters, short.
const MAX_TEXT_LENGTH = 200;
function cleanText(value) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_TEXT_LENGTH);
}

function tabSource(tab) {
  return { title: cleanText(tab && tab.title), artist: "" };
}

async function startSending(tab) {
  if (!tab || tab.id === undefined) throw new Error("No active tab.");
  // Release the previous capture first (a tab cannot be captured twice); the
  // offscreen document stays open for the new one.
  if ((await status()).capturing) await toOffscreen({ type: "stop", reason: "restart" });
  const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
  await ensureOffscreen();
  const response = await toOffscreen({
    type: "start",
    streamId,
    tabId: tab.id,
    source: tabSource(tab)
  });
  if (response && response.error) throw new Error(response.error);
  return response;
}

async function stopSending() {
  if (await hasOffscreen()) await toOffscreen({ type: "stop", reason: "user" });
  return status();
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function updateBadge(state) {
  if (!state.capturing) {
    chrome.action.setBadgeText({ text: "" });
    return;
  }
  const streaming = state.connection === "streaming";
  chrome.action.setBadgeText({ text: streaming ? "ON" : "…" });
  chrome.action.setBadgeBackgroundColor({ color: streaming ? "#2e7d32" : "#b26a00" });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== "background") return;
  const reply = (promise) => {
    promise.then(sendResponse, (error) => sendResponse({ error: error.message || String(error) }));
    return true;
  };
  switch (message.type) {
    case "state":
      updateBadge(message);
      if (!message.capturing && (message.reason === "user" || message.reason === "ended")) {
        hasOffscreen().then((exists) => exists && chrome.offscreen.closeDocument()).catch(() => {});
      }
      return;
    case "status":
      return reply(status());
    case "start":
      return reply(activeTab().then(startSending));
    case "stop":
      return reply(stopSending());
    case "setPlayLocally":
      return reply(hasOffscreen().then((exists) =>
        exists ? toOffscreen({ type: "setPlayLocally", value: message.value }) : status()));
  }
});

chrome.tabs.onUpdated.addListener(async (updatedTabId, changeInfo, tab) => {
  if (changeInfo.title === undefined && changeInfo.status !== "complete") return;
  try {
    const state = await status();
    if (!state.capturing || state.tabId !== updatedTabId) return;
    const title = changeInfo.title !== undefined ? changeInfo.title : tab.title;
    await toOffscreen({ type: "setSource", tabId: updatedTabId, source: { title: cleanText(title), artist: "" } });
  } catch (error) {
    console.warn("Oxo Bridge:", error);
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-send") return;
  try {
    if ((await status()).capturing) await stopSending();
    else await startSending(await activeTab());
  } catch (error) {
    console.warn("Oxo Bridge:", error);
  }
});
