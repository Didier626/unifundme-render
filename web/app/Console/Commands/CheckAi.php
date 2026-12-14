<?php

namespace App\Console\Commands;

use App\Services\AiProvider;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Schema;

class CheckAi extends Command
{
    protected $signature = 'ai:check';

    protected $description = 'Comprueba configuración de IA sin llamar al proveedor ni mostrar secretos.';

    public function handle(): int
    {
        try {
            if (! app(AiProvider::class)->configuration(false) || ! app(AiProvider::class)->configuration(true)
                || ! Schema::hasTable('ai_usage_counters') || ! is_readable(resource_path('ai/unifundme-help.es.md'))) {
                $this->error('Revisa token, cuenta, confirmación de Workers Free, modelo aprobado, migración y guía. No compartas las claves.');

                return self::FAILURE;
            }
        } catch (\Throwable) {
            $this->error('No se pudo comprobar la configuración de IA.');

            return self::FAILURE;
        }
        $this->info('Configuración local de IA correcta. No se validaron token, plan, cuota ni respuesta real de Cloudflare.');

        return self::SUCCESS;
    }
}
