import { Controller, Get, HttpError, Post, Use, inject, rateLimit, type Ctx } from "@restyjs/v3";
import { z } from "zod";
import { AuthService, auth } from "./auth";
import { Database } from "./db/database";

const Credentials = z.object({
    email: z.email().max(254),
    // NIST SP 800-63B: at least 8 characters, long passphrases allowed, no composition rules.
    password: z.string().min(8).max(128),
});
const Token = z.object({ token: z.string(), expiresIn: z.number().int() });

const routes = {
    register: { body: Credentials, response: z.object({ id: z.number().int(), email: z.string() }), status: 201, summary: "Create an account" },
    login: { body: Credentials, response: Token, summary: "Exchange email and password for a token" },
};

// Slows down password guessing: 10 attempts per minute per client IP. Behind a load balancer, set
// TRUSTED_PROXIES to the number of proxies in front of the app so the real client IP is used.
const throttle = rateLimit({
    limit: Number(process.env.AUTH_RATE_LIMIT ?? 10),
    window: 60,
    name: "auth",
    trustProxy: Number(process.env.TRUSTED_PROXIES ?? 0),
});

@Controller("/auth", { tags: ["auth"] })
export class AuthController {
    private readonly auth = inject(AuthService);

    @Post("/register", routes.register)
    @Use(throttle)
    register({ body }: Ctx<typeof routes.register>) {
        return this.auth.register(body.email, body.password);
    }

    @Post("/login", routes.login)
    @Use(throttle)
    login({ body }: Ctx<typeof routes.login>) {
        return this.auth.login(body.email, body.password);
    }

    @Get("/me", { summary: "The signed-in user", response: z.object({ id: z.number().int(), email: z.string() }) })
    @Use(auth)
    me(ctx: Ctx) {
        return auth.user(ctx);
    }
}

@Controller("", { tags: ["health"] })
export class HealthController {
    private readonly database = inject(Database);

    /** Liveness: the process is up. */
    @Get("/health")
    health() {
        return { status: "ok" };
    }

    /** Readiness: the database answers. Load balancers should route here. */
    @Get("/ready")
    async ready() {
        try {
            await this.database.ping();
        } catch {
            throw new HttpError(503, "Database unavailable");
        }
        return { status: "ready" };
    }
}
