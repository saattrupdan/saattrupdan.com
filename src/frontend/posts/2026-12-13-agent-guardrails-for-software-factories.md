---
title: Agent Guardrails for Software Factories
subtitle: Keeping code healthy when writing it is no longer the bottleneck
meta:
  Linting and type checks are only the start. I explore Vulture and Knip for dead code,
  Slopo for duplicated logic, and rulecast for keeping coding agents within project
  conventions.
tags: agentic coding, software engineering, software factories, python, typescript
---

> Draft — not yet published.

I've been thinking about what happens when writing code stops being the slow part of
software development. In my
<router-link to="/posts/2026-06-02-agentic-coding-v3-pi">post about my Pi
setup</router-link>, I covered how I work with coding agents. But giving an agent more
autonomy raises another question: how do I stop it from making the codebase worse while
successfully completing every individual task?

A feature can work, its tests can pass, and the implementation can still leave behind an
unused abstraction, a second version of an existing helper, or a dependency that nobody
needs. None of those necessarily breaks today's build. They just make tomorrow's change
a little harder. Multiply that by several agents working in parallel, and we can
manufacture quite a lot of tomorrow's problems. 🙃

That's the angle I want to take on agent guardrails here: not another instruction to
"write clean code", but checks that make particular kinds of mess visible while there's
still a small change to fix.

### What I mean by a software factory

I'm using _software factory_ to mean a workflow where agents take work from a
specification through implementation, checks and review, with less human involvement in
each edit. It doesn't have to mean nobody ever reads the code. The important shift is
that a person is no longer personally supervising every line being produced.

That changes what I need from the development environment. A convention sitting in
`AGENTS.md` is useful guidance, but it isn't an acceptance check. The agent can forget
it, misunderstand it, or decide that this particular change deserves an exception.

I'd rather give the agent a short feedback loop: make a change, receive a specific
finding, fix it, and rerun the relevant check. Then run the required checks again at the
integration boundary, on the actual revision we intend to merge. Two independently
healthy branches don't necessarily make a healthy combination.

This isn't a recipe I've benchmarked as a complete factory. It's how I'd structure the
quality controls, using tools aimed at different failure modes. Let's dive in.

### The boring checks are still the foundation

I'd start with the usual suspects:

