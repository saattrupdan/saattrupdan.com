# AGENTS.md

Notes for agents working in this repo. The repo is Dan Saattrup Smart's personal
website, served from Sparkie at https://www.saattrupdan.com. Cloudflare Pages is
retained for rollback.

## Stack

- **Frontend**: Vue 3 + Vue Router 4 + Pinia 2, built with Vite 6, TypeScript.
- **Markdown blog posts**: rendered via `vite-plugin-md` (posts are `.md` files
  treated as Vue SFCs — they can contain `<router-link>` etc.).
- **Math**: MathJax 3 loaded from CDN in `index.html`. Inline `$...$` or
  `\(...\)`; display `$$...$$` or `\[...\]` (configured in `index.html`).
- **Highlighting**: `highlight.js` core + per-language registrations in
  `src/frontend/views/PostView.vue` (only the languages used by posts are
  bundled; add new ones there if you introduce a new code-fence language).
- **Backend**: tiny Python (>=3.11) helpers under `src/backend/`, run via `uv`
  for local feed generation; nothing is served from Python.
- **Deploy**: Sparkie serves the `vite-ssg` build via `compose.yaml` and
  `deployment/nginx.conf`, behind shared Caddy. Deploy the verified source to
  `~/.config/sparkie/personal-website` on Sparkie and rebuild using the
  [deployment ADR](docs/adr/0001-independent-sparkie-deployment.md). Pushes to
  `main` also update the rollback Pages project `saattrupdan-com` through Git
  integration. Preserve `public/_redirects` and `public/_headers` for Pages.
- **Feeds**: The Vite build writes `dist/sitemap.xml` and `dist/atom.xml` from
  `src/build/feeds.ts`. `public/atom.xml` is a tracked local-dev copy.
- **Analytics**: self-hosted Umami in `index.html`, restricted to the two production
  hostnames. Keep Pages-wide injection disabled to preserve standalone presentation hashes.

## Layout

```
src/
  frontend/
    main.ts                # app bootstrap; registers Pinia, router, v-click-outside
    App.vue                # header + <router-view> + footer; menus hidden via meta.showMenus
    router/
      index.ts, routes.ts  # routes; "/" = About, "/posts" = Blog, "/posts/:id" = Post, etc.
    views/                 # one Vue component per route
    components/            # NavMenu, TheHeader, TheFooter, PostSnippet, PaperAbstract, TalkBox, ...
    posts/                 # blog posts as YYYY-MM-DD-slug.md with YAML frontmatter
      postNames.ts         # derives slugs from this dir via import.meta.glob
    papers.yaml            # research papers data
    projects.yaml          # projects data
    talks.yaml             # talks/podcasts/webinars data
    about.md               # About page content
    assets/                # main.css, css-variables.yaml, img/
    directives/            # v-click-outside
    stores/                # Pinia (currently just hamburger menu state)
  backend/
    generate_rss.py        # refreshes the tracked public/atom.xml local-dev copy
public/                    # static assets: atom.xml, cv.pdf, favicon.ico, diagrams/, notes/, talks/
index.html                 # Umami + #app mount
vite.config.ts             # Vue + Markdown + YAML + feed generation; "@" → src/frontend
public/_redirects          # Cloudflare Pages redirects and PDF aliases
public/_headers            # Cloudflare Pages caching and content-type headers
makefile                   # convenience targets (install, run, generate_rss)
pyproject.toml / uv.lock   # Python deps (uv-managed)
```

Path alias: `@/` → `src/frontend/`. TypeScript config restricts compilation to
`src/frontend/**`.

## Conventions

### Git workflow

Work directly on `main` for all changes; do not create feature branches or
worktrees. Commit and push completed changes to `origin/main`.

### Dev/prod parity

Every change must work the same way in both **local dev** (`npm run dev`,
served by Vite) and **production** (Sparkie and the Cloudflare Pages rollback). The environments
are independent: Vite's dev server does **not** read `public/_redirects` or
`public/_headers`, so
anything configured there — redirects, rewrites, headers, trailing-slash
behaviour — has no effect locally unless explicitly mirrored.

When you add or change a production hosting rule, add a matching dev-server middleware in
`vite.config.ts`. The `staticHostingDevServer` plugin is an example: it
replicates the `/talks/:talk` → `/talks/:talk/` 308 redirect from
`public/_redirects` so talks render the same way locally as in prod.

When verifying a change, exercise both:

- `npm run dev` (Vite) — `curl` or browser the affected paths.
- A Cloudflare Pages preview deploy, or at minimum `npm run build` + an
  inspection of `dist/` against `public/_redirects` and `public/_headers`.

If you can't verify one side, say so explicitly rather than assuming parity.

### Blog posts
- File name: `src/frontend/posts/YYYY-MM-DD-kebab-slug.md`. The date prefix is
  load-bearing — it drives ordering and Atom feed dates
  (`src/backend/generate_rss.py`).
