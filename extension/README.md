# Chrome Extension Side Panel

This extension now runs a transcript-first workflow inside the side panel, with two launch modes in the codebase:

- `local`: configure LLM base URL + model + API key
- `hosted_beta`: configure a backend URL, while the backend keeps the provider key
- optionally import a Xiaoyuzhou episode URL for source title and shownotes
- inspect a normalized transcript before generation
- generate working notes from the normalized transcript
- generate a booklet draft from working notes
- export EPUB from the finalized draft
- restore the last workspace from `chrome.storage.local`
- view stage-by-stage inspector trace

Current product boundary:

- EPUB-only
- transcript-first sidepanel workflow
- optional Xiaoyuzhou URL enrichment
- browser-local workspace and history
- `local` mode calls OpenRouter and OpenAI official endpoints directly
- the extension currently defaults to the user-key local path
- `hosted_beta` mode already exists in the repo and can be enabled through controlled rollout or internal setup

Current canonical flow:

`transcript + optional source import -> normalized transcript -> working notes -> booklet draft -> EPUB`

Important distinction:

- `normalized transcript` is now the first stable IR
- the extension can show that normalized result before any LLM call
- imported source context can shape working-notes framing without replacing transcript evidence
- `local` and `hosted_beta` share the same logical pipeline, even though execution happens in different places

## Load in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder: `extension/`

## Usage

1. Click extension icon
2. Click **Open Side Panel**
3. In Side Panel, keep the launch mode on `local`
4. Set LLM Base URL (default: `https://openrouter.ai/api/v1`), model, and API key
5. Fill transcript form
6. Optional: paste a Xiaoyuzhou episode URL
7. Optional: click `检查 Transcript`
8. Click `生成 EPUB`

## Notes

- Settings, transcript text, staged outputs, and inspector traces are saved in `chrome.storage.local`.
- Imported source metadata is also saved locally in `chrome.storage.local` for workspace restore.
- Local mode does not need a backend.
- Hosted beta mode is still on a controlled rollout path and is not the default public extension entry yet.
- If you want to test hosted mode privately on your own machine, keep local backend configuration out of repo-tracked files.
- The bundled manifest allows localhost plus direct calls to OpenRouter and OpenAI official endpoints, and requests optional host permission at runtime for source import.
- In `local` mode, EPUB is built inside the extension.
- In `hosted_beta` mode, the backend runs the same pipeline and returns a downloadable artifact.

## Source Of Truth

If you are trying to understand the extension behavior today, prefer this order:

1. [../docs/ir-and-prompt-spec.md](../docs/ir-and-prompt-spec.md)
2. [../docs/architecture.md](../docs/architecture.md)
3. [../docs/regression-workflow.md](../docs/regression-workflow.md)

If an older note still mentions `Outline` or a different pipeline shape, treat that as historical, not current.

## Privacy / Permissions

- `sidePanel`, `storage`, and `unlimitedStorage` are required for the UI and local workspace.
- `permissions` is required so the extension can request optional site access for source import.
- Transcript content and generated outputs stay in `chrome.storage.local` unless you export them.
- Optional source import fetches the user-provided Xiaoyuzhou page directly from the extension.
- The API key is stored locally in the extension settings.
- The transcript and generation prompts are sent to the selected LLM provider only when you run generation.
