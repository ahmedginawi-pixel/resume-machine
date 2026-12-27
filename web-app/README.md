# Resume Writing Machine (web app)

Pick a folder, optionally add a target job, answer what is missing, get a Word resume. Protected by a passcode, no paid AI key needed.

## How it runs
| Step | Where | What |
|---|---|---|
| Files | browser | Reads PDF, .docx, text and images. Scans go through OCR on the device. Originals are never uploaded. |
| Researcher | Workers AI | Fact sheet, each fact tagged with its source file |
| Job match | Workers AI | Recruiter keywords, and which ones the files support |
| Questions | browser | Contact check, missing dates, conflicts, unsupported "must" keywords |
| Writer | Workers AI | Draft that points to facts by ID. Titles, employers and dates are printed from the fact sheet, not by the AI. |
| Editor | code + Workers AI | Code flags numbers, names and skills that are not in the files, AI rewrites, code removes whatever still fails |
| ATS check | browser | Builds the .docx, opens it again, rebuilds the candidate record and compares |

Output, inside the chosen folder: `outputs/resume-machine/YYYY-MM-DD-{topic}/` with the .docx, ats-resume.md, linkedin.md, plain-text.md, notes.md, fact-sheet.md. `outputs/resume-machine/profile.json` keeps the fact sheet and answers so the next job skips the reading step.
Chrome and Edge on a computer save into the folder. Safari, Firefox and phones download a zip.

## Deploy
```
npm install && npm run vendor
npx wrangler login
npx wrangler secret put PASSCODE     # 10 characters or more
npx wrangler deploy
```
Change the passcode with `secret put` again. That also signs everyone out.

## Work on it
- `npm install && npm run vendor` after a fresh copy (public/vendor is generated)
- `npm test`
- `npm run local`: http://localhost:8799, passcode `local-testing`, replies from the Claude CLI instead of Workers AI
- `node tools/ats-check.mjs file.docx [keywords.txt]`: ATS check on any Word file
- The Claude Code skill in ../skills shares ats.js, editor.js, facts.js and resume.js. After changing one, run `npm test` in the parent folder.
- Agent briefs: src/prompts.js. Banned words: public/js/editor.js.

## Limits
- Tested locally with a stand-in model. Not yet run with the production model, so check the writing on a real case first.
- Everyone with the passcode shares one daily AI allowance and trusts you with their data. Keep the link to people you know.
- Workers AI free plan: 10,000 neurons a day for the whole app, reset 00:00 UTC. On the free plan it stops at the limit, it does not bill.
- OCR is English only. Old .doc files must be saved as .docx or PDF.
- The page count is an estimate from Calibri letter widths.
