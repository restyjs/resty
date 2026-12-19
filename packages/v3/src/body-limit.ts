import type { Context as HonoContext } from "hono";
import { HttpError } from "./errors";

const tooLarge = (limit: number) => new HttpError(413, "Payload Too Large", { limit });

/**
 * Enforces a body size limit before anything reads the body: by Content-Length
 * when sent, otherwise by counting bytes as the body streams in.
 */
export function limitBody(c: HonoContext, limit: number | false | undefined): void {
    if (limit === false || limit === undefined || !c.req.raw.body) return;
    const length = c.req.header("content-length");
    if (length !== undefined) {
        if (Number(length) > limit) throw tooLarge(limit);
        return;
    }
    let seen = 0;
    const counter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            seen += chunk.byteLength;
            if (seen > limit) controller.error(tooLarge(limit));
            else controller.enqueue(chunk);
        },
    });
    c.req.raw = new Request(c.req.raw, { body: c.req.raw.body.pipeThrough(counter), duplex: "half" } as RequestInit);
}
