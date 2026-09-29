# 官方镜像自带与 playwright 版本匹配的 Chromium 和系统依赖，版本号必须与 package.json 一致
FROM mcr.microsoft.com/playwright:v1.63.0-noble
RUN corepack enable && corepack prepare pnpm@11.19.0 --activate
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/xhs-worker/package.json apps/xhs-worker/package.json
RUN pnpm install --filter @redscope/xhs-worker... --frozen-lockfile

COPY apps/xhs-worker apps/xhs-worker

ENV NODE_ENV=production
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
USER pwuser
EXPOSE 8789
CMD ["node", "--experimental-strip-types", "apps/xhs-worker/src/index.ts"]
