<?php

// Fail before migrations when a deployment setting is incomplete. Never echo values.
$key = (string) getenv('APP_KEY');
$decoded = str_starts_with($key, 'base64:') ? base64_decode(substr($key, 7), true) : $key;
if (! is_string($decoded) || strlen($decoded) !== 32) {
    fwrite(STDERR, "APP_KEY must contain a valid 32-byte Laravel encryption key.\n");
    exit(1);
}
$url = parse_url((string) getenv('APP_URL'));
if (! $url || ($url['scheme'] ?? '') !== 'https' || empty($url['host']) ||
    isset($url['user']) || isset($url['pass']) || isset($url['query']) || isset($url['fragment']) ||
    ! in_array($url['path'] ?? '', ['', '/'], true)) {
    fwrite(STDERR, "APP_URL must be the public HTTPS origin of your Render service.\n");
    exit(1);
}
$database = parse_url((string) getenv('DB_URL'));
if (! $database || ! in_array($database['scheme'] ?? '', ['postgres', 'postgresql', 'pgsql'], true) || empty($database['host'])) {
    fwrite(STDERR, "DB_URL must be the PostgreSQL internal connection URL.\n");
    exit(1);
}
if (getenv('MAIL_MAILER') !== 'smtp' || ! filter_var(getenv('MAIL_FROM_ADDRESS'), FILTER_VALIDATE_EMAIL)) {
    fwrite(STDERR, "Configure SMTP and a verified MAIL_FROM_ADDRESS before enabling registration.\n");
    exit(1);
}
foreach (['MAIL_HOST', 'MAIL_USERNAME', 'MAIL_PASSWORD'] as $name) {
    if (trim((string) getenv($name)) === '') {
        fwrite(STDERR, "SMTP connection settings are incomplete.\n");
        exit(1);
    }
}
if (! ctype_digit((string) getenv('MAIL_PORT')) || (int) getenv('MAIL_PORT') < 1 ||
    (int) getenv('MAIL_PORT') > 65535 || in_array((int) getenv('MAIL_PORT'), [25, 465, 587], true)) {
    fwrite(STDERR, "Use an SMTP port supported by the provider and the Free Render plan, such as 2525.\n");
    exit(1);
}
