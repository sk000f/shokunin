# 職人 shokunin

Shokunin (職人) is the Japanese word for an artisan: a person who takes pride in how they do their work, and refines their process with each piece.

This repo is a Claude Code plugin that takes a piece of work from an idea to a pull request. It has three skills, a set of agents, and hooks that enforce the rules. You install it once, and it works in each repo. A repo needs no settings file: shokunin finds what it needs in the repo, in git, and in Linear.

The full design is in [docs/design.md](docs/design.md).

## The flow

```
/shokunin:grill <idea or issue>   you + Claude, interactive   -> Spec and Decisions in Linear
   you approve the spec
/shokunin:plan <issue>            researcher, then PM +       -> ticket content, plus one ticket per later slice
                                  architect + QA
/shokunin:ship <ticket>           build, review, fix, PR      -> one PR off main
   you merge
```

You start each step. Agents never merge.

- `/shokunin:grill` turns an idea or a Linear issue into a `Spec` that you approve. It asks you numbered questions about one-way doors only. A one-way door is a decision that is costly to undo. It records each decision in the issue's `Decisions` document while you talk. It also proposes the slices, and you approve them with the `Spec`. A slice is a thin piece of the feature that a person can see after it merges on its own.
- `/shokunin:plan` turns the approved `Spec` into ticket content. A PM agent, an architect agent, and a QA agent each make a proposal, object to the other two, and merge the result. Slice 1 stays on your issue. If you approved more slices, each later slice becomes a new ticket. If the agents want to change the slices, `/shokunin:plan` asks you first.
- `/shokunin:ship` takes one ticket to an open PR, unattended. It builds with TDD in its own git worktree and runs the repo's gates. Then it runs five fresh-context reviewers, fixes their findings, opens the PR, and waits for CI. If it cannot continue, it asks its question on the Linear ticket and ends.

## Requirements

- Claude Code.
- Node.js 24 or later. The hook scripts are TypeScript that Node runs directly, with no build step.
- pnpm.
- The GitHub CLI, `gh`, logged in to your GitHub account.
- A Linear MCP server named `linear-server`. The agents name its tools, for example `mcp__linear-server__get_issue`.
- The Linear GitHub integration, so that a branch name links a PR to its ticket, and a merge closes the ticket.

## Install

The plugin holds the skills, the agents, the guard, and the Stop hook.

Claude Code installs a plugin at one of three scopes:

| Scope     | Who gets it                       | Where Claude Code records it                     |
| --------- | --------------------------------- | ------------------------------------------------ |
| `user`    | You, in every project             | `~/.claude/settings.json`                        |
| `project` | Everyone who works in the project | The project's `.claude/settings.json`, committed |
| `local`   | You, in one project only          | The project's `.claude/settings.local.json`      |

The guard and the Stop hook act only in a worktree where `/ship` runs, so a user-scope install does not change your other sessions.

### Install for yourself

1. Clone this repo, for example to `~/src/shokunin`.
2. Install the dependencies in the clone:

   ```sh
   pnpm install
   ```

3. Add the clone as a plugin marketplace, and install the plugin from it:

   ```sh
   claude plugin marketplace add ~/src/shokunin
   claude plugin install shokunin@shokunin
   ```

### Install for a team, in one project

Use GitHub as the marketplace, so that the project's settings hold no path from your machine.

1. In the project, add the marketplace and the plugin at project scope:

   ```sh
   claude plugin marketplace add sk000f/shokunin --scope project
   claude plugin install shokunin@shokunin --scope project
   ```

2. Commit the project's `.claude/settings.json`. The commands add these keys to it:

   ```json
   {
     "extraKnownMarketplaces": {
       "shokunin": { "source": { "source": "github", "repo": "sk000f/shokunin" } }
     },
     "enabledPlugins": { "shokunin@shokunin": true }
   }
   ```

3. When a teammate trusts the project folder, Claude Code asks them to install the marketplace and the plugin.

Do not add a local folder as a marketplace at project scope. Claude Code records its absolute path, which works only on your machine.

### Install for yourself, in one project only

Use the local scope. Claude Code records it in `.claude/settings.local.json`, which git does not track:

