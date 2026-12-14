<?php

namespace App\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpKernel\Exception\HttpException;

final class PrivateFileStorage
{
    public static function validPath(string $path): bool
    {
        return ! str_contains($path, '..') && (bool) preg_match(
            '#^(?:(?:kyc|documents)/[a-zA-Z0-9][a-zA-Z0-9._-]*|(?:updates|milestones)/[a-fA-F0-9-]{36}/[a-zA-Z0-9][a-zA-Z0-9._-]*)$#D', $path);
    }

    public static function diskName(): string
    {
        $name = config('private_files.disk', 'local');
        if (! in_array($name, ['local', 'private_files_s3'], true)) {
            self::unavailable();
        }
        if ($name === 'local') {
            return $name;
        }
        $settings = config('filesystems.disks.private_files_s3');
        if (! is_array($settings) || ($settings['driver'] ?? null) !== 's3'
            || ($settings['visibility'] ?? null) !== 'private' || ! empty($settings['url'])) {
            self::unavailable();
        }
        foreach (['key', 'secret', 'bucket', 'region'] as $field) {
            if (! is_string($settings[$field] ?? null) || trim($settings[$field]) === '') {
                // Stop before the AWS SDK can try implicit instance credentials.
                self::unavailable();
            }
        }
        $endpoint = $settings['endpoint'] ?? null;
        if (! is_string($endpoint) || ! filter_var($endpoint, FILTER_VALIDATE_URL)
            || parse_url($endpoint, PHP_URL_SCHEME) !== 'https'
            || parse_url($endpoint, PHP_URL_USER) !== null || parse_url($endpoint, PHP_URL_QUERY) !== null
            || ! in_array(parse_url($endpoint, PHP_URL_PATH), [null, '', '/'], true)) {
            self::unavailable();
        }
        $public = config('filesystems.disks.public_images_s3', []);
        if (($public['bucket'] ?? null) === $settings['bucket']
            && rtrim($public['endpoint'] ?? '', '/') === rtrim($endpoint, '/')) {
            self::unavailable();
        }

        return $name;
    }

    public static function writeOptions(): array
    {
        if (self::diskName() === 'local') {
            return ['visibility' => 'private'];
        }

        // R2 privacy belongs to bucket configuration, not unsupported object ACLs.
        // All supported uploads are <= 50 MiB, below the single-Put threshold.
        return ['mup_threshold' => 64 * 1024 * 1024, 'before_upload' => static function ($command): void {
            unset($command['ACL']);
        }];
    }

    public static function store(UploadedFile $file, string $directory): string
    {
        abort_unless(in_array($directory, ['kyc', 'documents'], true)
            || preg_match('#^(updates|milestones)/[a-fA-F0-9-]{36}$#D', $directory), 500);
        try {
            $path = $file->store($directory, ['disk' => self::diskName()] + self::writeOptions());
            if (! is_string($path) || ! self::validPath($path)) {
                self::unavailable();
            }

            return $path;
        } catch (\Throwable) {
            self::unavailable();
        }
    }

    public static function exists(string $path): bool
    {
        return self::readDisk($path) !== null;
    }

    private static function readDisk(string $path): ?string
    {
        abort_unless(self::validPath($path), 404);
        $selected = self::diskName();
        try {
            if (Storage::disk($selected)->exists($path)) {
                return $selected;
            }
            // Compatibility only for files that genuinely still exist locally.
            // Never fall back to a public bucket or silently fall back on errors.
            if ($selected !== 'local' && Storage::disk('local')->exists($path)) {
                return 'local';
            }
        } catch (\Throwable) {
            self::unavailable();
        }

        return null;
    }

    /** Roll back only a newly uploaded object; never mask the original failure. */
    public static function discard(?string $path): void
    {
        if ($path === null || ! self::validPath($path)) {
            return;
        }
        try {
            Storage::disk(self::diskName())->delete($path);
        } catch (\Throwable) {
            // An orphan stays private. Retry cleanup separately; do not log credentials.
        }
    }

