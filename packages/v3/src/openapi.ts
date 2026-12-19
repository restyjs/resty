import type { ResolvedRoute } from "./app";
import { docsOf, type SecurityScheme } from "./documented";
import { toJSONSchema, type JSONSchema, type JSONSchemaConverter } from "./json-schema";
import type { StandardSchemaV1 } from "./standard-schema";
import type { ErrorFormat } from "./errors";

export interface OpenAPIOptions {
    info: { title: string; version: string; description?: string };
    servers?: { url: string; description?: string }[];
    /**
     * Converts schemas to JSON Schema. Not needed for libraries that implement
     * Standard JSON Schema, such as Zod 4. Return `undefined` to fall back to that.
     */
    toJSONSchema?: JSONSchemaConverter;
    /** The app's error format, which decides the documented error schemas. Set by `resty()`. */
    errorFormat?: ErrorFormat;
}

const issueSchema = {
    type: "object",
    required: ["in", "path", "message"],
    properties: {
        in: { type: "string", enum: ["params", "query", "headers", "body"] },
        path: { type: "string" },
        message: { type: "string" },
    },
};

/** Error schemas for `components.schemas`, matching what `errorBody()` sends. */
function errorSchemas(format: ErrorFormat | undefined): Record<string, unknown> {
    const base =
        format === "problem"
            ? {
                  type: "object",
                  description: "RFC 9457 problem details",
                  required: ["type", "title", "status"],
                  properties: {
                      type: { type: "string" },
                      title: { type: "string" },
                      status: { type: "integer" },
                      detail: { type: "string" },
                      instance: { type: "string" },
                  },
              }
            : { type: "object", required: ["error"], properties: { error: { type: "string" } } };
    return {
        Error: base,
        ValidationError: {
            allOf: [
                { $ref: "#/components/schemas/Error" },
                { type: "object", required: ["issues"], properties: { issues: { type: "array", items: issueSchema } } },
            ],
        },
    };
}

function pathParams(path: string): string[] {
    return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!);
}

/**
 * Builds an OpenAPI 3.1 document from resty's resolved routes.
 * @experimental May change in a minor release; see API.md.
 */
export function buildOpenAPI(routes: ResolvedRoute[], options: OpenAPIOptions): Record<string, unknown> {
    const convert = (schema: StandardSchemaV1 | undefined, io: "input" | "output" = "input"): JSONSchema | undefined =>
        schema ? toJSONSchema(schema, io, options.toJSONSchema) : undefined;

    const errorType = options.errorFormat === "problem" ? "application/problem+json" : "application/json";
    const errorContent = (name: "Error" | "ValidationError") => ({
        [errorType]: { schema: { $ref: `#/components/schemas/${name}` } },
    });
    const paths: Record<string, Record<string, unknown>> = {};
    const securitySchemes: Record<string, SecurityScheme> = {};
    for (const route of routes) {
        // OpenAPI 3.1 has no way to describe a WebSocket; AsyncAPI is the place for those.
        if (route.websocket) continue;
        // Documented middleware (guards, rate limits) add security requirements and responses.
        const requirements: Record<string, string[]> = {};
        let anonymousAllowed = false;
        const extraResponses: Record<string, unknown> = {};
        for (const mw of route.middleware) {
            const docs = docsOf(mw);
            if (!docs) continue;
            if (docs.security) {
                const { name, scheme, scopes, optional } = docs.security;
                securitySchemes[name] = scheme;
                requirements[name] = [...new Set([...(requirements[name] ?? []), ...(scopes ?? [])])];
                if (optional) anonymousAllowed = true;
            }
            for (const [code, response] of Object.entries(docs.responses ?? {})) {
                extraResponses[code] = { content: errorContent("Error"), ...response };
            }
        }
        const security =
            Object.keys(requirements).length > 0 ? [requirements, ...(anonymousAllowed ? [{}] : [])] : undefined;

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
            ...(security && { security }),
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
                    "400": { description: "Validation failed", content: errorContent("ValidationError") },
                }),
                ...extraResponses,
            },
        };
        (paths[openapiPath] ??= {})[route.method.toLowerCase()] = operation;
    }

    return {
        openapi: "3.1.0",
        info: options.info,
        ...(options.servers && { servers: options.servers }),
        paths,
        components: {
            schemas: errorSchemas(options.errorFormat),
            ...(Object.keys(securitySchemes).length > 0 && { securitySchemes }),
        },
    };
}

const escapeHtml = (s: string) =>
    s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

/**
 * The API reference script. Pinned to one version with Subresource Integrity, so a
 * compromised or changed CDN file is refused by the browser instead of run on your origin.
 */
export const SCALAR_SCRIPT = {
    src: "https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.89.0/dist/browser/standalone.js",
    integrity: "sha384-xe2T/vWpnA8/GyHv6E94/qAF/Ajwj9UzVI2Q5fRon0voFzu5RRIIc+3+XDsFp5zB",
};

/** An HTML page that renders the OpenAPI document with Scalar's API reference. */
export function docsPage(title: string, specUrl: string, script: { src: string; integrity?: string } = SCALAR_SCRIPT): string {
    return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
  </head>
  <body>
    <script id="api-reference" data-url="${escapeHtml(specUrl)}"></script>
    <script src="${escapeHtml(script.src)}"${script.integrity ? ` integrity="${escapeHtml(script.integrity)}"` : ""} crossorigin="anonymous"></script>
  </body>
</html>`;
}
