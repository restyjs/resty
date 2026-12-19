import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * Password hashing with scrypt from `node:crypto`, so it needs no native addon and runs on Node,
 * Bun and Deno. Hashes are self-describing strings (`scrypt$N$r$p$salt$hash`) that carry their
 * cost parameters, so you can raise the cost later and rehash on login with `needsRehash()`.
 *
 * ```ts
 * import { hashPassword, verifyPassword, needsRehash } from "@restyjs/core/password";
 *
 * const stored = await hashPassword(password);
 * if (await verifyPassword(password, stored) && needsRehash(stored)) save(await hashPassword(password));
 * ```
 */
export interface PasswordOptions {
    /** CPU/memory cost, a power of two. Default 2^17, OWASP's recommendation. */
    N?: number;
    /** Block size. Default 8. */
    r?: number;
    /** Parallelism. Default 1. */
    p?: number;
}

const DEFAULTS = { N: 2 ** 17, r: 8, p: 1 };
const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

function derive(password: string, salt: Buffer, { N, r, p }: Required<PasswordOptions>): Promise<Buffer> {
    // scrypt needs 128 * N * r bytes; allow twice that so the default cost fits.
    const maxmem = 256 * N * r;
    return new Promise((resolve, reject) =>
        scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { N, r, p, maxmem }, (error, key) => (error ? reject(error) : resolve(key))),
    );
}

/** Hashes a password with a fresh random salt. */
export async function hashPassword(password: string, options: PasswordOptions = {}): Promise<string> {
    const cost = { ...DEFAULTS, ...options };
    const salt = randomBytes(SALT_LENGTH);
    const key = await derive(password, salt, cost);
    return `scrypt$${cost.N}$${cost.r}$${cost.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

function parse(stored: string) {
    const [kind, n, r, p, salt, hash] = stored.split("$");
    const cost = { N: Number(n), r: Number(r), p: Number(p) };
    if (kind !== "scrypt" || !salt || !hash || !Object.values(cost).every((v) => Number.isSafeInteger(v) && v > 0)) return undefined;
    // Refuse absurd costs from a tampered hash rather than allocating gigabytes.
    if (cost.N > 2 ** 22 || cost.r > 32 || cost.p > 16) return undefined;
    return { cost, salt: Buffer.from(salt, "base64url"), hash: Buffer.from(hash, "base64url") };
}

/** Checks a password against a hash from `hashPassword()`, in constant time. False for anything else. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
    const parsed = parse(stored);
    if (!parsed) return false;
    const key = await derive(password, parsed.salt, parsed.cost);
    return key.length === parsed.hash.length && timingSafeEqual(key, parsed.hash);
}

/**
 * True when a hash was made with weaker settings than `options` (default: the current defaults),
 * or isn't one of ours at all, e.g. an argon2 or bcrypt hash from before a migration.
 */
export function needsRehash(stored: string, options: PasswordOptions = {}): boolean {
    const parsed = parse(stored);
    if (!parsed) return true;
    const want = { ...DEFAULTS, ...options };
    return parsed.cost.N < want.N || parsed.cost.r < want.r || parsed.cost.p < want.p;
}
