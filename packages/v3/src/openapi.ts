import type { ResolvedRoute } from "./app";
import { toJSONSchema, type JSONSchema, type JSONSchemaConverter } from "./json-schema";
import type { StandardSchemaV1 } from "./standard-schema";

export interface OpenAPIOptions {
    info: { title: string; version: string; description?: string };
    servers?: { url: string; description?: string }[];
    /**
     * Converts schemas to JSON Schema. Not needed for libraries that implement
     * Standard JSON Schema, such as Zod 4. Return `undefined` to fall back to that.
     */
    toJSONSchema?: JSONSchemaConverter;
}

function pathParams(path: string): string[] {
    return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!);
}

/** Builds an OpenAPI 3.1 document from resty's resolved routes. */
export function buildOpenAPI(routes: ResolvedRoute[], options: OpenAPIOptions): Record<string, unknown> {
    const convert = (schema: StandardSchemaV1 | undefined, io: "input" | "output" = "input"): JSONSchema | undefined =>
        schema ? toJSONSchema(schema, io, options.toJSONSchema) : undefined;

    const paths: Record<string, Record<string, unknown>> = {};
    for (const route of routes) {
        const openapiPath = route.path.replace(/:([A-Za-z0-9_]+)/g, "{$1}");
        const o = route.options;
        const parameters: unknown[] = [];

        const paramSchema = convert(o.params) as { properties?: Record<string, JSONSchema> } | undefined;
        for (const name of pathParams(route.path)) {
            parameters.push({ name, in: "path", required: true, schema: paramSchema?.properties?.[name] ?? { type: "string" } });
        }
        const querySchema = convert(o.query) as { properties?: Record<string, JSONSchema>; required?: string[] } | undefined;
        for (const [name, schema] of Object.entries(querySchema?.properties ?? {})) {
            parameters.push({ name, in: "query", required: querySchema?.required?.includes(name) ?? false, schema });
        }

        const status = String(o.status ?? 200);
        const operation: Record<string, unknown> = {
            operationId: `${route.controller.name}.${String(route.handler)}`,
            ...(o.summary && { summary: o.summary }),
            ...(o.description && { description: o.description }),
            ...(o.tags && { tags: o.tags }),
            ...(parameters.length > 0 && { parameters }),
            ...(o.body && {
                requestBody: { required: true, content: { "application/json": { schema: convert(o.body) } } },
            }),
            responses: {
                [status]: route.streaming
                    ? {
                          description: "Server-sent events; each event's data is JSON",
                          content: {
                              "text/event-stream": {
                                  ...(o.response && { itemSchema: convert(o.response, "output") }),
                                  schema: { type: "string" },
                              },
                          },
                      }
                    : {
                          description: "Success",
                          ...(o.response && { content: { "application/json": { schema: convert(o.response, "output") } } }),
                      },
                ...((o.params || o.query || o.body || o.headers) && {
                    "400": { description: "Validation failed" },
                }),
            },
        };
        (paths[openapiPath] ??= {})[route.method.toLowerCase()] = operation;
    }

    return {
        openapi: "3.1.0",
        info: options.info,
        ...(options.servers && { servers: options.servers }),
        paths,
    };
}

const escapeHtml = (s: string) =>
    s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/** An HTML page that renders the OpenAPI document with Scalar's API reference, loaded from a CDN. */
export function docsPage(title: string, specUrl: string): string {
    return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body>
    <script id="api-reference" data-url="${escapeHtml(specUrl)}"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;
}
