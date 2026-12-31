# Contributing to Learn Atlas

Keep the framework useful to one-subject projects of many kinds. Start with the [authoring workflow](AGENTS.md). Use public, original fixtures in this repository. Keep answer banks, publisher files, student records, access tokens, private screenshots and personal backups out of GitHub and the Actions logs.

## Local preflight

Use a reviewed checkout. The locked wheels target Python 3.12 on Linux x86-64. Use Node 24 and an isolated virtual environment. On other architectures install the versions in `requirements.txt`, `quality.lock` and `browser.lock` from compatible wheels.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install --only-binary=:all: --require-hashes -r requirements.lock -r quality.lock -r browser.lock
npm ci --ignore-scripts --no-audit --no-fund
python -m playwright install chromium
ruff check --no-cache . lesson
ruff format --check --no-cache . lesson
npm run check
python -I -B tools/quality.py
python -B -m unittest discover -s tests -v
TZ=America/New_York node tests/progress.cjs
TZ=Asia/Shanghai node tests/progress.cjs
python -I -B tools/browser_check.py
git diff --check
```

`ruff format . lesson` and `npm run format` apply formatting to your local work. Validate your entire subject independently in its private environment. Rebuild test pages from reviewed sources and use fresh synthetic progress. Do not execute third-party proposal code. Only trusted maintainers should change review configuration and workflow pins.

## Describe the proposal

Use `type(scope): concrete change`, with a lowercase optional scope and at most 100 characters. Supported types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert` and `content`. English and Chinese descriptions work. A breaking change uses `!` before the title separator and a `Migration` section covering recovery.

Fill out the [template](.github/pull_request_template.md). Summarize intent, how you tested and what happened. Include desktop and narrow-screen observations for visible changes, or `N/A —` and a concrete reason. Check the privacy box only after inspecting the staged files. To draft locally, replace every example claim below with your own verified results.

```sh
title='fix(reader): preserve the focused paragraph on language change'
python -I -B tools/proposal.py --title "$title" \
  --summary 'Keep the active paragraph visible when the translation wraps onto another line.' \
  --verified 'The browser test returned to the same section after switching language twice.' \
  --visual 'At 1360px and 390px the section remained below the header.' \
  --reviewed --out ../proposal.md
python -I -B tools/quality.py --staged --base origin/main --title "$title" --body-file ../proposal.md
```

The draft command does not send a PR. The comparison includes earlier commits on the branch. `--staged` checks the proposed index, leaving unrelated working changes out.

## What the action verifies

The stable job is **Learn Atlas quality**. It responds to proposal edits, new commits, reopened proposals, draft state changes, merge groups and pushes to main. It uses pinned official actions and read-only repository contents. One check run per ref supersedes obsolete runs.

The trusted base tools inspect a bounded Git tree as data, including the proposed merge parents. They check titles and sections, private material, syntax, formatting, public package inventory, deterministic round trips, curriculum and source IDs, bilingual block alignment, objective grading, templates and the four example configurations. The browser suite covers the four full paths at 1360, 820, 390 and 320 pixels and checks every legal combination of seven module switches at 320 pixels. The job summary lists public lesson, term, question, passage and resource changes. Local `lesson diff before.lesson after.lesson --json` provides a fuller per-item report. Read private diffs locally only.

A proposal's JavaScript, Python, package scripts and workflows must be reviewed as code. The review job exercises behavior with the checked-out trusted revision. A trusted main push exercises the integrated code. When an incompatible validator change is needed, land a backward-compatible reader first, then update the examples and remove obsolete behavior in a follow-up after migration. Changes to workflow files merit independent human inspection. A passing check is evidence about the covered cases. Branch rules and merge authority are separate repository settings.

If a check fails, read the first failure in the summary. Correct the draft, rerun the matching local command and update the proposal. Do not skip checks, add secrets to workflows, alter history or publish private content to reproduce an issue.
