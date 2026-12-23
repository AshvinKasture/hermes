FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY app.js auth.js config.js server.js storage.js ./
COPY public/ ./public/
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 9122
CMD ["node", "server.js"]
