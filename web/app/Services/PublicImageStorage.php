<?php

namespace App\Services;

use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

final class PublicImageStorage
{
    public static function diskName(): string
    {
        $name = config('public_images.disk', 'public');
        if (! is_string($name) || trim($name) === '' || ! is_array(config('filesystems.disks.'.$name))) {
            throw new RuntimeException('El almacenamiento público no está configurado.');
        }
        if (config('filesystems.disks.'.$name.'.driver') === 's3') {
            foreach (['key', 'secret', 'bucket'] as $field) {
                if (! is_string(config('filesystems.disks.'.$name.'.'.$field)) || trim(config('filesystems.disks.'.$name.'.'.$field)) === '') {
                    // Fail before the SDK can try its implicit credential chain.
                    throw new RuntimeException('Falta la configuración del almacenamiento de imágenes.');
                }
            }
            foreach (['endpoint', 'url'] as $field) {
                $url = config('filesystems.disks.'.$name.'.'.$field);
                if (! is_string($url) || ! filter_var($url, FILTER_VALIDATE_URL)
                    || parse_url($url, PHP_URL_SCHEME) !== 'https' || parse_url($url, PHP_URL_USER) !== null) {
                    throw new RuntimeException('Las direcciones del almacenamiento deben utilizar HTTPS.');
                }
            }
        }

        return $name;
    }

    /** Bucket policies/public CDN control access; R2 does not support object ACLs. */
    public static function writeOptions(): array
    {
        if (config('filesystems.disks.'.self::diskName().'.driver') !== 's3') {
            return [];
        }

        // API upload limits are <= 50 MiB. Keep one PutObject so R2 never
        // receives the SDK's default ACL on multipart initiation.
        return ['mup_threshold' => 64 * 1024 * 1024, 'before_upload' => static function ($command): void {
            unset($command['ACL']);
        }];
    }

    /** Stable keys make repeating the same upload safe after a lost response. */
    public function store(UploadedFile $file, string $directory): string
    {
        if (! preg_match('~^(?:profiles|campaigns)/[a-zA-Z0-9_/-]+$~D', $directory)) {
            throw new RuntimeException('Directorio de imagen no válido.');
        }

        $hash = hash_file('sha256', $file->getRealPath());
        $extension = match ($file->getMimeType()) {
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/webp' => 'webp',
            'image/avif' => 'avif',
            default => throw new RuntimeException('Formato de imagen no válido.'),
        };
        if (! $hash) {
            throw new RuntimeException('No se pudo leer la imagen.');
        }

        $name = $hash.'.'.$extension;
        $path = $directory.'/'.$name;
        $disk = Storage::disk(self::diskName());
        if (! $disk->exists($path) && ! $disk->putFileAs($directory, $file, $name, self::writeOptions())) {
            throw new RuntimeException('No se pudo guardar la imagen.');
        }

        // Generate from the selected disk; never hardcode /storage for S3/CDN.
        $url = $disk->url($path);
        if (! is_string($url) || $url === '') {
            throw new RuntimeException('No se pudo generar la dirección de la imagen.');
        }

        return $url;
    }
}
