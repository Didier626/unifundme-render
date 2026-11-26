#!/bin/sh
set -eu
cd /var/www/html

: "${APP_KEY:?Configure APP_KEY in the Render Environment panel}"
: "${DB_URL:?Configure DB_URL with the internal PostgreSQL connection URL}"
: "${REVERB_APP_SECRET:?Configure a random REVERB_APP_SECRET in Render}"
export APP_URL="${APP_URL:-${RENDER_EXTERNAL_URL:-}}"
: "${APP_URL:?Configure APP_URL or deploy this service on Render}"
php deploy/render/validate-env.php
case "${PORT:-10000}" in ''|*[!0-9]*) echo 'PORT must be numeric' >&2; exit 1;; esac
export PORT="${PORT:-10000}"
if [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then echo 'PORT outside allowed range' >&2; exit 1; fi

export APP_ENV=production APP_DEBUG=false LOG_CHANNEL=stderr
export SESSION_SECURE_COOKIE=true SESSION_SAME_SITE=lax
export DB_CONNECTION=pgsql SESSION_DRIVER=database CACHE_STORE=database
export QUEUE_CONNECTION=database PASSWORD_RESET_QUEUE_CONNECTION=database
export EMAIL_VERIFICATION_QUEUE_CONNECTION=database ACTIVITY_MAIL_QUEUE_CONNECTION=database
export BROADCAST_CONNECTION=reverb REVERB_APP_ID="${REVERB_APP_ID:-unifundme}"
export REVERB_APP_KEY="${REVERB_APP_KEY:-unifundme-render}"
export REVERB_HOST=127.0.0.1 REVERB_PORT=8080 REVERB_SCHEME=http
export REVERB_SERVER_HOST=127.0.0.1 REVERB_SERVER_PORT=8080
export REVERB_ALLOWED_ORIGINS="${REVERB_ALLOWED_ORIGINS:-$(php -r 'echo parse_url(getenv("APP_URL"), PHP_URL_HOST);')}"

mkdir -p storage/app/private storage/app/public storage/fonts storage/framework/cache/data \
    storage/framework/sessions storage/framework/views storage/logs bootstrap/cache
chown -R www-data:www-data storage bootstrap/cache
sed "s/__PORT__/$PORT/g" deploy/render/nginx.conf.template > /etc/nginx/conf.d/unifundme.conf

# Only application catalogs are seeded. No demo users, campaigns or investments.
php artisan migrate --force --no-interaction
php artisan db:seed --force --no-interaction
php deploy/render/bootstrap-admin.php
unset BOOTSTRAP_ADMIN_PASSWORD BOOTSTRAP_ADMIN_EMAIL
php artisan storage:link --no-interaction
php artisan config:cache --no-interaction
php artisan view:cache --no-interaction
chown -R www-data:www-data storage bootstrap/cache
exec /usr/bin/supervisord -c /etc/supervisor/unifundme.conf
