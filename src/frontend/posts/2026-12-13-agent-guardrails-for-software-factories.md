---
title: Agent Guardrails for Software Factories
subtitle: Keeping code healthy when writing it is no longer the bottleneck
meta:
  How do you keep a codebase healthy when agents run it autonomously? I explore Vulture
  and Knip for dead code, Slopo for duplicated logic, and our tool rulecast for project
  conventions in human-on-the-loop software factories.
tags: agentic coding, software engineering, software factories, python, typescript
---

> Draft — not yet published.

In my <router-link to="/posts/2026-06-02-agentic-coding-v3-pi">post about my Pi
setup</router-link>, I covered how I work with coding agents. But what happens when I'm
no longer reviewing their changes at all? If agents run the application autonomously,
how do we stop them from making the codebase worse while successfully completing every
individual task?

A feature can work, its tests can pass, and the implementation can still leave behind an
unused abstraction, a second version of an existing helper, or an unnecessary
dependency. None of those necessarily breaks today's build. They just make tomorrow's
change harder. In an autonomous factory, these changes can accumulate without anyone
noticing.

That's the angle I want to take on agent guardrails: not another instruction to "write
clean code", but checks that catch specific problems while there's still a small change
to fix.

### What I mean by a software factory

By _software factory_, I mean a codebase or application run fully and autonomously by
agents. Agents implement changes, review each other's work, resolve findings, merge and
operate the application within their assigned authority.

That's _human-on-the-loop_ (HOTL), rather than _human-in-the-loop_ (HITL). Humans can
monitor, change objectives and policies, pause the factory, or intervene. But they're
not a required step in its review process. If every change waits for me to check the
diff, I've built an assistant workflow, not an autonomous factory.

A report telling me what to look at next isn't enough. The factory needs to interpret
findings, fix problems and verify the result without my approval. If it can't establish
that a change is acceptable, it needs to withhold that change.

### The boring checks are still the foundation

