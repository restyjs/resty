# Dependency injection

Guide: [Dependency injection](/guide/dependency-injection).

## `inject(token)`

```ts
function inject<T>(token: Token<T>): T
```

Returns the app's instance for a class or `InjectionToken`, creating it on first use. Call it in a field
initializer or constructor of a class the container creates, or anywhere during a request (needs request scope,
on by default). Elsewhere it throws with an explanation.

## `InjectionToken<T>`

```ts
const CONFIG = new InjectionToken<Config>("config");
```

A typed key for values that aren't classes. `description` is used in error messages.

## `Provider<T>`

```ts
type Provider<T> =
    | { provide: Token<T>; useValue: T }
    | { provide: Token<T>; useFactory: () => T }
    | { provide: Token<T>; useClass: Constructor<T> };
```

A factory can call `inject()` for its own dependencies.

## `Container`

| Member | |
| --- | --- |
| `new Container(providers?)` | Created for you by `resty()`; reach it as `app.container` |
| `resolve(token)` | The instance for a token |
| `init()` | Calls `onInit()` on every created instance, dependencies first, one at a time |
| `destroy()` | Calls `onDestroy()` in reverse creation order. Runs every hook even if one fails, then throws the first error |

## Lifecycle interfaces

```ts
interface OnInit { onInit(): void | Promise<void> }
interface OnDestroy { onDestroy(): void | Promise<void> }
```

## Types

`Token<T>` is `Constructor<T> | InjectionToken<T>`. `Constructor<T>` is `new (...args) => T`.