- [Ruff](https://docs.astral.sh/ruff/) for Python linting and formatting, or
  [ESLint](https://eslint.org/) plus the project's formatter for JavaScript and
  TypeScript.
- A type checker: for example, [ty](https://docs.astral.sh/ty/),
  [Pyright](https://microsoft.github.io/pyright/) or
  [mypy](https://mypy.readthedocs.io/) for Python, and TypeScript's compiler for
  TypeScript. Vue projects generally need `vue-tsc` to check their components too.
- Tests that check the required behaviour, rather than merely confirming the shape of
  the implementation the agent just wrote.

For a Python project with Ruff and ty installed, that might begin with:

```bash
ruff check .
ruff format --check .
ty check
```

These checks answer different questions. Formatting isn't type checking, type checking
isn't testing, and none of them proves the feature is useful. They also depend on
configuration: a type checker with most of the interesting code excluded doesn't provide
much reassurance.

But even a properly configured set leaves some fairly large gaps. The two I'm most
interested in are code that shouldn't exist any more, and code that already exists
somewhere else.

### Vulture and Knip: should this code still exist?

Agents are very good at adding things. Removing things requires a broader view: which
callers disappeared, which dependency was only needed by the old implementation, and
which "useful general abstraction" never acquired a second user.

An unused-import rule helps, but it doesn't answer whether an entire module is still
needed.

For Python, [Vulture](https://github.com/jendrikseipp/vulture) looks for unused code
using static analysis. For a typical `src/` layout, an exploratory run might be:

```bash
vulture src --min-confidence 60 --sort-by-size
```

The confidence threshold matters. Vulture assigns ordinary functions and classes a
confidence of 60%, so using `--min-confidence 100` will miss precisely that category.
The numbers aren't calibrated probabilities; they're categories used by the tool. A
stricter threshold can be a sensible first blocking check, but it isn't equivalent to
checking for unused functions.

Python also makes this genuinely difficult. A function registered through a decorator or
called through a name assembled at runtime can look unused to a static analyser. Vulture
records defined and used names rather than building a complete, scope-aware model of
runtime execution, so it can miss dead code as well as report live code.

I'd treat the first run as an inventory to investigate, not a deletion queue. Review the
real entry points and add narrow, reviewed whitelists for implicit use. Don't ask the
agent to silence the entire report by generating a whitelist of everything it found.
That's a surprisingly efficient way to install a check that checks nothing.

There's another wrinkle: including tests in the scan can make a helper look used even if
only its own tests call it. Excluding tests can instead flag legitimate test utilities.
I want to know which question a scan answers before turning its result into a gate.

For JavaScript and TypeScript, [Knip](https://knip.dev/) reports unused files, exports
and dependencies. With Knip installed locally:

```bash
npx knip
```

Its project-wide view complements ESLint's unused-variable checks. If an agent replaces
a library with a small built-in alternative but forgets to remove the dependency, Knip
can flag the leftover package. If a refactor disconnects a module from the application,
it can flag the file.

The important setup work is describing the project's entry points and letting the
appropriate framework plugins do their work. A script invoked by CI or a dynamically
loaded module can be perfectly live without having an ordinary import path from the main
application. Public library exports also need different treatment from internal
application exports.

In both languages, I'd begin by reviewing findings and then make well-understood
categories blocking. The desired outcome isn't a smaller report. It's less unnecessary
code, without accidentally deleting an entry point.

### Slopo: haven't we written this before?

Dead-code detection asks whether something is used. Duplication detection asks whether
it needed to be written in the first place.

This feels particularly relevant to agents. An agent searches the files around its task,
doesn't find an existing solution, and writes a perfectly reasonable new one. Elsewhere,
under a different name, there's already a perfectly reasonable old one. Both pass their
tests. Now a bug fix has two places to go.

[Slopo](https://slopo.dev/) targets non-exact code duplication using embeddings. Rather
than only looking for copied text, it compares representations of code to find pieces
that may implement similar logic despite different names or structure. It also uses
distance within the codebase when prioritising results, drawing attention to similar
implementations that are far apart.

After configuring the source directory and embedding model with `slopo init`, the manual
workflow is:

```bash
slopo index
slopo embed
slopo review
```

`index` and `embed` refresh the information used by the report. `review` compares Git
changes with other code; its default base is `HEAD`, which is useful for uncommitted
work. For an already committed feature branch, choose the intended comparison base
explicitly:

```bash
slopo review --base origin/main
```

That assumes the local `origin/main` reference is up to date. For a broader maintenance
pass, `slopo analyze` examines the whole indexed codebase instead.

The report is a starting point for review, not proof that two functions are equivalent.
Two parsers might look similar but deliberately accept different formats. Two small
functions might be easier to maintain separately than through an abstraction with six
Boolean arguments. I'd ask the agent to read the candidate implementations and their
callers, explain whether they represent the same responsibility, and only then propose
consolidation.

There's a practical privacy consideration too: an API-backed embedding configuration
sends the selected code to the provider. Slopo also documents a local-model option. For
private repositories, that choice belongs in the setup decision, not as a surprise after
the first indexing run.

I wouldn't initially make "Slopo found something similar" a hard merge failure. I'd make
reviewing newly introduced similarity part of acceptance, with an explicit disposition:
reuse the existing implementation, consolidate, or keep the separation for a stated
reason.

### Rulecast: the rules specific to this project

The awkward category is everything that isn't a general language rule.

Maybe service code must raise domain exceptions, while the HTTP layer maps those to
responses. Maybe generated clients must only be changed through their generator. Maybe a
particular external call has to go through the project's shared client.

I can put all of that in `AGENTS.md`, but I don't want the reliability of the factory to
depend on the agent remembering a paragraph it read forty tool calls ago.

That's why we built [rulecast](https://github.com/syv-ai/rulecast): to bring those
conventions into the feedback loop. The idea wasn't to write another general-purpose
linter, but to connect the project's rules to the moment an agent needs them. Rules
select files, run a detector, and return a finding together with relevant documentation.
The agent gets the correction where it is needed, rather than another large document to
absorb before starting.

Its detectors include regexes, structural patterns through ast-grep, path rules, linter
integrations, external commands and existing hooks. There's also an opt-in LLM detector
for conventions that are harder to express mechanically.

For example, the following `.rulecast-config.yaml` adapts the project's documented
service-layer convention into a text check:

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

The referenced document needs to exist and explain the intended replacement. This regex
catches the direct spelling shown, not every possible alias or qualified call. For a
stronger rule I'd use a structural detector and test representative allowed and
forbidden examples with `rulecast test`. Even structural matching needs to account for
the code shapes the project actually uses.

The useful distinction is between the detector and the delivery mechanism. Ruff is still
the Python linter; Knip is still the tool analysing unused TypeScript exports. Rulecast
can invoke those tools and attach the right project context to their findings. Its
documented command recipes include Vulture, Knip and type checkers, so project-wide
checks don't need to be squeezed into file-local patterns.

For Slopo, I'd keep the review workflow separate unless I deliberately build and
validate an adapter. A similarity report isn't automatically a collection of blocking
violations just because another tool can run its command.

We designed rulecast to keep the project rules separate from the agent harness. Harness
integrations deliver findings while the agent works; Git hooks and CI check the same
rules at the commit and integration boundaries. Switching harnesses shouldn't mean
rewriting the project's conventions or losing its quality checks. The integration still
needs to be installed and verified in each environment: a rule in a config file isn't
useful if nothing actually runs it.

That's my "almost everything else": a way to express and deliver project-specific
feedback, not a universal correctness detector. I'd prefer a mechanical rule whenever
one fits. Model-based judgements need their own evaluation, cost budget and treatment of
uncertainty; I wouldn't silently give them the authority of a compiler error.

### Put checks where the feedback is useful

Running every tool after every keystroke is a good way to make nobody want to use the
factory. I'd split the work by latency and scope:

| Boundary                    | Checks I'd put there                                                           |
| --------------------------- | ------------------------------------------------------------------------------ |
| During edits                | Fast file-local linting and mechanical convention checks                       |
| Before a task is handed off | Project type checks, relevant tests, Vulture or Knip, and Slopo review         |
| Before merging              | Required checks on the integrated revision, plus review of unresolved findings |
| Periodically                | Whole-repository scans to revisit old code and accepted exceptions             |

Dead-code and duplication checks need context outside the edited file. Restricting them
to the changed lines may make them faster while removing the information that makes them
useful. An external tool run can need project scope even when I only want to block on
newly introduced findings.

For rulecast itself, `rulecast run` checks staged files by default. CI can instead
compare explicit revisions with `--from-ref` and `--to-ref`, while `--all-files` is
available for wider sweeps. I'd also use `rulecast doctor --ci` to catch a setup that
would otherwise run degraded. Those commands don't install the underlying tools for me:
CI still needs their pinned versions and configuration.

A mature repository will probably have an existing backlog. I'd record and review that
separately, then block new violations where the tool supports a suitable baseline or
comparison. That isn't a reason to reset the baseline whenever a check becomes
inconvenient. Exceptions should be narrow and explain why the flagged code is valid.

The agent also needs a stopping condition. If the same finding survives a few focused
repair attempts, stop and hand over the finding, attempted fixes and remaining
uncertainty. Otherwise the factory can spend an afternoon moving the problem between
files until the token budget gives up.

### Who guards the guardrails?

There's a slightly uncomfortable detail here: the agent modifying the implementation may
also be able to modify the rules, exclusions and tests that judge it. A green check
after broadening an ignore pattern isn't necessarily progress.

I'd treat changes to acceptance criteria as a separate review concern. An agent can
propose a legitimate configuration fix, but it shouldn't approve its own exception.
Required CI checks, protected branches and review of rule changes provide a boundary
outside the agent's promise to behave.

These tools are quality controls, not a security sandbox. They don't replace restricted
credentials, filesystem and network permissions, or explicit authority to deploy. An
agent can produce beautifully linted code and still take an action it wasn't allowed to
take.

And none of the tools answers the most important question: did we build the right thing?
I still need a clear specification, meaningful behavioural tests and a person
accountable for what gets shipped.

What I like about this stack is that it makes several smaller questions much cheaper to
answer. Ruff and ESLint catch local mistakes. Type checkers catch mismatched contracts.
Vulture and Knip question what's still needed. Slopo asks whether we've already solved
the problem. Rulecast brings the project's own conventions into the loop.

The point of a software factory isn't to produce the largest possible pile of code. It's
to turn a specification into a maintainable change with evidence that it's ready. I'd
rather have the agents spend some of their newfound speed deleting unnecessary code than
leave me a larger pile to understand.
