import { HttpError, InjectionToken, bearer, inject } from "@restyjs/v3";
import { eq } from "drizzle-orm";
import { sign, verify } from "hono/jwt";
import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { Database } from "./db/database";
import { users } from "./db/schema";

export interface AuthOptions {
    jwtSecret: string;
    /** Token lifetime in seconds. */
    tokenTtl?: number;
}
export const AuthOptions = new InjectionToken<AuthOptions>("AuthOptions");

export interface User {
    id: number;
    email: string;
}

// scrypt parameters from OWASP's password storage cheat sheet (N=2^17, r=8, p=1).
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 } satisfies ScryptOptions;
const KEY_LENGTH = 64;

const derive = (password: string, salt: Buffer, options: ScryptOptions) =>
    new Promise<Buffer>((resolve, reject) =>
        scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, options, (error, key) => (error ? reject(error) : resolve(key))),
    );

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password, salt, SCRYPT);
    return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
    const [kind, n, r, p, salt, hash] = stored.split("$");
    if (kind !== "scrypt" || !salt || !hash) return false;
    const expected = Buffer.from(hash, "base64url");
    const key = await derive(password, Buffer.from(salt, "base64url"), { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
    return key.length === expected.length && timingSafeEqual(key, expected);
}

// Spent on unknown emails too, so response time doesn't reveal which emails have accounts.
let dummyHash: Promise<string> | undefined;

export class AuthService {
    private readonly database = inject(Database);
    private readonly options = inject(AuthOptions);

    async register(email: string, password: string): Promise<User> {
        const passwordHash = await hashPassword(password);
        const [user] = await this.database.db
            .insert(users)
            .values({ email: email.toLowerCase(), passwordHash })
            .onConflictDoNothing({ target: users.email })
            .returning({ id: users.id, email: users.email });
        if (!user) throw new HttpError(409, "That email is already registered");
        return user;
    }

    async login(email: string, password: string): Promise<{ token: string; expiresIn: number }> {
        const [user] = await this.database.db.select().from(users).where(eq(users.email, email.toLowerCase()));
        const ok = await verifyPassword(password, user?.passwordHash ?? (await (dummyHash ??= hashPassword("dummy"))));
        if (!user || !ok) throw new HttpError(401, "Wrong email or password");
        return this.issue({ id: user.id, email: user.email });
    }

    async issue(user: User): Promise<{ token: string; expiresIn: number }> {
        const expiresIn = this.options.tokenTtl ?? 3600;
        const now = Math.floor(Date.now() / 1000);
        const token = await sign({ sub: String(user.id), email: user.email, iat: now, exp: now + expiresIn }, this.options.jwtSecret, "HS256");
        return { token, expiresIn };
    }

    /** The user for a token, or undefined when it is invalid or expired. */
    async verify(token: string): Promise<User | undefined> {
        try {
            const payload = await verify(token, this.options.jwtSecret, "HS256");
            return { id: Number(payload.sub), email: String(payload.email) };
        } catch {
            return undefined;
        }
    }
}

/** Routes behind this guard need `Authorization: Bearer <token from /auth/login>`. */
export const auth = bearer<User>({
    verify: (token) => inject(AuthService).verify(token),
    bearerFormat: "JWT",
    realm: "bookmarks",
});
