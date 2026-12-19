# syntax=docker/dockerfile:1
# Build from the repository root, since the app uses the workspace's @restyjs/v3:
#   docker build -f examples/v3-bookmarks/Dockerfile -t bookmarks .

FROM node:24-slim AS build
WORKDIR /repo
RUN npm install -g pnpm@9.15.0
COPY . .
RUN pnpm install --frozen-lockfile --config.side-effects-cache=false --filter "v3-bookmarks-example..."
RUN pnpm --filter "v3-bookmarks-example..." run build
# A self-contained folder: the app, its migrations and production dependencies only.
RUN pnpm --filter v3-bookmarks-example deploy --prod /out

FROM node:24-slim
ENV NODE_ENV=production PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/drizzle ./drizzle
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
    CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# node is PID 1 and handles SIGTERM itself (see src/server.ts), so `docker stop` drains requests.
CMD ["node", "dist/server.js"]
