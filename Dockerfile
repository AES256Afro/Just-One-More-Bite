FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV HOST=0.0.0.0 PORT=8410 DATA_DIR=/data
COPY --from=build /app/dist dist
COPY --from=build /app/server server
COPY --from=build /app/src/sim src/sim
COPY package.json ./
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8410
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8410/api/health || exit 1
CMD ["node", "server/main.ts"]
