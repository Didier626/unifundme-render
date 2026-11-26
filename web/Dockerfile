# syntax=docker/dockerfile:1
# Build context: web/. Secrets are runtime environment variables, never ARG.
FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./frontend
COPY scripts ./scripts
COPY vite.config.ts ./
ARG REVERB_APP_KEY=unifundme-render
RUN VITE_REVERB_APP_KEY="$REVERB_APP_KEY" VITE_REVERB_PORT=443 VITE_REVERB_SCHEME=https npm run build

FROM php:8.4-fpm-bookworm AS php-base
RUN apt-get update && apt-get install -y --no-install-recommends \
    nginx supervisor ca-certificates curl unzip \
    libpq-dev libicu-dev libzip-dev libpng-dev libjpeg62-turbo-dev libfreetype6-dev \
    && docker-php-ext-configure gd --with-freetype --with-jpeg \
    && docker-php-ext-install -j2 bcmath pdo_pgsql intl zip gd pcntl opcache \
    && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
WORKDIR /var/www/html

FROM php-base AS dependencies
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist --no-interaction --no-progress

FROM php-base AS app
COPY . .
COPY --from=dependencies /var/www/html/vendor ./vendor
COPY --from=frontend /app/public/build ./public/build
RUN composer dump-autoload --no-dev --classmap-authoritative --no-scripts --no-interaction \
    && rm -f public/hot \
    && sed -i 's/\r$//' deploy/render/start.sh \
    && mkdir -p storage/app/private storage/app/public storage/fonts storage/framework/cache/data \
       storage/framework/sessions storage/framework/views storage/logs bootstrap/cache \
    && chown -R www-data:www-data storage bootstrap/cache \
    && chmod +x deploy/render/start.sh
COPY deploy/render/php.ini /usr/local/etc/php/conf.d/zz-unifundme.ini
COPY deploy/render/fpm.conf /usr/local/etc/php-fpm.d/zz-unifundme.conf
COPY deploy/render/supervisord.conf /etc/supervisor/unifundme.conf
ENV APP_ENV=production APP_DEBUG=false LOG_CHANNEL=stderr PORT=10000
EXPOSE 10000
CMD ["/bin/sh", "/var/www/html/deploy/render/start.sh"]
