# Vendored PDF.js for local text extraction

Source: [Mozilla PDF.js v6.5.438](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438), published as [pdfjs-dist@6.5.438](https://registry.npmjs.org/pdfjs-dist/6.5.438). Apache 2.0; the original license and original file headers are retained.

The exact [npm tarball](https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz) was checked against its registry integrity:
`sha512-vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA==`. The two JS files have .js extensions for the local asset server; their bytes are unchanged.

| Registry tar entry | Vendored file | SHA-256 |
| --- | --- | --- |
| `package/build/pdf.min.mjs` | `pdf.min.js` | `3a88402882cfa3e7e72c2c9b5149f52f0f88baf1c5b62aa11a41abdbc2072440` |
| `package/build/pdf.worker.min.mjs` | `pdf.worker.min.js` | `1e64c8240e54735ec5913b37acd5134747799cb8c6bb3777c70adbc01232d2aa` |
| `package/LICENSE` | `LICENSE` | `0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594` |

No viewer, PDF scripting sandbox, native binaries, build/install scripts, external fonts or auxiliary assets are included. The caller only accepts user-selected bytes. It normally asks a fresh dedicated browser worker for page text, never for annotations, forms, scripts or embedded files. If a PDF has no selectable text, an explicitly approved local Windows OCR session may render at most the first four pages to bounded grayscale rasters (maximum 1600×1600 each). Only rasters are given to the Windows text recognizer on the device; there is no OCR service or upload. The local worker script is served with a separate CSP that denies connections. The worker is finally terminated even if parsing stalls. Limits are 5 MiB, 40 pages, 64 KiB extracted UTF-8 text and 12 seconds.

Only the recovered text is placed in the normal attachment draft when the user requests it. No original PDF is sent or retained for the V2 path; only normal user-triggered Send can send the text. Encrypted/password-protected files are not supported. Scanned PDFs require the locally installed English (en-US) Windows OCR recognizer and native-app confirmation. There is no Persian OCR in this path. Mixed scanned/selectable PDFs share only the selectable text. Partial coverage is labeled; if OCR returns no text, the original is not attached. The OCR path has a separate 45-second bound; each recognizer call has a 9-second timeout.

Verification: `node --test test/pdf-text.test.mjs`; on Windows with Edge, `node test/pdf-text-browser.mjs`. On Windows, run the real image-only OCR fixture with `$env:PAASTACODE_WIN_OCR_TEST='1'; node test/pdf-text-browser.mjs`. Reassess upstream [security advisories](https://github.com/mozilla/pdf.js/security/advisories) before changing this pin; verify archive integrity, copy only the three known entries, record new hashes, then rerun the tests. Do not copy the full package into this directory.
