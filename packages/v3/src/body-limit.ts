import type { Context as HonoContext } from "hono";
import { HttpError } from "./errors";

const tooLarge = (limit: number) => new HttpError(413, "Content Too Large", { limit });

/**
 * Enforces a body size limit before anything reads the body: by Content-Length
 * when sent, otherwise by counting bytes as the body streams in.
 */
export function limitBody(c: HonoContext, limit: number | false | undefined): void {
    if (limit === false || limit === undefined) return;
    // Check the header before touching `body`: on Node, reading `c.req.raw.body` builds a web stream
    // and skips the adapter's fast path for reading the whole body.
    const length = c.req.header("content-length");
    if (length !== undefined) {
        if (Number(length) > limit) throw tooLarge(limit);
        return;
    }
    if (!c.req.raw.body) return;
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
