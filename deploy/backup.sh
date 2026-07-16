#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p backups
file="backups/faceguard-$(date -u +%Y%m%dT%H%M%SZ).dump"
docker compose --env-file .env.production -f compose.prod.yml exec -T postgres \
  pg_dump -U faceguard -d faceguard -Fc > "$file"
find backups -type f -name 'faceguard-*.dump' -mtime +14 -delete
echo "Backup created: $file"
