# Notes API

Built with [Resty.js v3](https://github.com/restyjs/resty).

```sh
npm run dev   # http://localhost:3000, API docs at /docs
npm test
```

- `src/app.ts`: routes, with Zod schemas that validate requests, type the handlers and feed the docs.
- `src/notes.ts`: the service. Swap the in-memory store for a database with a provider.
- `src/app.test.ts`: tests through the typed client, in memory.

Writes need `Authorization: Bearer $API_TOKEN` (default `dev-token`). Routes marked `mcp` are available to AI
agents as tools at `POST /mcp`.
