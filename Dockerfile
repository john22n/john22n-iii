FROM node:24-trixie-slim
RUN mkdir -p /home/node/app && chown node:node /home/node/app
WORKDIR /home/node/app
COPY --chown=node:node package*.json ./
USER node
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node . .
EXPOSE 3000
CMD ["npm", "start"]
