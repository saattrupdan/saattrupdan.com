# 0001: Serve the personal site independently on Sparkie

- Status: Accepted
- Date: 2026-12-31

## Context

The site is prerendered with Vite SSG. The hosting change must preserve the static
routes, feeds, and byte-exact offline presentation downloads. Cloudflare Pages must
remain available for DNS rollback.

## Options considered

- Continue serving production with Cloudflare Pages.
- Serve site files directly from shared Caddy, coupling site deployments to ingress.
- Run a separate static web server in Compose behind shared Caddy on Sparkie.

## Decision

Build the existing static output in a pinned Node image, and serve it with a pinned,
unprivileged Nginx image. Publish only a loopback port for shared Caddy. Keep the
Cloudflare Pages build and hosting rules intact; the Nginx configuration preserves those
rules without allowing shared ingress to mutate the generated files.

The main application uses the existing shared Umami installation, restricted to apex and
www hostnames. Standalone presentations are not modified or instrumented. Meeting the
reporting goal does not require user identity or custom events.

## Consequences

The Compose project and Cloudflare Pages deploy independently. Steps before public
cutover are a healthy Compose deployment, route and asset checks, and retention of the
existing DNS values. The shared ingress activation and DNS rollback status are tracked
in dotfiles under servers/sparkie/PLAN.md.

On Sparkie, deploy a verified checkout with:

```sh
docker compose --project-directory ~/.config/sparkie/personal-website \
  --env-file /dev/null up -d --build --wait
```

Test the running origin through an SSH forward of port 3007, then run npm run
test:hosting locally. No database or application secrets are needed.
