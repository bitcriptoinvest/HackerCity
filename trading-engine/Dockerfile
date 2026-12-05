FROM node:22-bookworm-slim
WORKDIR /app
COPY core.mjs pairs.json worker.mjs cross-chain.mjs public.html ./
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV PORT=8787 STATE_PATH=/app/data/paper-state.json TRADING_MODE=paper
EXPOSE 8787
CMD ["node","worker.mjs"]
