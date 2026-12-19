/** One server-sent event, with its `data` lines joined and parsed as JSON when possible. */
export interface ParsedEvent {
    event: string;
    data: unknown;
}

/**
 * Reads server-sent events from a response body. Leaving the loop, or aborting
 * `signal`, cancels the body. Runtime-neutral.
 */
export async function* parseSse(body: ReadableStream, signal?: AbortSignal): AsyncGenerator<ParsedEvent> {
    const reader = body.pipeThrough(new TextDecoderStream()).getReader();
    const stop = () => void reader.cancel().catch(() => undefined);
    signal?.addEventListener("abort", stop, { once: true });
    let buffer = "";
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += value;
            let boundary: number;
            while ((boundary = buffer.search(/\r?\n\r?\n/)) !== -1) {
                const block = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
                let event = "message";
                const data: string[] = [];
                for (const line of block.split(/\r?\n/)) {
                    if (line.startsWith(":")) continue;
                    const colon = line.indexOf(":");
                    const field = colon === -1 ? line : line.slice(0, colon);
                    const val = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
                    if (field === "event") event = val;
                    else if (field === "data") data.push(val);
                }
                if (data.length === 0) continue;
                const raw = data.join("\n");
                let parsed: unknown;
                try {
                    parsed = JSON.parse(raw);
                } catch {
                    parsed = raw;
                }
                yield { event, data: parsed };
            }
        }
    } finally {
        signal?.removeEventListener("abort", stop);
        await reader.cancel().catch(() => undefined);
    }
}
