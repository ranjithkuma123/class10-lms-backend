# Staging / Production Container for Class 10 LMS Node.js Backend
# Build context: backend/
# Required because VideoImportService / FfmpegProcessor invoke ffprobe & ffmpeg natively.

FROM node:22.14.0-bookworm-slim

ENV NODE_ENV=production \
    PORT=10000 \
    FFMPEG_PATH=/usr/bin/ffmpeg \
    FFPROBE_PATH=/usr/bin/ffprobe

# Install FFmpeg / FFprobe for strict server-side MP4 container & audio validation
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && node -v \
    && ffmpeg -version \
    && ffprobe -version \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy lockfile manifests first for optimal Docker layer caching
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy runtime backend code only (zero tests, zero local storage, zero .env files)
COPY src ./src
COPY scripts ./scripts

RUN mkdir -p /app/storage/offline_videos /app/tmp/jobs /app/uploads/resources \
    && chown -R node:node /app

USER node

EXPOSE 10000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD node -e "const p=process.env.PORT||10000; fetch('http://127.0.0.1:'+p+'/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "src/server.js"]
