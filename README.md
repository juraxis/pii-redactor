# Legal PII Redactor

On-device PII redaction for PDF and DOCX files, running entirely in your browser on WebGPU. Drop a document, the [`openai/privacy-filter`](https://huggingface.co/openai/privacy-filter) model identifies sensitive spans locally, and you export a flattened redacted PDF — the original text under the black bars is gone from the exported file, not just painted over.

Nothing is uploaded. The model is cached in your browser on first run and used instantly on subsequent loads.

## What it detects

Eight categories, all from the privacy-filter model card:

- Persons
- Addresses
- Emails
- Phone numbers
- URLs
- Dates
- Account numbers
- Secrets / credentials

Each category can be toggled on/off, and individual redactions can be un-redacted with a click.

## Run locally

Requires Node 20+ and a Chromium-based browser on desktop (for WebGPU — Chrome 113+ or Edge). WASM fallback kicks in automatically on browsers without WebGPU, at reduced speed.

```bash
npm install
npm run dev
```

Open http://localhost:3000. The first run downloads the quantized model (q4 for WebGPU, q8 for WASM) and caches it in IndexedDB.

## How redaction works

- **PDF in, PDF out.** Pages are rendered via `pdfjs-dist`, and each text item's bounding box is captured. Entity character spans from the model are mapped back to those boxes. On export, every page is flattened to a raster image, black rectangles are painted over the redaction boxes, and the result is assembled into a new PDF via `pdf-lib`. The output PDF contains only images — tools like `pdftotext` return nothing for the redacted regions.
- **DOCX in, PDF out.** `mammoth` converts the DOCX to HTML, preserving headings, tables, lists, and styling. Redactions are injected into the DOM. On export, `html2canvas` + `jsPDF` rasterize the redacted DOM into a paged PDF. Again, the output is image-based.
- **Paste text in, PDF out.** For quick demos, paste plain text; export works the same way.

## Project layout

```
src/
├── lib/
│   ├── model.ts                      # WebGPU-first pipeline loader + progress + WASM fallback
│   ├── redact.ts                     # inference, chunking, span merging, category mapping
│   ├── doc.ts                        # unified loaded-doc type
│   ├── categoryMeta.tsx              # 8-category icons + colors
│   ├── parsers/
│   │   ├── pdf.ts                    # pdfjs-dist → pages with canvas + per-token bboxes
│   │   └── docx.ts                   # mammoth + DOM char-range mapping + redaction injection
│   └── exporters/
│       ├── pdf-from-pdf.ts           # flatten + overlay export
│       └── pdf-from-docx.ts          # html2canvas + jsPDF export
└── components/
    ├── Redactor.tsx                  # state-machine container
    ├── Sidebar.tsx                   # action console, stats, category toggles, threshold
    ├── Uploader.tsx                  # drag/drop + paste-text
    ├── DocumentView.tsx              # PDF canvas / DOCX HTML / text preview with overlays
    ├── ModelStatus.tsx               # progress bar + WebGPU/WASM badge
    └── StatRow.tsx
```

## Notes on the output PDF

Because the exported PDF is image-based, text selection on the whole document is lost. This is deliberate — it's the only way to guarantee that redacted PII is not recoverable from the PDF content stream. This is the same approach Adobe Acrobat's "Sanitize" mode falls back to.

## Deploy

The app is a static site — no backend, no env vars. The HuggingFace transformers runtime fetches `openai/privacy-filter` from the HF CDN at first load and caches it in IndexedDB.

- **Render (free static site):** in the Render dashboard → **New → Blueprint** → connect this GitHub repo. `render.yaml` at the repo root is auto-detected; first deploy runs `npm ci && npm run build` and serves `dist/`. Pushes to `main` auto-deploy; PRs get preview URLs.
- **Any other static host:** `npm run build`, then upload the contents of `dist/` (Netlify, Vercel, Cloudflare Pages, S3 + CloudFront, etc.). Make sure the host serves `index.html` for unknown paths if you ever add client-side routes.

The WebGPU caveat above applies to the deployed site too — visitors on browsers without WebGPU fall back to WASM at reduced speed.

## License

Apache-2.0. See [LICENSE](./LICENSE).
