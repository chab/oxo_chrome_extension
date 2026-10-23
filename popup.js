const dot = document.getElementById("dot");
const statusText = document.getElementById("status-text");
const hint = document.getElementById("hint");
const sourceLine = document.getElementById("source");
const toggle = document.getElementById("toggle");
const playLocally = document.getElementById("play-locally");
const errorLine = document.getElementById("error");

let capturing = false;

playLocally.checked = localStorage.getItem("oxo.playLocally") !== "false";

function toBackground(message) {
  return chrome.runtime.sendMessage({ ...message, target: "background" });
}

function render(state) {
  if (!state) return;
  capturing = Boolean(state.capturing);
  const connection = capturing ? state.connection : "idle";
  const plugin = state.product || "the Oxo plugin";
  dot.className = `dot ${connection}`;
  switch (connection) {
    case "streaming":
      statusText.textContent = `Sending to ${plugin} (${(state.hostRate / 1000).toFixed(1)} kHz)`;
      hint.textContent = `Hold Rec in ${plugin} to record.`;
      break;
    case "connected":
      statusText.textContent = `Connected to ${plugin}`;
      hint.textContent = "Waiting for the plugin's sample rate...";
      break;
    case "waiting":
      statusText.textContent = "Looking for Oxo Simple / Oxo Drums...";
      hint.textContent = "In the plugin: Settings > Enable recording from Chrome extension, then set INPUT to CHROME.";
      break;
    default:
      statusText.textContent = "Not sending";
      hint.textContent = "";
  }
  sourceLine.textContent = capturing && state.title ? state.title : "";
  sourceLine.title = sourceLine.textContent;
  toggle.textContent = capturing ? "Stop sending" : "Send this tab";
  toggle.className = capturing ? "stop" : "";
}

async function refresh() {
  render(await toBackground({ type: "status" }));
}

toggle.addEventListener("click", async () => {
  toggle.disabled = true;
  errorLine.textContent = "";
  try {
    const result = await toBackground({ type: capturing ? "stop" : "start" });
    if (result && result.error) errorLine.textContent = result.error;
    else render(result);
  } finally {
    toggle.disabled = false;
    refresh();
  }
});

playLocally.addEventListener("change", async () => {
  localStorage.setItem("oxo.playLocally", playLocally.checked ? "true" : "false");
  render(await toBackground({ type: "setPlayLocally", value: playLocally.checked }));
});

chrome.runtime.onMessage.addListener((message) => {
  if (message.target === "background" && message.type === "state") render(message);
});

refresh();
