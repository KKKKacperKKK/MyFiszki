FROM docker.io/library/node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

RUN test "$(node --version)" = v24.24.0 \
    && apt-get update \
    && apt-get install -y --no-install-recommends nftables util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -m 0777 /rootfs-probe

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org \
    && rm -rf /root/.npm
COPY server/ ./server/
COPY shared/ ./shared/
COPY client/ ./client/
COPY tests/ ./tests/
COPY sql/ ./sql/
# Use generated synthetic pixels in place of the application's bundled sample images.
RUN cp tests/isolation/sample-images-data.js server/sample-images-data.js

ENTRYPOINT ["/bin/sh", "/app/tests/isolation/start.sh"]
