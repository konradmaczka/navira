FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y \
    osm2pgsql \
    postgresql-client \
    wget \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /data
COPY entrypoint.sh /entrypoint.sh
RUN sed -i 's/\r//' /entrypoint.sh && chmod +x /entrypoint.sh

ENTRYPOINT ["/entrypoint.sh"]
