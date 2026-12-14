<?php

namespace App\Console\Commands;

use App\Services\PrivateFileStorage;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Storage;

class CheckPrivateFiles extends Command
{
    protected $signature = 'private-files:check';

    protected $description = 'Valida la configuración privada sin mostrar claves ni contactar al proveedor.';

    public function handle(): int
    {
        try {
            $name = PrivateFileStorage::diskName();
            if ($name !== 'private_files_s3') {
                $this->error('El almacenamiento sigue siendo local. La persistencia remota no está activada.');

                return self::FAILURE;
            }
            Storage::disk($name)->getAdapter();
        } catch (\Throwable) {
            $this->error('La configuración privada está incompleta o no es segura. Revisa las variables PRIVATE_ sin compartir sus valores.');

            return self::FAILURE;
        }
        $this->info('Configuración y adaptador privados correctos. No se probaron credenciales, acceso público ni persistencia.');

        return self::SUCCESS;
    }
}
