# Releasing resty v3

The v3 workspace package (`@restyjs/v3`) is published as **`@restyjs/core` 3.x**. The starter (`packages/create-resty`) is published as **`@restyjs/create`**. `scripts/release-v3.mjs` stages both packages under `.release/` with their public names. The [Release v3](../../.github/workflows/release-v3.yml) workflow builds them, tests them and publishes them.

Pre-releases such as `3.0.0-rc.1` go to the `next` dist-tag. Stable versions go to `latest`; v2 stays installable as `@restyjs/core@2`.

## How publishing is authenticated

The workflow uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers), so npm accepts a short-lived OIDC token from GitHub Actions instead of a stored npm token. We switched because npm is [phasing out](https://github.blog/changelog/2026-07-08-npm-install-time-security-and-gat-bypass2fa-deprecation/) direct publishing with 2FA-bypass tokens. Trusted publishing also attaches provenance automatically.

Every package must trust this exact publisher:

| Field             | Value            |
| ----------------- | ---------------- |
| Organization/user | `restyjs`        |
| Repository        | `resty`          |
| Workflow filename | `release-v3.yml` |
| Environment       | `npm`            |

## One-time setup

Trusted publishing can only be configured for a package that already exists on npm. `@restyjs/core` already exists. `@restyjs/create` does not exist until its first version is published, so that version is published by hand once.

1. **Publish the first `@restyjs/create` from your machine.** You need to be logged in to npm with 2FA: run `npm whoami`, or `npm login` if that fails.

    ```sh
    pnpm install
    node scripts/release-v3.mjs 3.0.0-rc.1 --only create --publish
    ```

2. **Add the trusted publisher to both packages.** On npmjs.com, open each package's **Settings**, find **Trusted Publisher** and choose **GitHub Actions**. Enter the values in the table above.

    Or use npm 11.15 or later:

    ```sh
    npm trust github @restyjs/core   --repo restyjs/resty --file release-v3.yml --env npm --allow-publish
    npm trust github @restyjs/create --repo restyjs/resty --file release-v3.yml --env npm --allow-publish
    ```

    A new trust configuration expires unless it publishes successfully within 2 days, so run the release soon after adding it.

3. **Optional: lock tokens out.** Once a release has gone through, set each package's **Publishing access** to "Require two-factor authentication and disallow tokens". Trusted publishing keeps working. You can also delete the old `NPM_TOKEN` repository secret, because the workflow no longer reads it.

## Cutting a release

1. Update `packages/v3/CHANGELOG.md`.
2. Start **Actions → Release v3 → Run workflow** with the version, for example `3.0.0-rc.2`. Pushing a `v3.*` tag also starts it.
3. Check the result:

    ```sh
    npm view @restyjs/core dist-tags
    npm view @restyjs/create dist-tags
    ```

If a version is already on npm, the script skips that package. So if a release fails partway through, re-running it with the same version publishes only what is missing.

## After 3.0.0: deprecate the v2 plugins

The v2 plugin packages have no v3 versions: everything moved into `@restyjs/core`. Some of them were published as
3.0.0 during the 2026-01 v2 refresh, which makes them look like they belong with Resty 3, so mark them deprecated.
Installs keep working; npm only prints the message. Run this once, logged in as an owner (`npm login`):

```sh
npm deprecate "@restyjs/jwt@*" "Resty v2 plugin, security fixes only. In Resty 3 use the jwt() guard in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/argon2@*" "Resty v2 plugin, security fixes only. In Resty 3 use @restyjs/core/password: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/config@*" "Resty v2 plugin, security fixes only. In Resty 3 use loadEnv() in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/cache@*" "Resty v2 plugin, security fixes only. In Resty 3 use cache() in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/rate-limit@*" "Resty v2 plugin, security fixes only. In Resty 3 use rateLimit() in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/validation@*" "Resty v2 plugin, security fixes only. In Resty 3 use route schemas in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/openapi@*" "Resty v2 plugin, security fixes only. In Resty 3 use the built-in OpenAPI in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/postman@*" "Resty v2 plugin, security fixes only. In Resty 3 use @restyjs/core's /openapi.json, which Postman imports: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/testing@*" "Resty v2 plugin, security fixes only. In Resty 3 use @restyjs/core/testing: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/prisma@*" "Resty v2 plugin, security fixes only. In Resty 3 use a service with onInit/onDestroy in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/typeorm@*" "Resty v2 plugin, security fixes only. In Resty 3 use a service with onInit/onDestroy in @restyjs/core: https://restyjs.github.io/docs/migration"
npm deprecate "@restyjs/cli@*" "Resty v2 plugin, security fixes only. In Resty 3 use npm create @restyjs: https://restyjs.github.io/docs/migration"
```

`npm deprecate "<pkg>@*" ""` undoes it. Do not deprecate `@restyjs/core`: its v2 line stays installable as `@restyjs/core@2`.
