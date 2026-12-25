FROM node:24-bookworm AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
RUN ./node_modules/.bin/tsc --outDir lib --target ES2022 --module NodeNext --moduleResolution NodeNext --strict --skipLibCheck --esModuleInterop src/mcp.ts \
    && npm prune --omit=dev --no-audit --no-fund

FROM node:24-bookworm-slim
# ca-certificates: the gateway verifies the account service's certificate, and
# this base image ships none.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates python3 util-linux && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/lib ./lib
COPY package.json gateway.py ./
COPY dashboard ./dashboard
ENV PORT=8080 \
    WORKSHOP_PRODUCT=freedom \
    WORKSHOP_COMMAND="node /app/lib/mcp.js" \
    WORKSHOP_READ_TOOLS="freedom_get_disturbance,freedom_list_disturbances,freedom_list_unfinished,freedom_get_pattern,freedom_get_quality,freedom_list_patterns,freedom_list_qualities,freedom_get_part,freedom_list_parts,freedom_invite_part_name,freedom_suggest_approach,freedom_get_preferences,freedom_get_repatterning,freedom_list_repatterning_sessions,freedom_export_data,freedom_show_dashboard,freedom_show_history"
CMD ["sh", "-ec", "install -d -m 0700 -o node -g node /data; exec setpriv --reuid=node --regid=node --clear-groups python3 -I /app/gateway.py"]
