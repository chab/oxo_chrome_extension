// Offscreen document: holds the captured tab stream, plays it back locally
// (capturing a tab mutes it), and streams it to Oxo Simple / Oxo Drums over a WebSocket
// to 127.0.0.1 — this computer only. See README.md for the wire protocol.

const SERVER_URL = "ws://127.0.0.1:47390/oxo-audio";
const AUDIO_MAGIC = 0x4350584f; // "OXPC"
const PROTOCOL_VERSION = 1;
const RECONNECT_MS = 1000;
const MAX_BUFFERED_BYTES = 1 << 20;

let stream = null;
let source = null;
let tabId = null;
let socket = null;
let greeted = false;
let hostRate = 0;
let product = ""; // the plugin's name, from its hello
let connection = "idle"; // idle | waiting | connected | streaming
let reconnectTimer = null;
let playLocally = true;

let context = null;
let sourceNode = null;
let tapNode = null;
let sinkNode = null;
let graphTask = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.target !== "offscreen") return;
  switch (message.type) {
    case "start":
      start(message).then(sendResponse, (error) => sendResponse({ error: error.message || String(error) }));
      return true;
    case "stop":
      stop(message.reason || "user");
      sendResponse(status());
      return;
    case "status":
      sendResponse(status());
      return;
    case "setPlayLocally":
      setPlayLocally(message.value);
      sendResponse(status());
      return;
    case "setSource":
      setSource(message.source, message.tabId);
      sendResponse(status());
      return;
  }
});

function status() {
  return {
    capturing: stream !== null,
    connection,
    hostRate,
    product,
    playLocally,
    title: source ? source.title : "",
    tabId
  };
}

function publish(reason) {
  chrome.runtime.sendMessage({ target: "background", type: "state", reason, ...status() }).catch(() => {});
}

function setConnection(next) {
  if (connection === next) return;
  connection = next;
  publish();
}

async function start({ streamId, tabId: capturedTabId, source: pageSource }) {
  teardown();
  playLocally = localStorage.getItem("oxo.playLocally") !== "false";
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
    video: false
  });
  const capturedStream = stream;
  // Tab closed, or capture revoked by the browser.
  capturedStream.getAudioTracks().forEach((track) =>
    track.addEventListener("ended", () => { if (stream === capturedStream) stop("ended"); }));
  tabId = capturedTabId;
  source = pageSource || null;
  queueGraph(0); // local playback right away, at the browser's own rate
  setConnection("waiting");
  connect();
  publish();
  return status();
}

// `reason` reaches the service worker, which closes this document afterwards.
function stop(reason) {
  teardown();
  connection = "idle";
  publish(reason);
}

function teardown() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  const openSocket = socket;
  socket = null;
  greeted = false;
  hostRate = 0;
  if (openSocket) openSocket.close();
  if (stream) stream.getTracks().forEach((track) => track.stop());
  stream = null;
  source = null;
  tabId = null;
  queueGraph(null);
}

function setSource(nextSource, forTabId) {
  if (!stream || !nextSource || (forTabId !== undefined && forTabId !== tabId)) return;
  const title = nextSource.title || "";
  const artist = nextSource.artist || "";
  if (source && source.title === title && source.artist === artist) return;
  source = { title, artist };
  if (greeted) sendSource();
  publish();
}

function setPlayLocally(value) {
  playLocally = Boolean(value);
  localStorage.setItem("oxo.playLocally", playLocally ? "true" : "false");
  if (!sourceNode || !context) return;
  try { sourceNode.disconnect(context.destination); } catch (error) { /* was not connected */ }
  if (playLocally) sourceNode.connect(context.destination);
}

// ---- audio graph ------------------------------------------------------------
// rate > 0: run at the plugin's host rate (nothing gets resampled in the
// plugin); 0: browser default (local playback only); null: tear down.

function queueGraph(rate) {
  graphTask = graphTask.then(() => buildGraph(rate)).catch((error) => console.warn("Oxo Bridge:", error));
}

async function buildGraph(rate) {
  if (context) {
    const closing = context;
    context = sourceNode = tapNode = sinkNode = null;
    await closing.close();
  }
  if (rate === null || !stream) return;
  const options = { latencyHint: "interactive" };
  if (rate > 0) options.sampleRate = rate;
  const next = new AudioContext(options);
  await next.audioWorklet.addModule("pcm-tap-worklet.js");
  if (!stream) {
    await next.close();
    return;
  }
  context = next;
  sourceNode = context.createMediaStreamSource(stream);
  tapNode = new AudioWorkletNode(context, "oxo-pcm-tap", {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 2,
    channelCountMode: "explicit",
    channelInterpretation: "speakers"
  });
  tapNode.port.onmessage = (event) => sendAudio(event.data);
  // A silent path to the output keeps the tap pulled by the audio graph.
  sinkNode = context.createGain();
  sinkNode.gain.value = 0;
  sourceNode.connect(tapNode);
  tapNode.connect(sinkNode).connect(context.destination);
  if (playLocally) sourceNode.connect(context.destination);
}

// ---- WebSocket to the plugin ------------------------------------------------

function connect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  if (!stream) return;
  const ws = new WebSocket(SERVER_URL);
  ws.binaryType = "arraybuffer";
  socket = ws;
  // Nothing is sent before the plugin has introduced itself with a valid
  // hello: no page title, no audio.
  greeted = false;
  ws.onopen = () => {
    if (socket !== ws) return;
    setConnection("connected");
  };
  ws.onmessage = (event) => {
    if (socket !== ws || typeof event.data !== "string") return;
    let message;
    try { message = JSON.parse(event.data); } catch (error) { return; }
    if (!message || message.type !== "hello" || message.protocol !== PROTOCOL_VERSION) return;
    hostRate = Number(message.sampleRate) | 0;
    product = typeof message.product === "string" ? message.product.slice(0, 40) : "";
    if (!greeted) {
      greeted = true;
      sendSource();
    }
    if (hostRate > 0 && (!context || context.sampleRate !== hostRate)) queueGraph(hostRate);
    setConnection(hostRate > 0 ? "streaming" : "connected");
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    greeted = false;
    hostRate = 0;
    if (!stream) return;
    setConnection("waiting");
    reconnectTimer = setTimeout(connect, RECONNECT_MS);
  };
}

function sendSource() {
  if (!socket || socket.readyState !== WebSocket.OPEN || !source) return;
  socket.send(JSON.stringify({ type: "source", title: source.title, artist: source.artist }));
}

function sendAudio(samples) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (!hostRate || !context || context.sampleRate !== hostRate) return;
  // A stalled reader must not grow an unbounded queue: drop instead.
  if (socket.bufferedAmount > MAX_BUFFERED_BYTES) return;
  const frames = samples.length / 2;
  const message = new ArrayBuffer(16 + samples.byteLength);
  const header = new DataView(message, 0, 16);
  header.setUint32(0, AUDIO_MAGIC, true);
  header.setUint32(4, hostRate, true);
  header.setUint16(8, 2, true);
  header.setUint16(10, 0, true);
  header.setUint32(12, frames, true);
  new Float32Array(message, 16, samples.length).set(samples);
  socket.send(message);
}
