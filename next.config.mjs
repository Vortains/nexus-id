import path from "path";
import { fileURLToPath } from "url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack(config, { isServer }) {
    if (isServer) {
      // V6 (ADR-0013): the PostgreSQL Prisma client is generated into
      // generated/pg-client (outside node_modules, so Next would try to
      // bundle it — webpack bundling breaks Prisma's engine resolution,
      // which is path-based). Treat it as an external CommonJS module,
      // exactly how @prisma/client itself is handled, and let Node load
      // it from disk at runtime.
      const existing = Array.isArray(config.externals) ? config.externals : [config.externals].filter(Boolean);
      config.externals = [
        ...existing,
        ({ request }, callback) => {
          if (request && (request.endsWith("generated/pg-client") || request.includes("generated/pg-client/"))) {
            return callback(null, `commonjs ${path.join(projectRoot, "generated", "pg-client")}`);
          }
          return callback();
        },
      ];
    }
    return config;
  },
};

export default nextConfig;
