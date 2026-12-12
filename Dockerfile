FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm install --frozen-lockfile

FROM node:24-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN corepack enable && pnpm build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/scripts/backup.mjs ./maintenance/backup.mjs
COPY --from=builder /app/scripts/prepare-update.ts ./maintenance/prepare-update.ts
COPY --from=builder /app/scripts/maintenance.ts ./maintenance/maintenance.ts
COPY --from=builder /app/scripts/restore-backup.mjs ./maintenance/restore-backup.mjs
COPY --from=builder /app/scripts/recover-file-operations.ts ./maintenance/recover-file-operations.ts
COPY --from=builder /app/scripts/send-museum-notifications.ts ./maintenance/send-museum-notifications.ts
COPY --from=builder /app/scripts/grant-support-access.ts ./maintenance/grant-support-access.ts
COPY --from=builder /app/scripts/finalize-museum-deletion.ts ./maintenance/finalize-museum-deletion.ts
COPY --from=builder /app/src ./src
EXPOSE 3000
CMD ["node", "server.js"]
