# @restyjs/core/testing

Guide: [Testing](/guide/testing).

## `testApp(options, test?)`

```ts
function testApp<C>(options: RestyOptions<C>, test?: TestAppOptions): Promise<TestApp<C>>
```

Builds the app with test overrides, runs its `onInit()` hooks, and returns a typed in-memory client.

### `TestAppOptions`

| Option | |
| --- | --- |
| `overrides` | `Provider[]` that replace the app's own, e.g. a fake repository |
| `headers` | Sent with every client request |

### `TestApp<C>`

| Member | |
| --- | --- |
| `app` | The `RestyApp` |
| `client` | Typed client calling the app in memory. Needs controllers as a record |
| `as(headers)` | A client that also sends these headers |
| `request(path, init?)` | Raw request to the app; returns a `Response` |
| `get(token)` | The instance the app uses for a token |
| `close()` | Runs `onDestroy()` hooks |
| `[Symbol.asyncDispose]` | So `await using t = await testApp(...)` closes it for you |