```sh
claude plugin marketplace add sk000f/shokunin --scope local
claude plugin install shokunin@shokunin --scope local
```

### Install on another machine

Use GitHub as the marketplace. You do not need a clone:

```sh
claude plugin marketplace add sk000f/shokunin
claude plugin install shokunin@shokunin
```

### Dependencies of a GitHub install

A plugin from GitHub has no `node_modules`, and the hook scripts need them. At the start of the first session, a SessionStart hook runs `pnpm install --prod` in the plugin's installed folder. This needs pnpm and a network connection. If the install fails, Claude Code shows the error, and the hooks cannot run until you run `pnpm install --prod` in the folder that the error names.

### Update

If the marketplace is GitHub, update the marketplace, then the plugin:

```sh
claude plugin marketplace update shokunin
claude plugin update shokunin@shokunin
```

If `version` in `.claude-plugin/plugin.json` increases, `claude plugin update` installs a new copy. Otherwise it does nothing.

If the marketplace is your clone, the installed plugin is a copy of the clone. When the clone changes, the installed copy does not change.

1. Pull the clone, and run `pnpm install` in it.
2. Install the plugin again:

   ```sh
   claude plugin uninstall shokunin@shokunin
   claude plugin install shokunin@shokunin
   ```

If you increase `version` in `.claude-plugin/plugin.json`, `claude plugin update shokunin@shokunin` also works.

## Set up a repo

A repo needs no settings file. Shokunin finds each fact that it needs:

| Fact                | Where shokunin finds it                                                                             |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| The Linear team     | The ticket's team. For a new idea, `/grill` matches the issue keys in the branch names and commits. |
| The base branch     | The branch that `origin/HEAD` points at, or `main`                                                  |
| The gate            | The `check:agent` script in `package.json`, or else the `check` script                              |
| The package manager | The `packageManager` field in `package.json`, or else the lockfile                                  |
| The worktree setup  | The `.env` files that git ignores, copied from the main clone, then an install from the lockfile    |
| Any more setup      | The repo's `AGENTS.md` or `README.md`, for example a code generation step                           |
| The file-size limit | 1,000 lines                                                                                         |

The repo must have a `check:agent` or `check` script. Without one, `/ship` is blocked and asks for it on the ticket.

### A gate command for agents

One gate command made for agents works best, for example a `check:agent` script. It runs in this order:

1. It fixes what it can: format, and lint with autofix.
2. It runs typecheck and tests only on the packages that the change affects, for example `pnpm turbo run lint typecheck test --filter='...[origin/main]'`.
3. It reports only new dead code, for example with `knip`.

After the gate, `/ship` also runs a file-size check. If the branch pushes a file past 1,000 lines, or grows a file that is already past it, the check fails. It skips lockfiles, binary files, and files that `.gitattributes` marks as `linguist-generated` or `-diff`.

### Repo skills that shokunin uses if they exist

| Skill     | Job                                                                  | Without it                                                 |
| --------- | -------------------------------------------------------------------- | ---------------------------------------------------------- |
| `stack`   | Starts the services that the app needs in a worktree, and stops them | `/ship` writes e2e tests, CI runs them, and the PR says so |
| `context` | Prints the domain docs for one area of the code                      | The `researcher` agent reads the docs itself               |

The `researcher` finds the context skill by its `description`, so the skill can have any name, for example `domain-context`.

### Rules and knowledge

Shokunin holds the process only. Your preferences live in the files that every agent reads:

| What                                        | Where                          |
| ------------------------------------------- | ------------------------------ |
| Personal taste across all repos             | Your global `CLAUDE.md`        |
| Rules for one repo                          | The repo's `AGENTS.md`         |
| Architecture decisions that bind a codebase | ADRs in the repo's `docs/adr/` |
| Rules that must never break                 | Lint rules, tests, or hooks    |

## Use

### Grill an idea

```sh
claude "/shokunin:grill Users can reset their password by email"
```

You can also give a Linear issue key instead of an idea. Answer the numbered questions. "Yes" accepts the recommended answer. When you approve the `Spec`, the skill ends.

### Plan the work

```sh
claude "/shokunin:plan ENG-123"
```

The skill tells you which tickets are ready, and the command to ship each one.