    public static function response(string $path, ?string $name = null, bool $inline = false)
    {
        $selected = self::readDisk($path);
        abort_unless($selected !== null, 404);
        $disk = Storage::disk($selected);
        $name = basename(str_replace('\\', '/', $name ?? basename($path)));
        $name = preg_replace('/[\x00-\x1F\x7F]/u', '', $name) ?: 'archivo';
        $headers = ['Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff',
            'Content-Security-Policy' => "sandbox; default-src 'none'", 'Referrer-Policy' => 'no-referrer'];
        if ($selected === 'local') {
            return $inline ? response()->file($disk->path($path), $headers) : $disk->download($path, $name, $headers);
        }

        // No redirect, S3 URL, credential, or permanent public link reaches a client.
        // HEAD and single byte ranges keep KYC PDF/video previews compatible.
        try {
            $size = $disk->size($path);
            $mime = $disk->mimeType($path) ?: 'application/octet-stream';
        } catch (\Throwable) {
            self::unavailable();
        }
        $fallback = str_replace('%', '_', Str::ascii($name)) ?: 'archivo';
        $headers += ['Content-Type' => $mime, 'Accept-Ranges' => 'bytes',
            'Content-Disposition' => HeaderUtils::makeDisposition($inline ? 'inline' : 'attachment', $name, $fallback)];
        $start = 0;
        $end = $size - 1;
        $status = 200;
        $range = request()->isMethod('GET') && ! request()->headers->has('If-Range') ? request()->header('Range') : null;
        if ($range !== null) {
            if (! preg_match('/^bytes=(\d*)-(\d*)$/D', $range, $match) || ($match[1] === '' && $match[2] === '') || $size === 0) {
                return response('', 416, $headers + ['Content-Range' => 'bytes */'.$size]);
            }
            if ($match[1] === '') {
                $suffix = (int) $match[2];
                $start = max(0, $size - $suffix);
                if ($suffix <= 0) {
                    $start = $size;
                }
            } else {
                $start = (int) $match[1];
                $end = $match[2] === '' ? $size - 1 : min((int) $match[2], $size - 1);
            }
            if ($start >= $size || $end < $start) {
                return response('', 416, $headers + ['Content-Range' => 'bytes */'.$size]);
            }
            $status = 206;
            $headers['Content-Range'] = 'bytes '.$start.'-'.$end.'/'.$size;
        }
        $length = max(0, $end - $start + 1);
        $headers['Content-Length'] = (string) $length;
        if (request()->isMethod('HEAD')) {
            return response('', 200, $headers);
        }
        try {
            $stream = $disk->readStream($path);
            if (! is_resource($stream)) {
                self::unavailable();
            }
        } catch (\Throwable) {
            self::unavailable();
        }

        return response()->stream(static function () use ($stream, $start, $length): void {
            try {
                // Remote streams need not be seekable; skip without buffering the file.
                $skip = $start;
                while ($skip > 0 && ! feof($stream)) {
                    $chunk = fread($stream, min(8192, $skip));
                    if ($chunk === false || $chunk === '') {
                        throw new \RuntimeException('Lectura privada interrumpida.');
                    }
                    $skip -= strlen($chunk);
                }
                $remaining = $length;
                while ($remaining > 0 && ! feof($stream)) {
                    $chunk = fread($stream, min(65536, $remaining));
                    if ($chunk === false || $chunk === '') {
                        throw new \RuntimeException('Lectura privada interrumpida.');
                    }
                    echo $chunk;
                    $remaining -= strlen($chunk);
                }
            } finally {
                fclose($stream);
            }
        }, $status, $headers);
    }

    private static function unavailable(): never
    {
        throw new HttpException(503, 'No se pudo acceder al almacenamiento privado. Inténtalo de nuevo; si continúa, contacta con soporte.');
    }
}
