import { sign as signJwt, verify as verifyJwt, verifyWithJwks } from "hono/jwt";
import { bearer, type Guard } from "./auth";

type Awaitable<T> = T | Promise<T>;
type SymmetricAlgorithm = "HS256" | "HS384" | "HS512";
type AsymmetricAlgorithm = "RS256" | "RS384" | "RS512" | "PS256" | "PS384" | "PS512" | "ES256" | "ES384" | "ES512" | "EdDSA";
/** A secret string, a PEM key, a JWK or a WebCrypto key. */
export type JwtKey = Parameters<typeof signJwt>[1];
/** Claims in a token: registered ones (`sub`, `exp`, ...) and your own. */
export type JwtClaims = Record<string, unknown> & { sub?: string; iss?: string; aud?: string | string[]; exp?: number; iat?: number; nbf?: number };

interface JwtBaseOptions<U> {
    /** Expected `iss`; tokens without it are rejected. */
    issuer?: string;
    /** Expected `aud`; tokens without one of these are rejected. */
    audience?: string | string[];
    /** Lifetime of tokens from `sign()`, in seconds. Default 3600. */
    expiresIn?: number;
    /** Maps verified claims to your user; return undefined to reject. Defaults to the claims. */
    user?: (claims: JwtClaims) => Awaitable<U | null | undefined | false>;
    /** Security scheme name in the OpenAPI document. Default `bearer`. */
    name?: string;
    realm?: string;
}

/** A value, or a function that returns it when first needed, e.g. `() => inject(Config).jwtSecret`. */
export type Lazy<T> = T | (() => T);

/** Tokens signed and verified with one shared secret. */
export interface JwtSecretOptions<U> extends JwtBaseOptions<U> {
    /** At least 32 bytes; generate one with `openssl rand -base64 48`. */
    secret: Lazy<string>;
    alg?: SymmetricAlgorithm;
}

/** Tokens signed with a private key and verified with its public key. */
export interface JwtKeyPairOptions<U> extends JwtBaseOptions<U> {
    alg: AsymmetricAlgorithm;
    publicKey: Lazy<JwtKey>;
    /** Needed only to `sign()`. */
    privateKey?: Lazy<JwtKey>;
}

/** Tokens issued by an identity provider (Auth0, Clerk, Cognito, Entra ID, ...), verified with its published keys. */
export interface JwtJwksOptions<U> extends JwtBaseOptions<U> {
    /** The provider's JWKS endpoint, e.g. `https://example.auth0.com/.well-known/jwks.json`. */
    jwksUrl: string;
    /** Accepted algorithms. Default `["RS256"]`. */
    algorithms?: AsymmetricAlgorithm[];
}

export type JwtOptions<U> = JwtSecretOptions<U> | JwtKeyPairOptions<U> | JwtJwksOptions<U>;

export interface JwtGuard<U> extends Guard<U> {
    /** Signs a token with `iat` and `exp` (and `iss`/`aud` when configured). Not available with `jwksUrl`. */
    sign(claims: JwtClaims, options?: { expiresIn?: number }): Promise<string>;
    /** The verified claims of a token, or undefined when it is invalid, expired or for someone else. */
    verify(token: string): Promise<JwtClaims | undefined>;
}

const resolve = <T>(value: Lazy<T> | undefined): T | undefined =>
    typeof value === "function" ? (value as () => T)() : value;

/**
 * A `bearer()` guard for JSON Web Tokens, with `sign()` for issuing them. It checks the signature,
 * `exp`, `nbf` and `iat`, and `iss`/`aud` when configured. Runs on WebCrypto, so it works on every runtime.
 *
 * ```ts
 * export const auth = jwt<User>({ secret: env.JWT_SECRET, user: (claims) => ({ id: claims.sub! }) });
 *
 * const token = await auth.sign({ sub: user.id });   // at login
 *
 * // Keys can come from the container, resolved when first used:
 * jwt({ secret: () => inject(AuthConfig).secret })
 *
 * @Get("/me") @Use(auth) me(ctx: Ctx) { return auth.user(ctx); }
 * ```
 */
export function jwt<U = JwtClaims>(options: JwtOptions<U>): JwtGuard<U> {
    const expiresIn = options.expiresIn ?? 3600;
    if (!(expiresIn > 0)) throw new RangeError("jwt: expiresIn must be positive");
    const checks = {
        ...(options.issuer !== undefined && { iss: options.issuer }),
        ...(options.audience !== undefined && { aud: options.audience }),
    };

    let verifyToken: (token: string) => Promise<JwtClaims>;
    let signingKey: () => JwtKey | undefined;
    let alg: SymmetricAlgorithm | AsymmetricAlgorithm;

    if ("jwksUrl" in options) {
        const algorithms = options.algorithms ?? ["RS256"];
        alg = algorithms[0]!;
        signingKey = () => undefined;
        verifyToken = async (token) =>
            (await verifyWithJwks(token, { jwks_uri: options.jwksUrl, allowedAlgorithms: algorithms, verification: checks })) as JwtClaims;
    } else if ("secret" in options) {
        const { secret } = options;
        const checked = (value: string) => {
            if (new TextEncoder().encode(value).length < 32) throw new RangeError("jwt: secret must be at least 32 bytes");
            return value;
        };
        const resolveSecret = typeof secret === "function" ? () => checked(secret()) : ((s) => () => s)(checked(secret));
        alg = options.alg ?? "HS256";
        signingKey = resolveSecret;
        verifyToken = async (token) => (await verifyJwt(token, resolveSecret(), { alg, ...checks })) as JwtClaims;
    } else {
        const { publicKey, privateKey } = options;
        alg = options.alg;
        signingKey = () => resolve(privateKey);
        verifyToken = async (token) => (await verifyJwt(token, resolve(publicKey)!, { alg, ...checks })) as JwtClaims;
    }

    const verify = async (token: string): Promise<JwtClaims | undefined> => {
        try {
            return await verifyToken(token);
        } catch {
            return undefined;
        }
    };

    const sign = async (claims: JwtClaims, signOptions: { expiresIn?: number } = {}): Promise<string> => {
        const key = signingKey();
        if (key === undefined) throw new Error("jwt: sign() needs a secret or privateKey");
        const now = Math.floor(Date.now() / 1000);
        const audience = Array.isArray(options.audience) ? options.audience[0] : options.audience;
        return signJwt(
            {
                ...(options.issuer !== undefined && { iss: options.issuer }),
                ...(audience !== undefined && { aud: audience }),
                ...claims,
                iat: now,
                exp: now + (signOptions.expiresIn ?? expiresIn),
            },
            key,
            alg,
        );
    };

    const toUser = options.user ?? ((claims: JwtClaims) => claims as unknown as U);
    const guard = bearer<U>({
        verify: async (token) => {
            const claims = await verify(token);
            return claims ? toUser(claims) : undefined;
        },
        bearerFormat: "JWT",
        ...(options.name !== undefined && { name: options.name }),
        ...(options.realm !== undefined && { realm: options.realm }),
    });
    return Object.assign(guard, { sign, verify });
}
