# Ticket format

/grill and /plan write tickets in this format. /ship reads only the ticket and its `Spec`, so together they must hold everything that /ship needs.

## Title

An outcome for a user or an operator, not a task. For example: "The Equifax client secret rotates before it expires, so Equifax pulls never lock out".

## Description

The Linear issue template "Outcome and why":

```markdown
<A short statement of the change.>

## Why

<The problem, who it affects, and why it matters.>

+++ Agent notes

<Detail that only an agent needs.>

+++
```

A missing reason is flagged as missing, never invented. The `+++` lines make a collapsed section in Linear. The Linear editor shortcut for it is `>>>`.

## `Spec` document

A Linear document titled `Spec`, attached to the issue, with these sections:

| Section      | Content                                                                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Outcome      | What changes, and "We know it works when" with checks that a person can observe                                                                                    |
| Scope        | In, Out, and the user journeys touched                                                                                                                             |
| Design       | Data flow, modules, routes, errors, infrastructure, docs to update, and the Mermaid diagrams                                                                       |
| Decisions    | ADRs and decisions that the spec relies on, cited by name                                                                                                          |
| Cases        | Given/When/Then test cases, grouped by area, each with its test level (unit, integration, or Playwright)                                                           |
| Assumptions  | Two-way doors, which the user can veto                                                                                                                             |
| Review focus | Optional. The extra reviewers that /ship must run, with the reason, for example "performance: this query runs on every chat message". QA and the architect set it. |
| Agent notes  | In a collapsed section: API details, code patterns to follow, and traps                                                                                            |

/grill writes Outcome, Scope, Design, Decisions, and Assumptions. /plan adds Cases, Review focus, and Agent notes.

### Diagrams

The Design section has Mermaid diagrams, which Linear renders:

| Diagram                        | Mermaid type      | When                                                 |
| ------------------------------ | ----------------- | ---------------------------------------------------- |
| Architecture, before and after | `flowchart`       | Always                                               |
| Request or user flow           | `sequenceDiagram` | If the change crosses more than one service or layer |
| States                         | `stateDiagram-v2` | If something has a status that changes               |
| Data                           | `erDiagram`       | If the change alters stored data                     |

## `Decisions` document

A Linear document titled `Decisions`, attached to the issue. A split ticket cites the original issue's `Decisions` document, and has none of its own until a new decision is made on it. The format:

```markdown
## Product decisions

## Technical decisions

## Open questions

## Decision log
```

- Product decisions and Technical decisions: the decisions that stand now, one line each: `**<decision>** — <why in a few words>. (<YYYY-MM-DD>)`. A decision that replaces an earlier one replaces its line. The log keeps the old one.
- Open questions: each marked Product or Technical, one-way or two-way door, with who must answer.
- Decision log: one entry per round of discussion, oldest first:

  ```markdown
  ### 2026-12-01 — <topic> · <source>

  <Two to four sentences: who took part, the positions, and where it landed.>

  - **Product — <decision>.** <Why>. Rejected: <alternatives>. Decided by <person>.
  - **Technical — <decision>.** <Why>. Decided by <person>.
  ```

Edit it with a patch, never by sending the whole document again, because other people edit it too. Read it first, and take the patch anchors from what Linear returns: Linear stores `-` bullets as `*`.

## Placement in Linear

| Linear concept   | Rule                                                                                                                          |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Team             | `linearTeam` from `.shokunin.json`                                                                                            |
| Project          | /grill suggests an existing project, or none for small work. The user can veto. A new project only for work of several weeks. |
| Milestone        | If the project has milestones, /grill suggests one                                                                            |
| Cycle            | Never set or changed                                                                                                          |
| Labels, priority | /plan copies them from the original issue. Shokunin adds no labels of its own.                                                |