I'd start with [Ruff](https://docs.astral.sh/ruff/) for Python linting and formatting,
or [ESLint](https://eslint.org/) plus the project's formatter for JavaScript and
TypeScript. Then a type checker: [ty](https://docs.astral.sh/ty/),
[Pyright](https://microsoft.github.io/pyright/) or [mypy](https://mypy.readthedocs.io/)
for Python, and TypeScript's compiler for TypeScript. Vue projects generally need
`vue-tsc` to check their components too.

For a Python project with Ruff and ty installed:

```bash
ruff check .
ruff format --check .
ty check
```

Add tests that check required behaviour, not just the implementation the agent wrote.
These checks complement each other: formatting isn't type checking, and type checking
isn't testing.

But even a properly configured set leaves two gaps I'm particularly interested in: code
that shouldn't exist any more, and code that already exists somewhere else.

### Vulture and Knip: should this code still exist?

Agents are very good at adding things. Removing things requires a broader view: which
callers disappeared, which dependency belonged to the old implementation, and which
"useful general abstraction" never acquired a second user.

For Python, [Vulture](https://github.com/jendrikseipp/vulture) looks for unused code
using static analysis. For a typical `src/` layout, an exploratory run might be:

```bash
vulture src --min-confidence 60 --sort-by-size
```

The threshold matters. Vulture assigns ordinary functions and classes a confidence of
60%, so `--min-confidence 100` will miss that category. These numbers aren't calibrated
probabilities; they're categories used by the tool.

Python makes this difficult. A function registered through a decorator or called
dynamically can look unused. Vulture tracks defined and used names rather than modelling
all runtime execution, so it can miss dead code as well as report live code.

I'd treat its findings as an inventory for an analysis agent, not a deletion queue. A
reviewer agent should check entry points and evidence of implicit use before accepting a
narrow whitelist. Generating a whitelist of the entire report would make the check
quiet, but not useful.

Scan scope matters too: including tests can make a helper look used when only its own
tests call it. Excluding them can flag legitimate test utilities. Know which question
the scan answers before turning it into a gate.

For JavaScript and TypeScript, [Knip](https://knip.dev/) reports unused files, exports
and dependencies. With Knip installed locally:

```bash
npx knip
```

That project-wide view complements ESLint's unused-variable checks. If an agent replaces
a library but forgets to remove the dependency, Knip can flag the leftover package. If a
refactor disconnects a module, it can flag the file.

Configure the entry points and appropriate framework plugins first. A CI script or
dynamically loaded module can be live without an ordinary import path from the main
application. Public library exports also need different treatment from internal ones.

In both languages, I'd start with automated triage and make well-understood categories
blocking. Unresolved entry-point questions should hold the affected cleanup, not invite
a guess. The goal is less unnecessary code, not just a smaller report.

### Slopo: haven't we written this before?

Dead-code detection asks whether something is used. Duplication detection asks whether
it needed to be written in the first place.

An agent searches around its task, misses an existing solution, and writes a reasonable
new one. Elsewhere, under a different name, there's already a reasonable old one. Both
pass their tests. Now a bug fix has two places to go.

[Slopo](https://slopo.dev/) targets non-exact code duplication using embeddings. It
looks for similar logic despite different names or structure, rather than only copied
text. It also prioritises similarity between code sitting far apart in the codebase.

To make this easier to use, we've also added
[slopo-pre-commit](https://github.com/syv-ai/slopo-pre-commit). It packages Slopo as a
reusable pre-commit hook, installing its dependencies in an isolated environment and
running indexing, embedding and whole-source-tree analysis together. There's no separate
`slopo.conf.yaml` to maintain: configure the embedding service through `--embedding` in
`.pre-commit-config.yaml`. The project doesn't need Slopo or uv installed; the hook
requires Python 3.12 or later.

By default it scans the repository, excluding common tooling, vendor and generated
directories. It doesn't automatically follow `.gitignore`, so use `--source-dir` and
`--exclude` to narrow the scan where needed. Existing Slopo configs remain supported for
advanced settings.

For example, with the local Jina embedding server from the hook's setup guide running on
port 8080, add this to `.pre-commit-config.yaml`:

```yaml
repos:
  - repo: https://github.com/syv-ai/slopo-pre-commit
    rev: v0.9.1
    hooks:
      - id: slopo
        args:
          - --embedding
          - http://localhost:8080/v1
          - jina-code-embeddings-0.5b
          - "896"
```

Then run `pre-commit install` and `pre-commit run slopo --all-files`. The model name and
896 embedding dimensions must match the running server. Add `.slopo/` and
`.slopo-check-*/` to `.gitignore` for the hook's local caches.

The hook fails on unignored duplicates, failed analysis stages or unavailable embedding
providers. That gives the factory a concrete check to act on, without relying on an
agent remembering to run each Slopo command.

Similarity isn't proof of equivalence. Two parsers might deliberately accept different
formats. Two small functions might be simpler than a shared abstraction with six Boolean
arguments. A reviewer agent needs to inspect the implementations and callers, then
record a decision: reuse, consolidate, or keep separate for an evidenced reason.

The hook blocks on unignored findings; the reviewer agent still needs to decide whether
to consolidate or record a narrow, evidenced exception in `slopo.ignore.txt` (or a file
selected with `--ignore-file`). Resolving the finding and rerunning the hook lets the
change continue. The hook supplies the check, not the judgement about whether two
implementations should become one.

One setup consideration: API-backed embeddings send selected code to the provider. Our
hook supports local embeddings and ordered provider fallbacks, but configuring a remote
fallback permits that transfer if the local service is unavailable. For private
repositories, choose deliberately; local-only means listing only local providers.

### Rulecast: the rules specific to this project

Then there are the conventions no general-purpose linter knows about. Services must
raise domain exceptions, not HTTP exceptions. Generated clients must only change through
their generator. External calls must use the project's shared client.

I can put these in `AGENTS.md`, but I don't want the factory's reliability to depend on
an agent remembering a paragraph it read forty tool calls ago.

That's why we built [rulecast](https://github.com/syv-ai/rulecast). Rules select files,
run a detector, and return a finding together with relevant documentation. The agent
gets the correction when it needs it, rather than another large document to absorb
before starting.

Detectors include regexes, structural patterns through ast-grep, path rules, linters,
external commands and existing hooks. There's also an opt-in LLM detector for
conventions that are harder to express mechanically.

For example, in `.rulecast-config.yaml`:

```yaml
repos:
  - repo: local
    rules:
      - id: backend/no-httpexception
        name: Services raise domain exceptions
        files: '^app/services/.*\.py$'
        detect:
          regex:
            pattern: 'raise\s+HTTPException\s*\('
        message: Raise a domain exception; map it in the HTTP layer.
        context:
          - "@conventions/backend.md#errors"
```

The referenced document explains the intended replacement. This regex catches the direct
spelling, not aliases or qualified calls. For stronger coverage I'd use a structural
detector and test allowed and forbidden examples with `rulecast test`.

We keep project rules separate from the agent harness: harness integrations deliver
findings during work, while Git hooks and CI check the same rules at their respective
boundaries. Switching harnesses shouldn't mean rewriting the conventions. Each
integration still needs to be installed and verified.

That's my "almost everything else": project-specific feedback, not universal
correctness. I'd prefer mechanical checks wherever possible. Model-based judgements need
evaluation and a budget; they shouldn't silently acquire the authority of a compiler
error.

### Keeping the factory maintainable

Ruff/ESLint and type checkers provide the foundation. Vulture/Knip help find code that's
no longer needed, Slopo flags logic we may have written twice, and rulecast brings our
project conventions into the agent's feedback loop. Together, they make code health
something the factory can act on, rather than something a human has to check after every
change.

That's what matters to me about HOTL: humans can monitor and intervene, but routine
review and maintenance belong inside the autonomous workflow. Writing code faster isn't
much of a win if the application becomes harder to change every week. I'd rather have a
factory that keeps its codebase manageable as it goes.

We're all still figuring out how to do this properly. This is my attempt, not a finished
recipe for autonomous software development. As we learn what works and where these
checks fall short, I'm sure we'll improve both the tools and the workflows around them.
