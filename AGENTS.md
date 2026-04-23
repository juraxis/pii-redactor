# Repository Guidelines

## Project Structure & Module Organization
This is a Vite + React 19 + TypeScript app for browser-only PII redaction.

- `src/components/`: UI and workflow orchestration (`Redactor.tsx`, upload/sidebar/view components).
- `src/lib/`: core logic (`model.ts`, `redact.ts`, format parsers, PDF exporters).
- `src/types/`: ambient types (`vite-env.d.ts`).
- `src/index.css`: global styles and interaction effects.
- `dist/`: build output (generated; do not edit manually).

Use the `@` alias for imports from `src` (configured in `vite.config.ts` and `tsconfig.json`).

## Build, Test, and Development Commands
Run commands from repo root:

```bash
npm install        # install dependencies
npm run dev        # local dev server at http://localhost:3000
npm run lint       # TypeScript type-check (tsc --noEmit)
npm run build      # production build into dist/
npm run preview    # preview the built app locally
npm run clean      # remove dist/
```

## Coding Style & Naming Conventions
- TypeScript + ESM only; keep modules focused and small.
- Follow existing formatting: semicolons, single quotes in TS/TSX, 2-space indentation in CSS.
- Components: `PascalCase` file and export names (`DocumentView.tsx`).
- Utility/library files: `kebab-case` (`pdf-from-docx.ts`) or concise lowercase (`redact.ts`) as already used.
- Prefer explicit types for exported APIs (`Entity`, `Category`, `LoadedDoc`).

## Testing Guidelines
There is no dedicated test framework configured yet. Minimum validation before PR:

1. `npm run lint` passes.
2. Manual smoke test with PDF and DOCX upload.
3. Verify redaction export opens and redacted text is not selectable/searchable.

When adding automated tests later, place them near source as `*.test.ts` / `*.test.tsx`.

## Commit & Pull Request Guidelines
Git history is not available in this workspace snapshot, so use Conventional Commit style:

- `feat: add per-category confidence override`
- `fix: correct pdf bbox scaling on zoom`

PRs should include:
- clear summary + scope,
- validation steps (commands + manual checks),
- screenshots/GIFs for UI changes,
- linked issue/task when applicable.

## Security & Configuration Tips
- Keep processing client-side; do not introduce server upload paths for document content.
- Do not commit sample files containing real PII.
- Target Node 20+ and Chromium-class browsers for best WebGPU performance.
