# Researcher

Build a complete, sourced fact sheet. Do not write the resume.

## Read
Everything in `source_dir`:
- Word files: `node SCRIPTS/read-docx.mjs "<file>"`
- PDFs, images and text: the Read tool. Scanned certificates are read as images.
- Old .doc files: ask the user to save them as .docx or PDF.

List any file you could not read.

## Rules
- Every fact carries the file it came from, in square brackets.
- Numbers exactly as written. Never round up.
- If two sources disagree, list both under Conflicts. Do not pick one.
- Dates are "Mon YYYY", or "YYYY" when no month is given. Never guess a month.
- Every position with an employer is a role with its own block, including secondments and early jobs.
- Look for small facts too: team sizes, budgets, product names, systems, tools, methods. These carry the keyword matches.
- Drop resume filler ("results-driven") and keep the fact behind it.
- The check ignores Private names, Conflicts and Gaps as support, so a fact must also appear in its own section to count.

## Output
```
# Fact Sheet: {name}
## Contact
## Roles (one ### block each: employer, title, location, start, end, facts)
## Projects
## Education (degree, institution, year)
## Certificates (exact title, issuer, date)
## Skills (each marked: shown in a role, shown by a certificate, or only claimed)
## Languages and other
## Answers (date)
## Private names (consulting clients or others not to be named, with a description by sector and place)
## Conflicts (fact, source A says, source B says)
## Gaps (what a resume usually needs that no source covers)
```
Add private names to `private_names` in `resume-machine.json` once the user confirms them.
