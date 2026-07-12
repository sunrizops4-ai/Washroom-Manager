FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

RUN npm run build
RUN npx prisma generate

ENV NODE_ENV=production
ENV PORT=4000
ENV DATABASE_URL="file:/app/prisma/data/dev.db"

EXPOSE 4000

CMD ["sh", "-c", "mkdir -p prisma/data && npx prisma db push --skip-generate && npm run start"]
