<?php

namespace App\Services;

use App\Models\CampaignUpdate;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;

class SecurePrivateUpdateAttachments
{
    // Run with writes and workers stopped: files and SQL cannot share a transaction.
    public function migrate(bool $dryRun): array
    {
        $private = Storage::disk('local');
        $public = Storage::disk('public');
        $rows = CampaignUpdate::orderBy('id')->get();
        $files = $changes = $sources = [];
        foreach ($rows->where('is_public', false) as $update) {
            $attachments = $update->attachments ?? [];
            if (! is_array($attachments)) {
                throw new RuntimeException('Una novedad privada tiene adjuntos con formato inválido: '.$update->id);
            }
            foreach ($attachments as $attachment) {
                if (! is_array($attachment) || ! array_key_exists('url', $attachment)) {
                    continue;
                }
                $name = is_string($attachment['url']) ? PrivateUpdateAttachments::fileName($update, $attachment['url']) : null;
                if ($name === null) {
                    throw new RuntimeException('Revisa el enlace externo o inválido de la novedad privada '.$update->id.'. No se modificaron sus referencias.');
                }
                $target = PrivateUpdateAttachments::path($update, $name);
                $source = 'updates/'.$name;
                foreach ([$public->path('updates'), $private->path('updates'), $private->path('updates/'.$update->id)] as $directory) {
                    if (is_link($directory)) {
                        throw new RuntimeException('Los directorios de adjuntos no pueden ser enlaces simbólicos.');
                    }
                }
                $hasSource = $public->exists($source);
                $hasTarget = $private->exists($target);
                if (! $hasSource && ! $hasTarget) {
                    throw new RuntimeException('Falta el adjunto de la novedad '.$update->id.'. Restaura el archivo antes de migrar.');
                }
                $hash = $this->hash($hasSource ? $public->path($source) : $private->path($target));
                if ($hasTarget && $this->hash($private->path($target)) !== $hash) {
                    throw new RuntimeException('El destino privado contiene un archivo diferente. No se sobrescriben archivos.');
                }
                if ($hasSource) {
                    foreach ($rows->where('is_public', true) as $visible) {
                        foreach ($visible->attachments ?? [] as $item) {
                            if (is_array($item) && is_string($item['url'] ?? null)
                                && PrivateUpdateAttachments::fileName($visible, $item['url']) === $name) {
                                throw new RuntimeException('Un archivo está compartido por novedades públicas y privadas. Resuelve esa referencia antes de migrar: '.$update->id);
                            }
                        }
                    }
                    $sources[$source] = $hash;
                }
                $files[$target] = ['source' => $hasSource ? $source : null, 'hash' => $hash];
            }
            $normalized = PrivateUpdateAttachments::present($update, $attachments);
            if ($normalized !== $attachments) {
                $changes[$update->id] = ['before' => $update->getRawOriginal('attachments'), 'after' => $normalized];
            }
        }

        $result = ['files' => count($files), 'updates' => count($changes), 'removedCopies' => 0, 'backup' => null];
        if ($dryRun || ($changes === [] && $sources === [])) {
            return $result;
        }
        foreach ($files as $target => $file) {
            if (! $private->exists($target)) {
                $source = $public->path($file['source']);
                $this->assertHash($source, $file['hash']);
                $stream = fopen($source, 'rb');
                if ($stream === false) {
                    throw new RuntimeException('No se pudo leer un adjunto. No se retiraron las copias públicas.');
                }
                try {
                    if (! $private->put($target, $stream, ['visibility' => 'private'])) {
                        throw new RuntimeException('No se pudo guardar la copia privada del adjunto.');
                    }
                } finally {
                    fclose($stream);
                }
            }
            $this->assertHash($private->path($target), $file['hash']);
            if (! $private->setVisibility($target, 'private')) {
                throw new RuntimeException('No se pudieron aplicar los permisos privados.');
            }
        }

        $backup = 'update-attachment-migrations/'.Str::uuid().'.json';
        if (! $private->put($backup, json_encode(['createdAt' => now()->toIso8601String(), 'updates' => $changes, 'files' => $files], JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR), ['visibility' => 'private'])) {
            throw new RuntimeException('No se pudo respaldar las referencias. No se retiraron las copias públicas.');
        }
        DB::transaction(function () use ($rows, $changes): void {
            foreach ($rows->where('is_public', false) as $snapshot) {
                $current = CampaignUpdate::whereKey($snapshot->id)->lockForUpdate()->first();
                if (! $current || $current->is_public || $current->getRawOriginal('attachments') !== $snapshot->getRawOriginal('attachments')) {
                    throw new RuntimeException('Las novedades cambiaron durante la migración. Detén las escrituras y vuelve a intentarlo.');
                }
            }
            foreach ($changes as $id => $change) {
                DB::table('campaign_updates')->where('id', $id)->update(['attachments' => json_encode($change['after'], JSON_THROW_ON_ERROR)]);
            }
        });
        foreach ($sources as $source => $hash) {
            $this->assertHash($public->path($source), $hash);
            if (! $public->delete($source)) {
                throw new RuntimeException('No se pudo retirar una copia pública. Mantén la aplicación cerrada y repite el comando.');
            }
            $result['removedCopies']++;
        }
        $result['backup'] = $backup;

        return $result;
    }

    private function hash(string $path): string
    {
        $hash = ! is_link($path) && is_file($path) ? hash_file('sha256', $path) : false;
        if ($hash === false) {
            throw new RuntimeException('Un adjunto falta o es un enlace simbólico. No se retiran archivos sin verificar.');
        }

        return $hash;
    }

    private function assertHash(string $path, string $expected): void
    {
        if ($this->hash($path) !== $expected) {
            throw new RuntimeException('Un adjunto cambió durante la migración. No se sobrescriben ni retiran copias diferentes.');
        }
    }
}
