import type { ResolvedRoute } from "./app";
import type { StandardSchemaV1 } from "./standard-schema";

export interface OpenAPIOptions {
    info: { title: string; version: string; description?: string };
    /**
     * Turns a schema into JSON Schema. Standard Schema does not cover this, so
     * pass your library's converter, e.g. `(s) => z.toJSONSchema(s)` for Zod 4.
     * Without it, schemas show up as `{}`.
     */
    toJSONSchema?: (schema: StandardSchemaV1) => Record<string, unknown>;
}

type JSONSchema = Record<string, unknown>;

function pathParams(path: string): string[] {
    return [...path.matchAll(/:([A-Za-z0-9_]+)/g)].map((m) => m[1]!);
}

/** Builds an OpenAPI 3.1 document from resty's resolved routes. */
export function buildOpenAPI(routes: ResolvedRoute[], options: OpenAPIOptions): Record<string, unknown> {
    const convert = (schema: StandardSchemaV1 | undefined): JSONSchema | undefined =>
        schema ? (options.toJSONSchema?.(schema) ?? {}) : undefined;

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
                [status]: {
                    description: "Success",
                    ...(o.response && { content: { "application/json": { schema: convert(o.response) } } }),
                },
                ...((o.params || o.query || o.body || o.headers) && {
                    "400": { description: "Validation failed" },
                }),
            },
        };
        (paths[openapiPath] ??= {})[route.method.toLowerCase()] = operation;
    }

    return { openapi: "3.1.0", info: options.info, paths };
}
