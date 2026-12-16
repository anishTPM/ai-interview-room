# Interview Room: one Node process serving the built web app and the API on port 3001.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# The npm registry occasionally answers a download with an error npm does not retry (e.g. 409 Conflict).
# Try the install up to three times before failing the build.
RUN npm ci || (echo "npm ci failed, retrying in 15s" && sleep 15 && npm ci) || (echo "npm ci failed, retrying in 45s" && sleep 45 && npm ci)
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production DATA_DIR=/app/data
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
EXPOSE 3001
CMD ["node", "server/index.js"]
