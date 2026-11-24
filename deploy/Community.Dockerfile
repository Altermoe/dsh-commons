FROM node:26.13.1-bookworm-slim@sha256:5df79989ed685e09f0a98019db4cebfb22fb9df1a53c0161664a011f7ff6b0f1 AS workspace
WORKDIR /workspace
RUN npm install --global pnpm@10.34.9
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/node-server/package.json apps/node-server/package.json
COPY packages/protocol/package.json packages/protocol/package.json
COPY packages/im-adapter/package.json packages/im-adapter/package.json
COPY packages/sdk/package.json packages/sdk/package.json
COPY packages/dsh-adapter/package.json packages/dsh-adapter/package.json
COPY plugins/dsh-plugin/package.json plugins/dsh-plugin/package.json

FROM workspace AS dependencies
RUN pnpm --filter @dsh-commons/node-server... install --prod --frozen-lockfile

FROM workspace AS build
RUN pnpm --filter @dsh-commons/node-server... install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages/protocol packages/protocol
COPY packages/im-adapter packages/im-adapter
COPY packages/sdk packages/sdk
COPY apps/node-server apps/node-server
RUN pnpm --filter @dsh-commons/node-server... build

FROM node:26.13.1-bookworm-slim@sha256:5df79989ed685e09f0a98019db4cebfb22fb9df1a53c0161664a011f7ff6b0f1
ENV NODE_ENV=production
RUN mkdir -p /data && chown node:node /data
COPY --from=dependencies /workspace/ /app/
COPY --from=build /workspace/packages/protocol/dist /app/packages/protocol/dist
COPY --from=build /workspace/packages/im-adapter/dist /app/packages/im-adapter/dist
COPY --from=build /workspace/packages/sdk/dist /app/packages/sdk/dist
COPY --from=build /workspace/apps/node-server/dist /app/apps/node-server/dist
WORKDIR /app/apps/node-server
USER node
CMD ["node", "dist/main.js"]
