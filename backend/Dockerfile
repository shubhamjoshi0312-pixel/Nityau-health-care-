# =============================================================================
# NityaAyu Healthcare Clinical Backend — Production Multi-Stage Dockerfile
# Target Platform: Google Cloud Run / Containerized HTTPS Hosting
# Runtime: Node.js 22 LTS (Debian Bookworm Slim) + Prisma Client (OpenSSL 3)
# Security: Zero embedded secrets, non-root execution (uid/gid 1000:node)
# =============================================================================

# -----------------------------------------------------------------------------
# Stage 1: Build Stage (Install all dependencies, generate Prisma Client, compile TS)
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS builder

RUN apt-get update -y && \
    apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

# Copy package manifests first for deterministic layer caching
COPY package.json package-lock.json ./

# Install full dependencies (including devDependencies for TypeScript compilation)
RUN npm ci --include=dev

# Copy Prisma schema, migrations, TypeScript configs, build script, and source code
COPY prisma ./prisma
COPY scripts ./scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src

# Generate Prisma Client and compile TypeScript -> dist/
RUN npm run build

# Prune devDependencies while retaining generated @prisma/client and runtime packages
RUN npm prune --omit=dev

# -----------------------------------------------------------------------------
# Stage 2: Production Runtime Stage (Minimal footprint, non-root user)
# -----------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runner

RUN apt-get update -y && \
    apt-get install -y --no-install-recommends openssl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

# Default safe production runtime environment variables (no secrets embedded)
ENV NODE_ENV=production
ENV PORT=8080

# Copy production node_modules (with generated Prisma Client), compiled dist/, and Prisma schema/migrations
COPY --from=builder --chown=node:node /usr/src/app/package.json ./package.json
COPY --from=builder --chown=node:node /usr/src/app/node_modules ./node_modules
COPY --from=builder --chown=node:node /usr/src/app/prisma ./prisma
COPY --from=builder --chown=node:node /usr/src/app/dist ./dist

# Run strictly as non-root user (built-in 'node' user, UID 1000)
USER node

EXPOSE 8080

# Start the compiled NityaAyu Express server (binds to 0.0.0.0 and process.env.PORT)
CMD ["node", "dist/server.js"]
