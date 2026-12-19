# @restyjs/core/password

Guide: [Passwords](../auth.md#passwords). New in rc.2; the hash format is stable, options may grow.

| Function | |
| --- | --- |
| `hashPassword(password, options?)` | `Promise<string>`: a scrypt hash with a fresh random salt, `scrypt$N$r$p$salt$hash` |
| `verifyPassword(password, stored)` | `Promise<boolean>`, in constant time. `false` for anything that isn't one of these hashes |
| `needsRehash(stored, options?)` | `true` when the hash used weaker settings than `options` (default: the current defaults), or isn't a scrypt hash from this module |

## `PasswordOptions`

| Option | Default | |
| --- | --- | --- |
| `N` | 2^17 | CPU and memory cost, a power of two (OWASP's recommendation) |
| `r` | 8 | Block size |
| `p` | 1 | Parallelism |
