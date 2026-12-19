/** A key for a dependency that is not a class, such as a config object. */
export class InjectionToken<T> {
    declare readonly __type?: T;
    constructor(public readonly description: string) {}
    toString(): string {
        return `InjectionToken(${this.description})`;
    }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Constructor<T = unknown> = new (...args: any[]) => T;
export type Token<T = unknown> = Constructor<T> | InjectionToken<T>;

export type Provider<T = unknown> =
    | { provide: Token<T>; useValue: T }
    | { provide: Token<T>; useFactory: () => T }
    | { provide: Token<T>; useClass: Constructor<T> };

let active: Container | undefined;

function name(token: Token): string {
    return token instanceof InjectionToken ? token.toString() : token.name;
}

/**
 * A small singleton container. Classes need no decorator and no
 * reflect-metadata: they ask for what they need with `inject()` in a field
 * initializer or constructor.
 */
export class Container {
    private readonly instances = new Map<Token, unknown>();
    private readonly providers = new Map<Token, Provider>();
    private readonly resolving = new Set<Token>();

    constructor(providers: Provider[] = []) {
        for (const p of providers) this.providers.set(p.provide, p);
    }

    resolve<T>(token: Token<T>): T {
        if (this.instances.has(token)) return this.instances.get(token) as T;
        if (this.resolving.has(token)) {
            const chain = [...this.resolving, token].map(name).join(" -> ");
            throw new Error(`Circular dependency: ${chain}`);
        }

        const provider = this.providers.get(token) as Provider<T> | undefined;
        let create: () => T;
        if (provider && "useValue" in provider) {
            create = () => provider.useValue;
        } else if (provider && "useFactory" in provider) {
            create = provider.useFactory;
        } else if (provider && "useClass" in provider) {
            create = () => new provider.useClass();
        } else if (typeof token === "function") {
            create = () => new token();
        } else {
            throw new Error(`No provider for ${name(token)}`);
        }

        this.resolving.add(token);
        const previous = active;
        // inject() needs to know which container is building the current class.
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        active = this;
        try {
            const instance = create();
            this.instances.set(token, instance);
            return instance;
        } finally {
            active = previous;
            this.resolving.delete(token);
        }
    }
}

/**
 * Gets a dependency from the container that is building the current class.
 *
 * ```ts
 * class TodoController {
 *   private todos = inject(TodoService);
 * }
 * ```
 */
export function inject<T>(token: Token<T>): T {
    if (!active) {
        throw new Error(
            `inject(${name(token)}) was called outside of resty's container. ` +
                "Call it in a field initializer or constructor of a class that resty creates.",
        );
    }
    return active.resolve(token);
}
