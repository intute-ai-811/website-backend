FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

# Secrets are NOT baked into the image (.env is in .dockerignore).
# Provide MONGO_URI and PORT at runtime, e.g. env_file in docker-compose.
USER node
EXPOSE 3000

CMD ["node", "app.js"]
