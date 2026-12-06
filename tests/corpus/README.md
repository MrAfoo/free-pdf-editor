# Test corpus

Synthetic PDFs (no private data). Each targets a known weak spot of the editor.

| File | What it tests | Expected behavior |
|---|---|---|
| scanned-image-only.pdf | image-only page, slight skew, noise | loads; zero text blocks; future OCR target |
| form-acroform.pdf | AcroForm: 3 text fields (1 multiline), checkbox, radio group (3), dropdown | fills, saves as an editable form, and flattens to page content |
| encrypted-password-corpus123.pdf | AES-256 encrypted | **password: corpus123**. Opens only with password (P19). Before P19: clean "password required" error, never a crash |
| broken-truncated.pdf | valid PDF cut at ~55% | clean error before repair (P20); recoverable by qpdf |
| multi-column-paper.pdf | two-column layout, 2 pages | text blocks must not merge across columns |
| urdu-arabic-rtl.pdf | shaped Urdu + Arabic, mixed Latin/RTL line | loads and renders; editing RTL text is out of scope until later |
| long-120pages-bookmarks.pdf | 120 pages, 2-level outline, URI link, internal link, pages 3 and 7 rotated 90 | outline (P05), links (P26), rotation handling, performance |

Notes
- The corpus runner should treat encrypted-password-corpus123.pdf and broken-truncated.pdf as expected-failure files until P19/P20 land, and assert they fail cleanly (typed error, no exception escaping).
- Urdu sample only uses letters available in DejaVu Sans (no ہ or ے). Add a real Urdu PDF later for authentic coverage.
- Generated with reportlab + pikepdf. Safe to regenerate.
