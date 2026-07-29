#!/bin/bash
# Run once on the server to issue the initial Let's Encrypt certificates.
# Both domains must have their DNS A records pointing at this server first.
# After this succeeds, start the full stack with:
#   docker compose -f deploy/docker-compose.yml up --build -d

set -e

EMAIL="${1:-}"
if [ -z "$EMAIL" ]; then
  echo "Usage: $0 your@email.com"
  exit 1
fi

DOMAINS=(ponte.appsdirect.com.br staging.ponte.appsdirect.com.br)

for DOMAIN in "${DOMAINS[@]}"; do
  echo "Issuing certificate for $DOMAIN..."
  docker run --rm \
    -v /etc/letsencrypt:/etc/letsencrypt \
    -v /var/www/certbot:/var/www/certbot \
    -p 80:80 \
    certbot/certbot certonly \
    --standalone \
    --preferred-challenges http \
    -d "$DOMAIN" \
    --email "$EMAIL" \
    --agree-tos \
    --no-eff-email
done

echo ""
echo "Certificates issued. Create web-dist directories and start the stack:"
echo "  mkdir -p /srv/ponte/web-dist/prod /srv/ponte/web-dist/staging"
echo "  docker compose -f deploy/docker-compose.yml up --build -d"
