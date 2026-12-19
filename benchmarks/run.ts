/**
 * Starts each server in its own process, warms it up, then measures each
 * scenario with autocannon. Writes a Markdown table to RESULTS.md.
 *
 *   pnpm --filter resty-benchmarks bench                    # all servers, 10s per scenario
 *   DURATION=5 ONLY=v3,hono pnpm --filter resty-benchmarks bench
 *
 * CI settings:
 *   OUTPUT=out.md          write the table there instead of RESULTS.md
 *   MIN_RATIO_VS_HONO=0.35 exit 1 if resty v3 falls below this share of Hono's
 *                          req/s in any scenario. Ratios hold steadier across
 *                          machines than absolute numbers, so they catch regressions.
 */
import autocannon from "autocannon";
import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync } from "node:fs";
import os from "node:os";

const servers: { name: string; key: string; file: string; tsconfig: string; env?: Record<string, string> }[] = [
    { name: "resty v3", key: "v3", file: "servers/v3.ts", tsconfig: "tsconfig.json" },
    {
        name: "resty v3 (requestScope off)",
        key: "v3-noscope",
        file: "servers/v3.ts",
        tsconfig: "tsconfig.json",
        env: { REQUEST_SCOPE: "off" },
    },
    { name: "Hono", key: "hono", file: "servers/hono.ts", tsconfig: "tsconfig.json" },
    { name: "Fastify", key: "fastify", file: "servers/fastify.ts", tsconfig: "tsconfig.json" },
    { name: "Express 5", key: "express", file: "servers/express.ts", tsconfig: "tsconfig.json" },
    { name: "resty v2 (Express)", key: "v2", file: "servers/v2.ts", tsconfig: "tsconfig.legacy.json" },
    { name: "NestJS (Express)", key: "nest", file: "servers/nest.ts", tsconfig: "tsconfig.legacy.json" },
];

const scenarios = [
    { name: "GET /hello (JSON)", path: "/hello", method: "GET" as const },
    {
        name: "POST /users (validated body)",
        path: "/users",
        method: "POST" as const,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Ada", email: "ada@example.com" }),
        expectStatus: 201,
    },
];

const duration = Number(process.env.DURATION ?? 10);
const connections = Number(process.env.CONNECTIONS ?? 50);
const only = process.env.ONLY?.split(",");

function start(file: string, tsconfig: string, port: number, env: Record<string, string> = {}): Promise<ChildProcess> {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, ["--import", "tsx", file], {
            env: { ...process.env, ...env, PORT: String(port), TSX_TSCONFIG_PATH: tsconfig, NODE_ENV: "production" },
            stdio: ["ignore", "pipe", "inherit"],
        });
        const timer = setTimeout(() => reject(new Error(`${file} did not start`)), 20_000);
        child.stdout!.on("data", (chunk: Buffer) => {
            if (chunk.toString().includes(`ready ${port}`)) {
                clearTimeout(timer);
                resolve(child);
            }
        });
        child.on("exit", (code) => reject(new Error(`${file} exited with ${code}`)));
    });
}

async function measure(port: number, s: (typeof scenarios)[number], seconds: number) {
    const result = await autocannon({
        url: `http://127.0.0.1:${port}${s.path}`,
        method: s.method,
        headers: s.headers,
        body: s.body,
        connections,
        duration: seconds,
    });
    const expected = s.expectStatus ?? 200;
    const bad = result.non2xx + result.errors + result.timeouts;
    if (bad > 0) throw new Error(`${s.name}: ${bad} failed requests`);
    if (expected !== 200 && result["2xx"] === 0) throw new Error(`${s.name}: no successful responses`);
    return { rps: result.requests.average, p99: result.latency.p99 };
}

const rows: string[] = [];
const results: Record<string, { rps: number; p99: number }[]> = {};
let port = 4100;
for (const server of servers) {
    if (only && !only.includes(server.key)) continue;
    const child = await start(server.file, server.tsconfig, ++port, server.env);
    try {
        results[server.name] = [];
        for (const scenario of scenarios) {
            await measure(port, scenario, 2); // warm-up
            const r = await measure(port, scenario, duration);
            results[server.name]!.push(r);
            console.log(`${server.name.padEnd(28)} ${scenario.name.padEnd(30)} ${Math.round(r.rps)} req/s  p99 ${r.p99} ms`);
        }
    } finally {
        child.kill();
    }
}

const header = `| Server | ${scenarios.map((s) => `${s.name} req/s | p99 ms`).join(" | ")} |`;
const divider = `| --- | ${scenarios.map(() => "---: | ---:").join(" | ")} |`;
for (const [name, r] of Object.entries(results).sort((a, b) => b[1][0]!.rps - a[1][0]!.rps)) {
    rows.push(`| ${name} | ${r.map((x) => `${Math.round(x.rps).toLocaleString("en-US")} | ${x.p99}`).join(" | ")} |`);
}

const cpu = os.cpus()[0]?.model ?? "unknown CPU";
const md = `# Benchmark results

${connections} connections, ${duration}s per scenario after a 2s warm-up, one Node ${process.version} process per
server, on ${os.cpus().length}x ${cpu}. Every server validates the POST body with the same Zod schema.
Numbers vary by machine: compare rows, not absolutes.

${header}
${divider}
${rows.join("\n")}

Generated by \`pnpm --filter resty-benchmarks bench\` on ${new Date().toISOString().slice(0, 10)}.
`;
writeFileSync(process.env.OUTPUT ?? new URL("./RESULTS.md", import.meta.url), md);
console.log("\n" + md);

const minRatio = Number(process.env.MIN_RATIO_VS_HONO ?? 0);
if (minRatio > 0) {
    const v3 = results["resty v3"];
    const hono = results["Hono"];
    if (!v3 || !hono) throw new Error("MIN_RATIO_VS_HONO needs both v3 and hono in ONLY");
    let failed = false;
    scenarios.forEach((s, i) => {
        const ratio = v3[i]!.rps / hono[i]!.rps;
        const ok = ratio >= minRatio;
        failed ||= !ok;
        console.log(`${ok ? "ok  " : "FAIL"} ${s.name}: resty v3 at ${(ratio * 100).toFixed(0)}% of Hono (minimum ${minRatio * 100}%)`);
    });
    if (failed) process.exit(1);
}
