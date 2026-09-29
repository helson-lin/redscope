FROM node:24-alpine
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/parsers/package.json packages/parsers/package.json
RUN pnpm install --filter @redscope/api... --frozen-lockfile

COPY apps/api apps/api
COPY packages/contracts packages/contracts
COPY packages/parsers packages/parsers

ENV NODE_ENV=production
EXPOSE 8787
CMD ["pnpm", "--filter", "@redscope/api", "start"]
