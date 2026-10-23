# Changelog

## 0.1.0 — unreleased

First version.

- Sends the audio of the tab you choose to Oxo Simple / Oxo Drums on
  `127.0.0.1:47390`, at the plugin's sample rate.
- Names the recording after the tab title (updating when the tab title changes). No URL, no page content, no injected scripts.
- Permissions: `activeTab`, `tabCapture`, `offscreen`.
- Icon: white OXO wordmark on a dark grey tile (source `icons/icon.svg`),
  with a 32 px size for sharp toolbar rendering on Retina screens.
