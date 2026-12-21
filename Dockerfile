FROM node:24-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /home/node/app/arena && chown -R node:node /home/node/app
WORKDIR /home/node/app
COPY --chown=node:node package*.json ./
USER node
RUN npm ci
COPY --chown=node:node arena/package*.json ./arena/
RUN npm ci --prefix arena --ignore-scripts && rm -rf arena/node_modules/@node-llama-cpp/*-cuda* arena/node_modules/@node-llama-cpp/*-vulkan && npm cache clean --force
ADD --chown=node:node --checksum=sha256:74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf ./arena/qwen.gguf
COPY --chown=node:node . .
EXPOSE 3000
CMD ["npm", "start"]