- Frontmatter must start with `---` on line 1 and contain at least `title`. Use
  `meta:` (preferred) or `description:` for the feed summary, and `tags:` for
  comma-separated tags.
- Post URLs are `/posts/<slug>` (no `.md`). Internal links to other posts use
  `<router-link to="/posts/<slug>">…</router-link>`, not `[text](url)`, so SPA
  navigation works.
- Post slugs are discovered automatically from the filesystem:
  `vite.config.ts` reads `src/frontend/posts/` with `fs.readdirSync`, and the
  app uses `import.meta.glob` in `postNames.ts`. No generator step; no manual
  list to keep in sync.
- **Series posts**: When writing a sequel, match the original title and append
  `v2`, `v3`, etc. (e.g. "Local AI Coding Assistant in Neovim in 2026 v2").
  - **Intro structure**:
    1. Recap: "In my [previous post](link), I covered…" + 2-3 sentences.
    2. Problem: "But there was still something missing…" / "I kept wondering…"
    3. Solution: "So I've changed things up again…" / "Over the past few months…"
    4. _Then_ the series block — never open with it.
  - **Series block**: Numbered `<router-link>` list. Current post gets no link.
    Update all previous posts to link forward.
- **Voice & tone**:
  - First-person, conversational. Use contractions (I've, it's, doesn't).
  - Humour: light self-deprecation ("I'm still a beginner", "quite a beefy fella",
    "my puny GPU-less bog standard laptop"), emoji sparingly (🙃, 🙂, 😊, 🎉).
  - Framing: personal journey ("I decided to…", "I found…", "I wanted to…",
    "I ended up…"). Even technical posts are _your_ exploration, not a textbook.
  - Hooks: start with motivation or problem, not definitions. "I've recently been
    through the confusing process…" / "I keep getting surprised by…" / "There's a
    common saying among…"
  - Technical posts: brief disclaimer if you're new to the topic ("take with grains
    of salt", "I'm still a Vue.js beginner").
  - Series recaps: 2-3 sentences for recent posts; assume readers may not have
    read them.
  - Direct address: "Let's get crackin'" / "Let's dive in" / "Let's start by…"
- **Frontmatter**:
  - `title:` — descriptive, often includes year for time-sensitive topics.
  - `subtitle:` — optional, used for technical/tutorial posts ("Setting up a
    Makefile for a Python Project", "The Mysterious Behaviour of Int").
  - `meta:` — 1-2 sentences, SEO-style summary. Often starts "How do you…" /
    "I present…" / "We describe…" / "This post covers…" / "An introduction to…".
  - `tags:` — comma-separated. Common: data science, web development, vue,
    set theory, graph algorithms, uncertainty estimation, programming, python
    package, distributions, large cardinals, core model theory.
- **Structure**:
  - Headings: `### Section Title` (H3), not H2. Use sentence fragments or questions.
  - Code: fenced blocks with language tag (`python`, `typescript`, `make`, `cypher`).
    Use `>>>` prefix for REPL-style Python examples.
  - Images: `<img src="..." alt="..." class="invert-on-darkmode centered-image"
    style="width: min(500px, 100%);" />` or wrapped in `<figure>` with `<figcaption>`.
  - Math: `$...$` for inline, `$$...$$` for display. Use proper LaTeX notation.
  - Tables: Markdown tables for comparisons, datatype reference, etc.
  - Links: `<router-link to="/posts/...">` for internal, `[text](url)` for external.
  - Blockquotes: `>` for definitions, theorems, key insights.
- **Opening patterns by era**:
  - **2016-2018 (set theory)**: "In this very first blog post I thought that I would
    start out with something that really intrigued me…" / "The core model K is,…
    This is my attempt at (briefly) explaining…"
  - **2019-2020 (distributions/data science)**: "In these first few data science posts
    I'll cover a few common distributions…" / "Today I'd like to talk about…" /
    "This week we'll deal with…"
  - **2020-2022 (uncertainty/graph algorithms)**: "This post will be the first post
    where I'm delving into…" / "I've recently started working with…" / "When we are
    performing regression analysis…"
  - **2022-2023 (packages/tutorials)**: "As part of another project, I came across the
    problem of…" / "It seems like implementing X is becoming the 'hello world' of…"
  - **2025-2026 (guides/agents)**: "I've recently been through the confusing process…"
    / "In my [previous post], I covered… Just for a brief recap…"
- **Closing patterns**:
  - **Tutorial/Guide**: "And that's it!" / "That's it!" / "Hope it was useful!" +
    GitHub link ("You can find my full configuration [here](url)").
  - **Series/Technical**: "Tune in next time for…" / "Stay tuned!" / "All of this is
    to come in future installments of this series - stay tuned!"
  - **Package/Project**: Link to GitHub repo + pCloud/data repo. "All code can be
    found in the [Github repo](url) and all the data… in the [pCloud repo](url)."
  - **Reflection**: Brief summary + future work. "There are several features I would
    like to implement…" / "There will be a version 4."
  - **Personal touch**: "Have fun coding 😊" / "Congratulations! 🎉" / "But for now,
    it's the best coding setup I've had. And it's mine."
- **Recurring elements**:
  - **Disclaimer before technical content**: "Also, a disclaimer: I'm still a Vue.js
    beginner, with only a few months of experience at this point, so take everything
    I say with many grains of盐."
  - **Code + visual pairing**: Show plot/diagram image, then the code that generated it.
  - **Definition/Theorem blocks**: Use `> **Definition** (...)` or `> **Theorem** (...)`
    for formal statements.
  - **Running examples**: "As a running example, say we would like to find…" / "Let's
    continue with our coffee example."
  - **Rhetorical questions**: "But what _is_ so special about this distribution?" /
    "What are the differences between them?"
  - **Footnote-style asides**: "(got to love `poetry`!)" / "(surprise surprise)" /
    "(I think)".
- **Topic-specific conventions**:
  - **Data science posts**: scipy/matplotlib/seaborn code, probability notation
    ($X\sim N(0,1)$, $\mathbb{E}[X]$), references to papers with [Author (Year)] links.
  - **Vue.js posts**: component code snippets, `npm install` commands, deployment
    via Cloudflare Pages Git integration, open-source repo links.
  - **Set theory posts**: heavy LaTeX math, references to specific papers/theorems,
    diagrams of large cardinal hierarchies, "Let's start from the beginning".
  - **Package announcements**: GitHub + pCloud links, feature bullet lists, comparison
    to existing solutions, installation instructions.

### Data files (YAML)
- `papers.yaml`, `projects.yaml`, `talks.yaml` are imported directly via
  `vite-plugin-yaml2` and rendered by the corresponding view. Schema is whatever
  the relevant component expects — check `PaperAbstract.vue`, `ProjectBox.vue`,
  `TalkBox.vue` before adding fields.
- `talks.yaml` items have a `kind` of `talk`, `podcast` or `webinar`, and use
  either `url`, `embed` (iframe src), with optional `embedRatio` / `embedHeight`.

### Standalone HTML pages (talks)
- Self-contained decks live in `public/talks/<slug>/index.html` plus
  `public/talks/<slug>/media/...`. They reference media with relative paths,
  so they must be served with the URL ending in `/`. The `/talks/<slug>` →
  `/talks/<slug>/` 308 redirect is configured in both `public/_redirects` and the
  `staticHostingDevServer` dev middleware.
- Link to them from `talks.yaml` as `/talks/<slug>/` (with trailing slash) to
  skip the redirect hop.

### Routing
- All "real" pages have `meta.showMenus: true`. Standalone embed pages
  (feedback forms, demos) set `showMenus: false` so header/footer are hidden.
- Aliases are used for friendly URLs (e.g. `/` ↔ `/aboutme`, `/posts` ↔
  `/index`, `/talks` ↔ `/podcasts`, `/posts/:id` ↔ `/:id`). Don't add the same
  alias to multiple routes — only the first will resolve.
- Adding a route: edit `src/frontend/router/routes.ts`. The sitemap picks it up
  automatically from `routes.map(r => r.path)` in `vite.config.ts`.

### Style & tooling
- `npm run lint` runs prettier + eslint + `vue-tsc --noEmit` on staged files
  via `lint-staged`. The pre-commit hook is wired up by `simple-git-hooks`
  on `npm install` (`prepare` script).
- Python helpers follow ruff defaults (see `.ruff_cache/` dirs). Keep them
  small and stdlib-ish; the only declared dep is `pyyaml`.

## Things to watch out for

- **Production feeds are generated during `npm run build`** by
  `src/build/feeds.ts`. `make generate_rss` only refreshes the tracked
  `public/atom.xml` used by the local dev server; commit it when changed.
- **Static routing**: `vite-ssg` prerenders routes to HTML. Cloudflare Pages
  serves `dist/404.html` for unknown paths; Vue Router handles client-side
  navigation. There's no server; don't add server-side routes. Vue Router 4
  matches non-strict by default, so `/posts` and `/posts/` resolve to the
  same route during client-side navigation.
- **MathJax 3** config lives inline in `index.html`. Inline math: `$...$` or
  `\(...\)`; display: `$$...$$` or `\[...\]`. Re-typesetting after route
  navigation is triggered in `PostView.vue` via `MathJax.typesetPromise()`.
- **Dates in post filenames are `YYYY-MM-DD`-prefixed** — the Atom generator
  parses them. A malformed prefix will crash the feed build. Sort order
  across the site is plain string-descending on the filename stem, which is
  equivalent to date-descending because of the prefix.
- The `.venv/`, `node_modules/`, `dist/` directories are local
  artifacts. `dist/` is the Vite build output.

## Common commands

```
make install      # npm install (also wires up simple-git-hooks)
make run          # npm run dev
npm run build      # vue-tsc + vite-ssg build (generates production feeds)
make generate_rss  # refresh public/atom.xml for local dev (no git ops)
git push origin main # Cloudflare Pages deploys main automatically
```
