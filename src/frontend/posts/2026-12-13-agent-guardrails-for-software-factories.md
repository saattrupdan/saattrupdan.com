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

This isn't a complete factory I've benchmarked. It's how I'd structure its quality
controls. Let's dive in.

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

After configuring the source directory and embedding model with `slopo init`, the manual
CLI workflow is:

```bash
slopo index
slopo embed
slopo review
```

`index` and `embed` refresh the information used by the report. `review` defaults to
comparing against `HEAD`, useful for uncommitted work. For a committed feature branch,
choose the intended base explicitly, making sure the reference is up to date:

```bash
slopo review --base origin/main
```

For a whole-codebase maintenance pass, use `slopo analyze`.

Similarity isn't proof of equivalence. Two parsers might deliberately accept different
formats. Two small functions might be simpler than a shared abstraction with six Boolean
arguments. A reviewer agent needs to inspect the implementations and callers, then
record a decision: reuse, consolidate, or keep separate for an evidenced reason.

I'd make that decision part of acceptance, rather than automatically rejecting every
match. Unresolved findings hold the change; accepted decisions let it continue. This is
a workflow to build around Slopo, not an autonomous acceptance policy supplied by its
CLI.

One setup consideration: API-backed embeddings send selected code to the provider. Slopo
also documents a local-model option. For private repositories, make that choice before
the first run.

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

### Put checks where the feedback is useful

Detection and delivery are different jobs. Ruff remains the Python linter; Knip analyses
unused exports. Rulecast can invoke these tools and attach project context. Its command
recipes include Vulture, Knip and type checkers. I'd keep Slopo's review workflow
separate unless I deliberately build and validate an adapter: a similarity report isn't
automatically a set of blocking violations.

I'd split checks by latency and scope:

| Boundary       | Checks                                                             |
| -------------- | ------------------------------------------------------------------ |
| During edits   | Fast file-local linting and convention checks                      |
| Task handoff   | Project type checks, relevant tests, Vulture or Knip, Slopo review |
| Before merging | Checks on the integrated revision and agent review                 |
| Periodically   | Whole-repository scans and re-evaluation of exceptions             |

Dead-code and duplication checks need context outside the edited file. Analyse the
project even when the acceptance policy only blocks newly introduced findings. And check
the actual integrated revision: two healthy branches can still conflict.

`rulecast run` checks staged files by default. CI can compare revisions with
`--from-ref` and `--to-ref`; `--all-files` supports wider sweeps. I'd also use
`rulecast doctor --ci` to catch degraded setups. CI still needs the underlying tools,
pinned versions and configuration.

For existing violations, establish a reviewed baseline where supported, rather than
requiring every task to fix the backlog. Don't reset it whenever a check becomes
inconvenient. Exceptions need evidence and acceptance separate from the agent trying to
get its implementation through.

Repair loops need limits too. After a bounded number of failed attempts, park the
change, preserve the findings and attempted fixes, and emit a monitoring event. A
missing required checker should also hold the work after bounded retries. "Didn't run"
mustn't mean "found nothing".

This isn't a hidden human approval queue: withholding unresolved work is the default
autonomous action. Humans can intervene, but independent work can continue without them.
Monitoring should show accepted and held changes, recurring findings, exhausted budgets
and skipped checks—not just busy agents.

### Who guards the guardrails?

The implementation agent may also be able to modify the rules, exclusions and tests
judging it. A green check after broadening an ignore pattern isn't necessarily progress.

I'd separate implementation authority from acceptance-policy authority. An agent can
propose a configuration fix, but a separate policy-review agent evaluates it against
established policy, with checks and a recorded decision.

Enforce that boundary through restricted credentials, protected check configuration and
required CI gates. Calling a second agent "reviewer" doesn't stop the first rewriting
the rules. Nor does agreement prove correctness: agents can share blind spots, so
mechanical checks and behavioural evidence still matter.

Humans set authority boundaries from the monitoring loop. Inside them, review and
acceptance remain autonomous. Outside them, work stays held; the factory doesn't grant
itself broader permissions. These quality tools aren't a security sandbox or a
replacement for filesystem, network and deployment controls.

Ruff and ESLint catch local mistakes. Type checkers catch mismatched contracts. Vulture
and Knip question what's still needed. Slopo asks whether we've already solved the
problem. Rulecast brings the project's conventions into the loop.

None of them decides whether we're building the right thing. That still takes explicit
objectives, behavioural tests and acceptance evidence. The point isn't to produce the
largest pile of code, but to keep delivering maintainable changes. The human stays on
the loop; keeping the codebase healthy has to be part of the factory itself.
