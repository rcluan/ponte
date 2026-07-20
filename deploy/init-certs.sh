#!/bin/bash
# Run once on the server to issue the initial Let's Encrypt certificates.
# After this succeeds, start the full stack with:
#   docker compose -f deploy/docker-compose.prod.yml up --build -d

set -e

EMAIL="${1:-}"
if [ -z "$EMAIL" ]; then
  echo "Usage: $0 your@email.com"
  exit 1
fi

echo "Issuing certificates for ponteapp.io and api.ponteapp.io..."

docker run --rm \
  -v /etc/letsencrypt:/etc/letsencrypt \
  -v /var/www/certbot:/var/www/certbot \
  -p 80:80 \
  certbot/certbot certonly \
  --standalone \
  --preferred-challenges http \
  -d ponteapp.io \
  -d api.ponteapp.io \
  --email "$EMAIL" \
  --agree-tos \
  --no-eff-email

echo ""
echo "Certificates issued. Start the stack with:"
echo "  docker compose -f deploy/docker-compose.prod.yml up --build -d"
