import { defineConfig } from "vitepress";

// GitHub Pages serves the site under /resty/ (restyjs.github.io/resty). The deploy workflow passes
// the base path in DOCS_BASE, so a custom domain would only need a Pages setting.
const base = process.env.DOCS_BASE || "/";

export default defineConfig({
    base,
    title: "Resty.js",
    description:
        "Typed HTTP APIs on web standards: TC39 decorators, Standard Schema validation, OpenAPI, a typed client and MCP tools. Runs on Node, Bun, Deno and the edge.",
    lang: "en-US",
    cleanUrls: true,
    lastUpdated: true,
    sitemap: { hostname: "https://restyjs.github.io/resty/" },
    ignoreDeadLinks: "localhostLinks",
    head: [
        ["link", { rel: "icon", type: "image/svg+xml", href: `${base}logo.svg` }],
        ["meta", { name: "theme-color", content: "#e8590c" }],
        ["meta", { property: "og:type", content: "website" }],
        ["meta", { property: "og:title", content: "Resty.js: typed HTTP APIs on web standards" }],
        [
            "meta",
            {
                property: "og:description",
                content: "Controllers with standard decorators, any validator, OpenAPI, a typed client and MCP tools from one set of schemas.",
            },
        ],
    ],
    markdown: {
        theme: { light: "github-light", dark: "github-dark" },
    },
    themeConfig: {
        logo: "/logo.svg",
        nav: [
            { text: "Guide", link: "/guide/getting-started", activeMatch: "/guide/" },
            { text: "API", link: "/api/", activeMatch: "/api/" },
            { text: "Examples", link: "/examples/", activeMatch: "/examples/" },
            {
                text: "v3 (rc)",
                items: [
                    { text: "Changelog", link: "https://github.com/restyjs/resty/blob/master/packages/v3/CHANGELOG.md" },
                    { text: "Roadmap", link: "https://github.com/restyjs/resty/blob/master/packages/v3/ROADMAP.md" },
                    { text: "Migrating from v2", link: "/guide/migration" },
                    { text: "v2 docs", link: "/v2/" },
                ],
            },
        ],
        sidebar: {
            "/guide/": [
                {
                    text: "Introduction",
                    items: [
                        { text: "Why Resty", link: "/guide/why" },
                        { text: "Getting started", link: "/guide/getting-started" },
                        { text: "Runtimes and deployment", link: "/guide/runtimes" },
                    ],
                },
                {
                    text: "Essentials",
                    items: [
                        { text: "Controllers and routes", link: "/guide/controllers" },
                        { text: "Validation", link: "/guide/validation" },
                        { text: "Dependency injection", link: "/guide/dependency-injection" },
                        { text: "Errors", link: "/guide/errors" },
                        { text: "Middleware", link: "/guide/middleware" },
                    ],
                },
                {
                    text: "Features",
                    items: [
                        { text: "OpenAPI and API docs", link: "/guide/openapi" },
                        { text: "Typed client", link: "/guide/client" },
                        { text: "Auth and rate limits", link: "/guide/auth" },
                        { text: "Caching", link: "/guide/caching" },
                        { text: "Streaming (SSE)", link: "/guide/streaming" },
                        { text: "WebSockets", link: "/guide/websockets" },
                        { text: "MCP for AI agents", link: "/guide/mcp" },
                        { text: "Testing", link: "/guide/testing" },
                        { text: "Tracing (OpenTelemetry)", link: "/guide/tracing" },
                    ],
                },
                {
                    text: "Production",
                    items: [
                        { text: "Limits and security", link: "/guide/security" },
                        { text: "Performance", link: "/guide/performance" },
                        { text: "Migrating from v2", link: "/guide/migration" },
                    ],
                },
            ],
            "/api/": [
                {
                    text: "API reference",
                    items: [
                        { text: "Overview and stability", link: "/api/" },
                        { text: "resty() and the app", link: "/api/app" },
                        { text: "Decorators and routes", link: "/api/routes" },
                        { text: "Dependency injection", link: "/api/di" },
                        { text: "Errors", link: "/api/errors" },
                        { text: "Guards and rate limits", link: "/api/auth" },
                        { text: "Caching", link: "/api/cache" },
                        { text: "Streaming and request scope", link: "/api/streaming" },
                        { text: "@restyjs/core/client", link: "/api/client" },
                        { text: "@restyjs/core/testing", link: "/api/testing" },
                        { text: "@restyjs/core/otel", link: "/api/otel" },
                    ],
                },
            ],
            "/examples/": [
                {
                    text: "Examples",
                    items: [
                        { text: "Overview", link: "/examples/" },
                        { text: "Starter: notes API", link: "/examples/starter" },
                        { text: "Todos", link: "/examples/todos" },
                        { text: "Bookmarks (production-shaped)", link: "/examples/bookmarks" },
                    ],
                },
            ],
            "/v2/": [{ text: "Resty v2 (maintenance)", items: [{ text: "v2 overview", link: "/v2/" }] }],
        },
        editLink: {
            pattern: "https://github.com/restyjs/resty/edit/master/packages/docs/:path",
            text: "Edit this page on GitHub",
        },
        search: { provider: "local" },
        outline: { level: [2, 3] },
        socialLinks: [
            { icon: "github", link: "https://github.com/restyjs/resty" },
            { icon: "npm", link: "https://www.npmjs.com/package/@restyjs/core" },
        ],
        footer: {
            message: "Released under the MIT License.",
            copyright: "Copyright © 2020-present Satish Babariya",
        },
    },
});
