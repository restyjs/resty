import { HttpError, InjectionToken, inject, jwt } from "@restyjs/v3";
import { hashPassword, verifyPassword } from "@restyjs/v3/password";
import { eq } from "drizzle-orm";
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

/**
 * Routes behind this guard need `Authorization: Bearer <token from /auth/login>`. The secret comes from
 * the container when a token is first signed or checked, so tests and deploys can each provide their own.
 */
export const auth = jwt<User>({
    secret: () => inject(AuthOptions).jwtSecret,
    issuer: "bookmarks",
    realm: "bookmarks",
    user: (claims) => (claims.sub ? { id: Number(claims.sub), email: String(claims.email) } : undefined),
});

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
        const expiresIn = this.options.tokenTtl ?? 3600;
        return { token: await auth.sign({ sub: String(user.id), email: user.email }, { expiresIn }), expiresIn };
    }
}
