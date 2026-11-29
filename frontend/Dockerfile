FROM node:24-slim

WORKDIR /app

# the app runs as the unprivileged "node" user, who owns /app
RUN chown node:node /app
USER node

# no package install scripts: no dependency needs one on Linux
COPY --chown=node:node package*.json ./
RUN npm ci --ignore-scripts

# only the files needed to build the app (not the whole folder)
COPY --chown=node:node index.html vite.config.js ./
COPY --chown=node:node public ./public
COPY --chown=node:node src ./src
RUN npm run build

EXPOSE 5173

CMD ["npm", "run", "preview", "--", "--host", "0.0.0.0", "--port", "5173"]
