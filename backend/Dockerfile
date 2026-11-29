FROM node:24-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

ARG SESSION_SECRET
ENV SESSION_SECRET=${SESSION_SECRET}

# the app runs as the unprivileged "node" user, who owns /app (SQLite writes the database in /app/db)
RUN chown node:node /app
USER node

# no package install scripts, except the build of sqlite3, the only dependency that needs one
COPY --chown=node:node package*.json ./
RUN npm ci --omit=dev --ignore-scripts && npm_config_build_from_source=true npm rebuild sqlite3

# only the code of the app (not the whole folder)
COPY --chown=node:node index.js ./
COPY --chown=node:node api ./api
COPY --chown=node:node config ./config
COPY --chown=node:node db ./db
COPY --chown=node:node middlewares ./middlewares
COPY --chown=node:node models ./models
COPY --chown=node:node services ./services
COPY --chown=node:node utils ./utils

RUN npm run db:init

EXPOSE 3001

CMD ["node", "index.js"]
