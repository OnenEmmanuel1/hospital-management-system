# ─────────────────────────────────────────────
#  ReferTrack — Dockerfile
# ─────────────────────────────────────────────
FROM node:20-alpine

WORKDIR /app

# Install dependencies first (layer cache)
COPY package*.json ./
RUN npm install --omit=dev

# Copy application source
COPY . .

# Create uploads directory (will be volume-mounted in compose)
RUN mkdir -p /app/uploads

EXPOSE 3000

CMD ["node", "server.js"]
