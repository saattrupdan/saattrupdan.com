import { fileURLToPath, URL } from "node:url";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { defineConfig, type Plugin } from "vite";
import Vue from "@vitejs/plugin-vue";
import Markdown from "vite-plugin-md";
import MarkdownItAnchor from "markdown-it-anchor";
import pluginYaml from "vite-plugin-yaml2";
import { routes } from "./src/frontend/router/routes.ts";
import { writeFeeds } from "./src/build/feeds.ts";
import { writeOgImages } from "./src/build/og.ts";
import { presentationCachePlugin } from "./src/build/presentation-cache.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const postsDir = resolve(__dirname, "src/frontend/posts");
const postNames = readdirSync(postsDir)
  .filter((f) => f.endsWith(".md"))
  .map((f) => f.replace(/\.md$/, ""));

const sitemapStaticRoutes = routes
  .map((route) => route.path)
  .filter((route) => !route.includes(":") && route !== "/404");

function generateOgImages(): Plugin {
  return {
    name: "generate-og-images",
    apply: "build",
    closeBundle: {
      sequential: true,
      order: "post",
      async handler() {
        await writeOgImages({
          postsDir,
          outDir: resolve(__dirname, "dist"),
          fontsDir: resolve(__dirname, "src/build/fonts"),
          authorName: "Dan Saattrup Smart",
        });
      },
    },
  };
}

function generateFeeds(): Plugin {
  return {
    name: "generate-feeds",
    apply: "build",
    closeBundle: {
      sequential: true,
      order: "post",
      handler() {
        writeFeeds({
          postsDir,
          outDir: resolve(__dirname, "dist"),
          staticPaths: sitemapStaticRoutes,
        });
      },
    },
  };
}

function staticHostingDevServer(): Plugin {
  const redirects = new Map([
    ["/aboutme", "/"],
    ["/index", "/posts"],
    ["/podcasts", "/talks"],
  ]);
  for (const path of sitemapStaticRoutes) {
    redirects.set(path === "/" ? "/index.html" : path + ".html", path);
  }
  redirects.set("/404.html", "/404");
  for (const name of postNames) {
    redirects.set(`/posts/${name}.html`, `/posts/${name}`);
  }
  return {
    name: "static-hosting-dev-server",
    apply: "serve",
    configureServer(server) {
      const publicDir = resolve(
        fileURLToPath(new URL("./public", import.meta.url)),
      );
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        const { pathname, search } = url;
        const redirect = redirects.get(pathname);
        if (redirect) {
          res.statusCode = 308;
          res.setHeader("Location", redirect + search);
          res.end();
          return;
        }
        if (pathname === "/atom.xml") {
          res.setHeader("Content-Type", "application/atom+xml; charset=utf-8");
          res.setHeader(
            "Cache-Control",
            "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
          );
        }
        if (pathname.startsWith("/talks/evolution-of-evaluation/")) {
          res.setHeader("Cache-Control", "no-cache, no-transform");
        }

        const pdfMatch = pathname.match(/^\/talks\/([^/.]+)\.pdf$/);
        if (pdfMatch) {
          const slug = pdfMatch[1];
          if (existsSync(resolve(publicDir, "talks", slug, `${slug}.pdf`))) {
            req.url = `/talks/${slug}/${slug}.pdf${search}`;
          }
          return next();
        }

        const match = pathname.match(/^\/talks\/([^/.]+)(\/?)$/);
        if (!match) return next();
        const slug = match[1];
        const indexPath = resolve(publicDir, "talks", slug, "index.html");
        if (!existsSync(indexPath)) return next();
        if (match[2] === "") {
          const target = `/talks/${slug}/${search}`;
          res.statusCode = 308;
          res.setHeader("Location", target);
          res.end();
          return;
        }
        req.url = `/talks/${slug}/index.html${search}`;
        next();
      });
    },
  };
}

export default defineConfig({
  // @ts-expect-error -- ssgOptions is injected by vite-ssg, not core Vite types.
  ssgOptions: {
    script: "async",
    formatting: "minify",
    dirStyle: "flat",
    includedRoutes(paths: string[]) {
      const staticPaths = paths.filter((p) => !p.includes(":"));
      const postPaths = postNames.map((name) => `/posts/${name}`);
      return [...staticPaths, ...postPaths];
    },
    // Keep a rendered root 404 for static hosts to serve on unknown paths.
    onPageRendered(route: string, renderedHTML: string) {
      if (route === "/404") {
        writeFileSync(resolve(__dirname, "dist/404.html"), renderedHTML);
      }
      return renderedHTML;
    },
  },
  plugins: [
    presentationCachePlugin(__dirname),
    staticHostingDevServer(),
    Vue({
      include: [/\.vue$/, /\.md$/],
    }),
    Markdown({
      markdownItSetup(md) {
        md.use(MarkdownItAnchor, {
          permalink: MarkdownItAnchor.permalink.ariaHidden({
            placement: "before",
          }),
          slugify: function (s) {
            return encodeURIComponent(
              String(s)
                .trim()
                .toLowerCase()
                .replace(/\s+/g, "-")
                .replace(/[^a-zA-Z0-9-]+/g, ""),
            );
          },
        });
      },
    }),
    pluginYaml(),
    generateOgImages(),
    generateFeeds(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src/frontend", import.meta.url)),
    },
  },
});
