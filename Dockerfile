# NEXUS-ID demo topology image (V5, revised V6). One image, five
# entrypoints — the app, the OIDC provider, and the three simulated
# clients are all Node processes in this repo. NOT VERIFIED in the
# authoring sandbox (no Docker available there); see docs/deployment.md
# for the verified process-based runner (scripts/run-all.mjs).
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# npm run build generates BOTH Prisma clients (SQLite + PostgreSQL,
# ADR-0013) and the production Next.js build.
RUN npm run build
ENV NODE_ENV=production APP_ENV=development
EXPOSE 3100 4100 4101 4102 4103
# Run as the image's unprivileged user. The baked-in demo key file
# (oidc/keys/jwks.json) is only read at runtime in this demo topology;
# production images must provision keys via a KMS/secret store instead
# (docs/key-management.md).
USER node
CMD ["node", "scripts/run-all.mjs"]
