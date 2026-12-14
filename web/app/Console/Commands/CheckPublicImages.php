<?php

namespace App\Console\Commands;

use App\Services\PublicImageStorage;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;
use Throwable;

class CheckPublicImages extends Command
{
    protected $signature = 'images:check';

    protected $description = 'Valida la configuración y el adaptador de imágenes sin contactar al proveedor ni mostrar secretos';

    public function handle(): int
    {
        try {
            $name = PublicImageStorage::diskName();
            Storage::disk($name)->getAdapter();
        } catch (Throwable) {
            $this->error('Configuración incompleta o adaptador no disponible. Revisa las variables IMAGES_S3_* e IMAGES_PUBLIC_URL y ejecuta composer install.');

            return self::FAILURE;
        }
        if (config('filesystems.disks.'.$name.'.driver') !== 's3') {
            $this->warn('Las imágenes siguen en almacenamiento local. En Render gratuito no serán persistentes.');

            return self::FAILURE;
        }
        $this->info('Configuración S3 y adaptador disponibles. No se comprobaron credenciales, permisos ni lectura pública; prueba una subida desde la aplicación.');

        return self::SUCCESS;
    }
}
