# CLAUDE.md

## Language

- Отвечать пользователю по-русски.

## Verification policy

- Use the browser preview / screenshots only to verify layout and markup (positioning, sizing, visibility, DOM/canvas structure, responsive behavior).
- Do not try to verify gameplay behavior (animations, timing, spin/cascade logic, game feel) through screenshots — a static screenshot can't show motion or sequencing reliably.
- For gameplay changes, just explain what to check and how, and let the user verify it themselves by playing it.

## Dev server

- After making code changes, restart the dev server (http://localhost:5173/) so the user sees a clean reload rather than relying on HMR.
- Only one dev server instance should ever run for this project, always on port 5173 (`vite.config.ts` has `strictPort: true` and `.claude/launch.json` has `"autoPort": false` — both must stay off so a busy port fails loudly instead of silently spawning a copy on another port).
- Before starting a dev server (e.g. via the preview tool), check whether something is already listening on 5173 (`netstat -ano | findstr :5173` or just try `curl http://localhost:5173`). If something's already serving the app there, use that URL directly — do not start another instance. This is almost always another chat's session working on the same project.
- If a previous `preview_start`/`preview_stop` in this same chat leaves an orphaned `node` process still holding the port (stopping the tracked server doesn't always kill the underlying process), find and kill it by PID before starting a fresh one, rather than letting a new one land on a different port.

## Figma access

- Design file: https://www.figma.com/design/N7cjuiz9RA2x8bOYtiNLQu/Лудка
- A personal access token is stored in `.env` (FIGMA_TOKEN, gitignored — never commit it or paste it into this file or any tracked file).
- To read the file via the REST API, load the token from `.env` and call the Figma API with it as the `X-Figma-Token` header, e.g.:
  `Invoke-RestMethod -Uri "https://api.figma.com/v1/files/<FIGMA_FILE_KEY>/nodes?ids=<node-id>" -Headers @{"X-Figma-Token"=$env:FIGMA_TOKEN}`
  (node-id from a Figma URL like `...?node-id=22-4` must be passed as `22:4`, colon not dash).
- `FIGMA_FILE_KEY` is also stored in `.env` for convenience.
