FROM mcr.microsoft.com/playwright:v1.58.0-noble
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY server.js ./
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
CMD ["npm","start"]