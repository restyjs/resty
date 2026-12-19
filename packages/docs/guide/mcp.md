# MCP for AI agents

::: warning Experimental
MCP support is [experimental](/api/#experimental). The protocol ships a new version every few months, and
Resty follows it in minor releases.
:::

The [Model Context Protocol](https://modelcontextprotocol.io) lets AI agents (Claude, IDE assistants, any MCP
client) discover and call tools. Resty can expose your routes as tools, with no second implementation: mark a
route with `mcp` and turn on the endpoint.

```ts
const routes = {
    list: { query: ListQuery, response: z.array(Todo), summary: "List todos", mcp: true },
    create: { body: NewTodo, response: Todo, summary: "Create a todo", mcp: true },
    remove: {
        params: ById,
        mcp: { name: "delete_todo", description: "Delete a todo. This cannot be undone." },
    },
};

const app = resty({
    controllers: { todos: TodoController },
    mcp: {
        name: "todos",
        version: "1.0.0",
        instructions: "A todo list. Use todos_list before changing anything.",
    },
});
```

Agents connect to `POST /mcp` over Streamable HTTP.

## One source of truth

- **Input schemas** come from the route's schemas. Params, query and body are flattened into one object when
  their field names don't clash, and nested by part when they do.
- **Output schemas** come from `response`.
- **Annotations** come from the HTTP method: GET is read-only, DELETE is destructive, PUT is idempotent.
  Override them with `mcp: { annotations }`.
- **Names** default to `<controller>_<method>`, such as `todos_create`. Descriptions default to the route's
  `description` or `summary`, so write those for a model to read.

## A tool call is a real request

Each call is sent through your app as an HTTP request to the route. Validation, middleware, guards and rate
limits all apply. The caller's `authorization` and `cookie` headers are forwarded (change the list with
`forwardHeaders`), and validation errors come back as tool errors the model can read and correct.

Routes with a `headers` schema can't be tools, since agents don't send headers per call.

## Streaming tools

An `async *` route marked `mcp` is a tool too. Its items are collected into one result. If the client sends a
`progressToken`, each item also arrives as a `notifications/progress` message while the call runs.

Agents need results that end, so collection stops at `maxItems` (default 100) or `maxDurationMs` (default 30 s),
the route's generator is cancelled, and the result says it was cut short:

```ts
const tail = { query: LogQuery, mcp: { maxItems: 50, maxDurationMs: 10_000 } };
```

## Protocol versions

Resty speaks the stateless MCP `2026-07-28` revision (`server/discover`, header validation, no sessions, a
cacheable `tools/list` with `ttlMs`) and also accepts `initialize`-based clients on `2025-03-26` through
`2025-11-25`. It is tested against the official TypeScript SDK client.

## Tracing

`traceparent`, `tracestate` and `baggage` from a request's `_meta` reach the route as W3C headers, so with
[`otel()`](/guide/tracing) an agent's trace continues into your handlers.

## Security

Browser calls are refused unless their `Origin` is listed in `allowedOrigins`. Without a list, only same-origin
calls to a loopback host (`localhost`, `127.0.0.1`, `[::1]`) pass, which blocks
[DNS rebinding](https://en.wikipedia.org/wiki/DNS_rebinding) attacks against a server on your machine. Agents
send no `Origin`, so they are always allowed.

Put a guard on tools that change data, exactly as you would for any client.

## Options

| Option | Default | |
| --- | --- | --- |
| `name`, `version` | required | Reported to clients |
| `instructions` | none | Guidance for the model |
| `path` | `/mcp` | Endpoint path |
| `allowedOrigins` | loopback only | Browser origins allowed to call |
| `forwardHeaders` | `authorization`, `cookie` | Headers copied onto tool calls |
| `listTtlMs` | 5 minutes | How long clients may cache `tools/list` |
| `bodyLimit` | 1 MiB | Largest JSON-RPC message |
| `toJSONSchema` | Standard JSON Schema | Converter for non-Zod schema libraries |

## Trying it

Point any MCP client at `http://localhost:3000/mcp`. With Claude Code:

```sh
claude mcp add --transport http todos http://localhost:3000/mcp
```

Or use the [MCP Inspector](https://github.com/modelcontextprotocol/inspector):

```sh
npx @modelcontextprotocol/inspector
```
