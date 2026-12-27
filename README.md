# Resume Machine

Turns a folder of career documents into a Word resume that applicant tracking systems (ATS) can read, for one target job. It uses only facts your documents support, and it checks its own work.

You get:
- a Word resume, with one column, real headings and real bullets
- a LinkedIn pack (headline, About, experience, skills)
- a plain-text version for job portals
- notes: what was checked, what was cut, and which skills the job wants that your files do not show

There are two ways to use it.

| | Best for | Needs |
|---|---|---|
| **Claude Code skill** | Anyone who already uses Claude Code | Claude Code, Node 20 or later |
| **Web app** (`web-app/`) | Hosting it for yourself or a small group | A free Cloudflare account |

## Install the skill
In Claude Code:
```
/plugin marketplace add ahmedginawi-pixel/resume-machine
/plugin install resume-machine@resume-machine
```
Then, in a folder that holds your resumes, certificates and degrees:
```
/resume-machine:resume-machine Senior Business Analyst
```
Paste the full job advert after the command for a closer match. The first run asks where your documents are and what must never appear. After writing your facts down once, it reuses them for the next job.

## How it works
1. **Researcher:** reads every document and writes a fact sheet, each fact with its source.
2. **Job match:** lists the terms a recruiter would search for, and marks which ones your facts support.
3. **Questions:** asks once about conflicts, missing dates and skills you may have.
4. **Writer:** writes the resume from the fact sheet, never from imagination.
5. **Check:** code, not AI. It reads the finished Word file back and compares it with the source, field by field. It flags numbers, names and skills that are not in your facts, stock phrases, jobs a parser would miss, and pages over the limit.

See `examples/sample/` for an invented person's fact sheet, keywords and resume.

## Settings
Optional, in `resume-machine.json` in your folder. Copy `resume-machine.example.json`.

| Setting | What it does |
|---|---|
| `source_dir`, `output_dir` | Where your documents are, and where kits go |
| `voice_sample` | A file you wrote yourself, so the resume sounds like you |
| `paper` | `auto`, `letter` or `a4`. Auto uses US Letter for US and Canadian addresses |
| `max_pages` | Page limit, 2 by default |
| `never_claim` | Terms that must never appear, such as a certificate you do not hold |
| `private_names` | Clients to describe but not name |
| `allow_years_count` | Set to `false` to block lines such as "20 years of experience" |
| `colors` | Heading and rule colours, as hex |

## Use the scripts without AI
```
node skills/resume-machine/scripts/build.mjs <kit folder>
node skills/resume-machine/scripts/check.mjs <kit folder> --facts <fact-sheet.md>
node web-app/tools/ats-check.mjs <any resume.docx> [keywords.txt]
```
The last one checks any Word resume, including one you wrote yourself.

**Page count.** The check counts real pages if it finds Microsoft Word on a Mac, or LibreOffice, plus a PDF reader (`pip install pymupdf`, `pip install pypdf`, or `pdftotext`). Otherwise it estimates from letter widths and says so.

## Limits
- Every employer's system differs. A pass here means the file is clean and readable. It does not promise a pass anywhere else.
- The check matches words, not meaning. Read your resume before you send it.
- The phrase checks and OCR are for English.
- Tested on macOS. The LibreOffice route and Windows are not tested yet.
- The web app has been tested locally with a stand-in model. It has not yet been run with its production model on Cloudflare.

## Privacy
The skill keeps your files in your folder. Claude Code sends what it reads to Anthropic to do the work, under your own account and settings. The web app opens files in the browser and sends their text to Cloudflare's AI service. Never commit your documents, fact sheets or finished resumes to a public repository.

## Contributing
`npm test` runs everything and needs no install. Please use invented people in tests and examples.

## Licence
MIT, © 2026 Ahmed Ginawi Nassar. Third-party parts are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
