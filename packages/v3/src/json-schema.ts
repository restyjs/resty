import type { StandardSchemaV1 } from "./standard-schema";

export type JSONSchema = Record<string, unknown>;

/** A schema's own JSON Schema converter, from the Standard JSON Schema spec (Zod 4 implements it). */
interface StandardJSONSchemaProps {
    jsonSchema?: {
        input: (options: { target: string }) => JSONSchema;
        output: (options: { target: string }) => JSONSchema;
    };
}

/** Turns a schema into JSON Schema yourself, for libraries without Standard JSON Schema support. */
export type JSONSchemaConverter = (schema: StandardSchemaV1, io: "input" | "output") => JSONSchema | undefined;

/**
 * Gets JSON Schema (draft 2020-12) for a schema: from `convert` when given, else
 * from the schema's Standard JSON Schema converter, else `{}` (any value).
 */
export function toJSONSchema(
    schema: StandardSchemaV1,
    io: "input" | "output",
    convert?: JSONSchemaConverter,
): JSONSchema {
    let result = convert?.(schema, io);
    if (!result) {
        const standard = (schema["~standard"] as StandardSchemaV1.Props & StandardJSONSchemaProps).jsonSchema;
        try {
            result = standard?.[io]({ target: "draft-2020-12" });
        } catch {
            result = undefined; // the library can't express this schema in JSON Schema
        }
    }
    if (!result) return {};
    const { $schema: _ignored, ...rest } = result;
    return rest;
}