### Ship a ticket

```sh
claude "/shokunin:ship ENG-123"
```

You can also start `/shokunin:ship ENG-123` in a new session of the Claude desktop app. You can keep working in the main clone while `/ship` runs. Run one `/ship` at a time, because parallel runs can share local databases and ports.

`/ship` makes its own worktree. If the session already runs in a worktree, for example one that the desktop app made, `/ship` uses it. If not, it uses the `EnterWorktree` tool, which makes a worktree in `.claude/worktrees/` inside the repo. Then `/ship` puts the worktree on the ticket's git branch name from Linear, copies the ignored `.env` files, and installs the dependencies.

- If `/ship` is blocked, it posts its question on the Linear ticket. Answer it there. If the `Spec` needs a change, update it. Then run `/shokunin:ship ENG-123` again. It finds the worktree of the ticket's branch and continues there.
- If CI still fails after two fix rounds, `/ship` leaves a note on the PR. To continue later, run `claude --from-pr <number>`, then run `/shokunin:ship` again.
- The worktree stays until you remove it, so that `claude --from-pr` can find it. Remove it after its PR is merged.

`/ship` does not change the ticket's status. Linear's Git automations do that: an open PR moves the ticket to "In Review", and a merge moves it to "Done".

### Before the first unattended run

Make sure that your global `CLAUDE.md` does not tell agents to stop and ask during a `/ship` run. Rules such as "Ask before assuming requirements" make an unattended run wait for a person. In a shokunin run, the approved `Spec` and the `Decisions` take the place of that discussion.

## What the hooks enforce

### Guard

While `/ship` runs in a worktree, a PreToolUse hook reads each shell command before it runs. It blocks:

- `git commit --no-verify`, and the other ways to skip the pre-commit hook, for example `git -c core.hooksPath=...` or `HUSKY=0`.
- `gh pr merge`, and merges through `gh api`.
- A push to the base branch.
- A force push, including `--force-with-lease` and a `+` refspec.

The guard looks inside chained commands, subshells, command substitutions, `bash -c`, and git and gh aliases. If it cannot read a command, for example `eval` or a branch name in a variable, it blocks the command and says why. The guard catches agent mistakes. It is not a sandbox: a script file that the agent writes and then runs can still do these things.

### Stop hook

While `/ship` runs, the Stop hook checks the finish line before the agent stops:

- The working tree is clean, and the branch is pushed.
- A PR exists for the branch.
- The last gate run passed, on the code that is committed.
- The CI checks on the PR passed. Two cases are exceptions: `/ship` reached its limit of two fix rounds and left a note on the PR, or the repo runs no CI for the PR.

If a check fails, the hook sends the agent back once, with the list of problems. When the finish line is reached, the run ends, and the hook no longer acts in that worktree. A blocked run needs only a clean, pushed branch.

### Worktree setup

`/ship` runs `scripts/prepare-worktree.ts` at its start. It puts the worktree on the ticket branch, off the latest `origin/<base branch>`. The new branch does not track the base branch, so a bare `git push` cannot reach it. If the branch already exists on origin, the worktree continues it. If the branch has no commits of its own, the script moves it. If the branch has commits of its own, the script does not move it. Then it copies the ignored `.env` files and installs the dependencies, once for each worktree.

## Develop shokunin

```sh
pnpm install
pnpm check
```

`pnpm check` runs Prettier, ESLint, the TypeScript compiler, and the Vitest tests. The tests run the hook scripts against temporary git repos.

| Path               | Content                                                           |
| ------------------ | ----------------------------------------------------------------- |
| `.claude-plugin/`  | The plugin manifest, and a marketplace file for a local install   |
| `skills/grill/`    | The `/grill` skill                                                |
| `skills/plan/`     | The `/plan` skill, and the ticket format that `/grill` also reads |
| `skills/ship/`     | The `/ship` skill, the findings format, and the PR body template  |
| `agents/`          | One file per agent, with its tools and model                      |
| `hooks/hooks.json` | The guard, the Stop hook, and the dependency install              |
| `scripts/`         | The hook scripts, the gate runner, and the worktree setup         |

## License

MIT. See [LICENSE](LICENSE).
