<p align="center">
  <img src="preview.png" alt="Oxo Bridge" width="250">
</p>

# Oxo Bridge

Send the audio of Chromium-based browser straight to **Oxo Simple** or **Oxo Drums** in your DAW — no virtual audio driver needed.

Works in Chrome and Chromium-based browsers (Edge, Brave, Arc…), version 116+.

## Install

1. **[Download the ZIP](https://github.com/chab/oxo_chrome_extension/archive/refs/heads/master.zip)** and unzip it.
2. Move the unzipped folder (`oxo_chrome_extension-master`) somewhere you won't delete it (Chrome loads the extension directly from this folder).
3. Open Chrome, type `chrome://extensions` in the address bar, and press **Enter**.
4. Turn on **Developer mode** (top-right corner).
5. Click **Load unpacked** (top-left corner).
6. Select the unzipped `oxo_chrome_extension-master` folder.
7. *(Optional)* Click the puzzle-piece icon in Chrome's toolbar and pin **Oxo Bridge** for quick access.

## How to use

1. In **Oxo Simple** or **Oxo Drums**, open **Settings** and check **Enable recording from Chrome extension (experimental)**.
2. Click the **INPUT** chip until it reads **INPUT CHROME**, and turn the **INPUT** knob up.
3. Open the browser tab you want to sample.
4. Click the **Oxo Bridge** icon in the toolbar and click **Send this tab** (or press `Alt+Shift+O`).
5. Once the icon badge shows **ON**, you should now receive audio in the plugin. Hold **Rec** in the plugin to sample.

**Tips:**
- In the extension the checkbox **Also play the tab in the browser** is on by default so you still hear the tab through your speakers. Uncheck it to monitor only through your DAW (using the plugin's **MONITOR** knob).

## Privacy & permissions

- **No data is collected.** No internet requests, no analytics, no accounts, no dependencies.
- Audio and the tab title are sent only to `127.0.0.1:47390` (your own computer), only while you are sending a tab.
- Capture only starts when you click the button or press the shortcut on the active tab. It never injects scripts into web pages.

| Permission   | Used for |
|--------------|----------|
| `activeTab`  | Access only the tab you are looking at (and its title, to name the recording) when you click the button or press the shortcut. |
| `tabCapture` | Capture that tab's **audio** only (`video: false`). |
| `offscreen`  | Keep the audio stream running after the popup closes. |

<details>
<summary>Technical details (verification, protocol, files)</summary>

### Verify it yourself

- **Extension traffic:** `chrome://extensions` → Oxo Bridge → *Inspect views: offscreen.html* (while sending) → **Network** → `oxo-audio` → **Messages**. You will only see the plugin's `hello`, `source` title messages, and binary audio blocks.
- **No external URLs:** The only address in the codebase is `ws://127.0.0.1:47390/oxo-audio` in `offscreen.js`.
- **Plugin port:** Oxo Simple / Oxo Drums only listen on `127.0.0.1:47390` (never your network) while the setting is enabled and **INPUT CHROME** is selected (one plugin instance at a time; connections from web pages are refused).
  - macOS: `lsof -nP -iTCP:47390 -sTCP:LISTEN`
  - Windows: `netstat -ano | findstr 47390`
- **Local port caveat:** Any local program on your machine could listen on `127.0.0.1:47390`; the extension only sends while you are actively sending a tab (badge **ON** / **…**).

### Protocol

- WebSocket `ws://127.0.0.1:47390/oxo-audio` (plugin requires `Origin: chrome-extension://…`).
- **Plugin → extension (JSON):** `{"type":"hello","product":"Oxo Simple","protocol":1,"sampleRate":48000}` (`product` is `Oxo Simple` or `Oxo Drums`). Sent on connect and on sample rate changes. Nothing is sent by the extension before a valid `protocol: 1` hello.
- **Extension → plugin (JSON, on connect and whenever the tab title changes):** `{"type":"source","title":"…","artist":""}` (plain text, max 200 chars each).
- **Extension → plugin (binary, every 512 frames):** 16-byte little-endian header `[u32 "OXPC"][u32 sampleRate][u16 channels][u16 0][u32 frames]` followed by interleaved float32 samples.

### Files

- `manifest.json` — permissions and entry points.
- `background.js` — toolbar button, shortcut, badge, title reader.
- `offscreen.js` / `offscreen.html` — tab audio stream, local playback, WebSocket.
- `pcm-tap-worklet.js` — packs audio into 512-frame blocks.
- `popup.html` / `popup.js` — toolbar popup UI.

</details>

## Credits

Inspired by [Crate Digger](https://github.com/universalsequences/crate-digger) by universalsequences. Oxo Bridge is an independent implementation.

## License

MIT — see [LICENSE](LICENSE).
