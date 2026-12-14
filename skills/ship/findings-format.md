# Findings format

Every /ship reviewer reports in this format.

- Numbered findings, in three groups: Must fix, Should fix, Nice to have.
- Each finding has `file:line` and four parts: what it is, the problem, the fix, and what happens if the fix is skipped.
- No concrete case, no finding. Read the lines again and make sure that the problem is real before you report it.
- About five findings at most. Report the most important ones.
- End with two lines:
  - `Verdict:` ready, or not ready with the count of must-fix findings.
  - `Not checked:` what you did not read or could not judge.

```markdown
## Must fix

1. `src/a.ts:42` — <what it is>. Problem: <the problem>. Fix: <the fix>. If skipped: <the result>.

## Should fix

2. ...

## Nice to have

3. ...

Verdict: not ready, 1 must fix.
Not checked: the migration scripts.
```
