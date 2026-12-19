import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { Controller, EnvError, Get, Use, jwt, loadEnv, resty, type Ctx } from "./index";
import { hashPassword, needsRehash, verifyPassword } from "./password";

const SECRET = "x".repeat(32);
const auth = jwt<{ id: string }>({ secret: SECRET, issuer: "resty", audience: "api", user: (c) => (c.sub ? { id: c.sub } : undefined) });

@Controller("/me")
@Use(auth)
class Me {
    @Get()
    show(ctx: Ctx) {
        return auth.user(ctx);
    }
}

describe("jwt()", () => {
    const app = resty({ controllers: [Me], openapi: { info: { title: "t", version: "1" } } });
    const call = (token?: string) => app.fetch(new Request("http://x/me", token ? { headers: { authorization: `Bearer ${token}` } } : {}));

    it("signs tokens that its guard accepts", async () => {
        const token = await auth.sign({ sub: "ada" });
        const res = await call(token);
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ id: "ada" });
        const claims = await auth.verify(token);
        expect(claims).toMatchObject({ sub: "ada", iss: "resty", aud: "api" });
        expect(claims!.exp! - claims!.iat!).toBe(3600);
    });

    it("rejects missing, expired, foreign and tampered tokens", async () => {
        expect((await call()).status).toBe(401);
        expect((await call(await auth.sign({ sub: "ada" }, { expiresIn: -10 }))).status).toBe(401);
        const other = jwt({ secret: "y".repeat(32), issuer: "resty", audience: "api" });
        expect((await call(await other.sign({ sub: "ada" }))).status).toBe(401);
        const wrongAudience = jwt({ secret: SECRET, issuer: "resty", audience: "admin" });
        expect((await call(await wrongAudience.sign({ sub: "ada" }))).status).toBe(401);
        const noUser = await auth.sign({});
        expect((await call(noUser)).status).toBe(401);
        const [h, , s] = (await auth.sign({ sub: "ada" })).split(".");
        const forged = `${h}.${btoa(JSON.stringify({ sub: "root", iss: "resty", aud: "api", exp: 9e9 })).replace(/=+$/, "")}.${s}`;
        expect((await call(forged)).status).toBe(401);
        expect(await auth.verify("nonsense")).toBeUndefined();
    });

    it("documents a JWT bearer scheme", async () => {
        const doc = (await (await app.fetch(new Request("http://x/openapi.json"))).json()) as {
            components: { securitySchemes: Record<string, unknown> };
        };
        expect(doc.components.securitySchemes.bearer).toEqual({ type: "http", scheme: "bearer", bearerFormat: "JWT" });
    });

    it("refuses short secrets", async () => {
        expect(() => jwt({ secret: "short" })).toThrow(/32 bytes/);
        await expect(jwt({ secret: () => "short" }).sign({})).rejects.toThrow(/32 bytes/);
    });

    it("resolves a lazy secret when used", async () => {
        let secret = SECRET;
        const lazy = jwt({ secret: () => secret });
        const token = await lazy.sign({ sub: "ada" });
        expect((await lazy.verify(token))?.sub).toBe("ada");
        secret = "z".repeat(32);
        expect(await lazy.verify(token)).toBeUndefined();
    });

    it("verifies with a public key and signs with the private key", async () => {
        const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
        const pair = jwt({
            alg: "ES256",
            publicKey: publicKey.export({ format: "pem", type: "spki" }).toString(),
            privateKey: privateKey.export({ format: "pem", type: "pkcs8" }).toString(),
        });
        const token = await pair.sign({ sub: "ada" });
        expect((await pair.verify(token))?.sub).toBe("ada");
        const verifyOnly = jwt({ alg: "ES256", publicKey: publicKey.export({ format: "pem", type: "spki" }).toString() });
        expect((await verifyOnly.verify(token))?.sub).toBe("ada");
        await expect(verifyOnly.sign({})).rejects.toThrow(/privateKey/);
    });
});

describe("password", () => {
    it("hashes, verifies and flags weak or foreign hashes", async () => {
        const fast = { N: 2 ** 10 };
        const stored = await hashPassword("correct horse", fast);
        expect(stored).toMatch(/^scrypt\$1024\$8\$1\$/);
        expect(await verifyPassword("correct horse", stored)).toBe(true);
        expect(await verifyPassword("wrong", stored)).toBe(false);
        expect(await hashPassword("correct horse", fast)).not.toBe(stored); // fresh salt
        expect(needsRehash(stored)).toBe(true);
        expect(needsRehash(stored, fast)).toBe(false);
        expect(needsRehash("$argon2id$v=19$m=65536,t=3,p=4$abc$def")).toBe(true);
        expect(await verifyPassword("x", "$argon2id$v=19$m=65536,t=3,p=4$abc$def")).toBe(false);
        expect(await verifyPassword("x", "scrypt$99999999999$8$1$YQ$YQ")).toBe(false);
    });

    it("uses the OWASP cost by default", async () => {
        const stored = await hashPassword("pw");
        expect(stored.startsWith(`scrypt$${2 ** 17}$8$1$`)).toBe(true);
        expect(await verifyPassword("pw", stored)).toBe(true);
        expect(needsRehash(stored)).toBe(false);
    });
});

describe("loadEnv()", () => {
    const Env = z.object({ PORT: z.coerce.number().default(3000), DATABASE_URL: z.url(), DEBUG: z.stringbool().default(false) });

    it("parses and coerces variables", () => {
        expect(loadEnv(Env, { source: { DATABASE_URL: "postgres://db/app", DEBUG: "true" } })).toEqual({
            PORT: 3000,
            DATABASE_URL: "postgres://db/app",
            DEBUG: true,
        });
    });

    it("lists every problem at once", () => {
        try {
            loadEnv(Env, { source: { PORT: "abc" } });
            expect.unreachable();
        } catch (error) {
            expect(error).toBeInstanceOf(EnvError);
            expect((error as EnvError).issues.map((i) => i.path).sort()).toEqual(["DATABASE_URL", "PORT"]);
            expect((error as Error).message).toMatch(/^Invalid environment:\n {2}/);
        }
    });

    it("loads a dotenv file without overriding the real environment", () => {
        const dir = mkdtempSync(join(tmpdir(), "resty-env-"));
        writeFileSync(join(dir, ".env"), "RESTY_TEST_A=file\nRESTY_TEST_B=file\n");
        process.env.RESTY_TEST_A = "shell";
        const env = loadEnv(z.object({ RESTY_TEST_A: z.string(), RESTY_TEST_B: z.string() }), { file: join(dir, ".env") });
        expect(env).toEqual({ RESTY_TEST_A: "shell", RESTY_TEST_B: "file" });
        // A missing file is fine.
        expect(() => loadEnv(z.object({}), { file: join(dir, "missing.env") })).not.toThrow();
        delete process.env.RESTY_TEST_A;
        delete process.env.RESTY_TEST_B;
    });
});
