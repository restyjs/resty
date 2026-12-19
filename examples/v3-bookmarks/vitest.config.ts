import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        // Every test registers and logs in; keep the login throttle out of the way.
        env: { AUTH_RATE_LIMIT: "1000" },
        // scrypt at OWASP strength takes a moment per password.
        testTimeout: 20_000,
    },
});
