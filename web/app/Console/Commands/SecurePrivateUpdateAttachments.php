<?php

namespace App\Console\Commands;

use App\Services\SecurePrivateUpdateAttachments as AttachmentMigration;
use Illuminate\Console\Command;

class SecurePrivateUpdateAttachments extends Command
{
    protected $signature = 'campaigns:secure-private-attachments {--dry-run : Validar sin modificar referencias ni archivos}';

    protected $description = 'Protege los adjuntos de novedades privadas y retira sus copias públicas verificadas';

    public function handle(AttachmentMigration $migration): int
    {
        try {
            $result = $migration->migrate((bool) $this->option('dry-run'));
            $this->table(['Adjuntos comprobados', 'Novedades a actualizar', 'Copias públicas retiradas'], [[$result['files'], $result['updates'], $result['removedCopies']]]);
            if ($result['backup']) {
                $this->info('Respaldo privado: '.$result['backup']);
            }
            $this->info($this->option('dry-run') ? 'Validación correcta. No se modificaron datos ni archivos.' : 'Proceso completado. Verifica accesos y copias del servidor antes de reabrir la aplicación.');

            return self::SUCCESS;
        } catch (\Throwable $error) {
            $this->error($error->getMessage());

            return self::FAILURE;
        }
    }
}
