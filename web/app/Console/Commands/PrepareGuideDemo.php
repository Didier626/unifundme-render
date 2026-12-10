<?php

namespace App\Console\Commands;

use App\Models\{Campaign, Category, User};
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Ramsey\Uuid\Uuid;

class PrepareGuideDemo extends Command
{
    protected $signature = 'campaigns:prepare-guide-demo {ownerEmail : Correo del emprendedor responsable} {--refresh-story : Renovar la fecha de la novedad de demostración}';

    protected $description = 'Prepara dos campañas sintéticas para verificar y capturar los recorridos públicos del manual';

    public const VIDEO_URL = 'https://www.youtube.com/watch?v=YE7VzlLtp-4';

    public function handle(): int
    {
        $owner = User::where('email', strtolower(trim($this->argument('ownerEmail'))))->first();
        if (! $owner || ! $owner->is_active || ! $owner->email_verified
            || ! $owner->roles()->where('name', 'entrepreneur')->exists()
            || ! $owner->entrepreneur?->identity_verified) {
            $this->error('Indica una cuenta activa de emprendedor con correo e identidad verificados.');

            return self::FAILURE;
        }

        $createdFiles = [];
        try {
            $campaigns = DB::transaction(function () use ($owner, &$createdFiles) {
                // Serialize repeated preparations for the same owner.
                User::whereKey($owner->id)->lockForUpdate()->firstOrFail();
                $category = Category::where('is_active', true)->whereIn('slug', ['tecnologia', 'technology'])->first()
                    ?? Category::where('is_active', true)->orderBy('sort_order')->orderBy('id')->firstOrFail();
                $campaigns = collect();
                foreach ([['laboratorio', 'Laboratorio comunitario', 10000], ['biblioteca', 'Biblioteca comunitaria', 15000]] as [$name, $title, $goal]) {
                    $campaign = Campaign::firstOrCreate(['slug' => 'guide-demo-'.$name.'-'.$owner->id], [
                        'creator_id' => $owner->id, 'category_id' => $category->id,
                        'campaign_type' => 'donation', 'title' => 'DEMO - '.$title,
                        'short_description' => 'Proyecto sintético para practicar los recorridos de UniFundMe.',
                        'description' => 'Campaña de demostración para el manual de usuario. Sus documentos y presupuesto son ejemplos sintéticos. Video de prueba: Big Buck Bunny, © 2008 Blender Foundation / www.bigbuckbunny.org, licencia CC BY 3.0. Fuente y licencia: https://peach.blender.org/about/.',
                        'goal_amount' => $goal, 'current_amount' => 0, 'min_investment' => 10,
                        'currency' => 'BOB', 'status' => 'published', 'published_at' => now(),
                        'cover_image_url' => '/logocrowd.jpg', 'video_url' => self::VIDEO_URL,
                    ]);
                    if ($campaign->creator_id !== $owner->id) {
                        throw new RuntimeException('El identificador de demostración pertenece a otra cuenta.');
                    }
                    if ($campaign->wasRecentlyCreated) {
                        $owner->entrepreneur()->increment('total_campaigns');
                        $campaign->categories()->sync([$category->id]);
                        foreach (['Equipamiento' => 60, 'Materiales' => 40] as $item => $percentage) {
                            $campaign->fundingPlan()->create([
                                'category' => $item, 'description' => 'Asignación de demostración.',
                                'amount' => $goal * $percentage / 100, 'percentage' => $percentage,
                                'sort_order' => $percentage === 60 ? 0 : 1,
                            ]);
                        }
                    }
                    $campaigns->push($campaign);
                }
                $main = $campaigns->first();
                $path = 'documents/guide-demo-'.$main->id.'.pdf';
                $disk = Storage::disk('local');
                if (! $disk->exists($path)) {
                    $pdf = Pdf::loadHTML('<html lang="es"><meta charset="UTF-8"><body><h1>Respaldo de demostración</h1><p>Proyecto sintético para el manual de UniFundMe.</p><p>Meta de ejemplo: Bs. 10.000. Equipamiento: Bs. 6.000. Materiales: Bs. 4.000.</p><p>Este archivo ilustra la consulta pública de evidencias.</p></body></html>')->output();
                    if (! $disk->put($path, $pdf)) {
                        throw new RuntimeException('No se pudo guardar el PDF de demostración.');
                    }
                    $createdFiles[] = $path;
                }
                $document = $this->demoRecord($main->documents(), 'document', [
                    'original_name' => 'respaldo-demostracion.pdf',
                    'file_url' => '/api/v1/private-files/'.$path, 'mime_type' => 'application/pdf',
                    'file_size_bytes' => $disk->size($path),
                    'justification' => 'Presupuesto sintético para practicar la consulta de evidencias.',
                    'status' => 'approved', 'is_public' => true,
                    'reviewer_notes' => 'Preparado exclusivamente como dato de demostración.',
                    'reviewed_at' => now(),
                ]);
                $milestone = $this->demoRecord($main->milestones(), 'preparation', [
                    'title' => 'DEMO - Preparación del espacio',
                    'description' => 'Etapa de ejemplo con respaldo público.',
                    'status' => 'completed', 'progress_percentage' => 100,
                    'completed_date' => now()->toDateString(), 'sort_order' => 0,
                    'evidence_urls' => [[
                        'title' => 'Presupuesto de demostración',
                        'url' => route('campaign.document.public', ['campaign' => $main->id, 'document' => $document->id], false),
                        'type' => 'application/pdf', 'uploaded_at' => now()->toIso8601String(),
                    ]],
                ]);
                $this->demoRecord($main->milestones(), 'materials', [
                    'title' => 'DEMO - Adquisición de materiales',
                    'description' => 'Etapa de ejemplo en ejecución.', 'status' => 'in_progress',
                    'progress_percentage' => 25, 'sort_order' => 1, 'evidence_urls' => [],
                ]);
                $update = $this->demoRecord($main->updates(), 'story', [
                    'title' => 'DEMO - Avance para el manual',
                    'author_id' => $owner->id, 'milestone_id' => $milestone->id, 'is_public' => true,
                    'content' => 'Publicación sintética para comprobar Novedades, historias y Bitácora. El presupuesto de ejemplo se encuentra en Evidencias.',
                    'attachments' => [],
                ]);
                if ($this->option('refresh-story')) {
                    $update->forceFill(['created_at' => now()])->save();
                }

                return $campaigns;
            });
            foreach ($campaigns as $campaign) {
                $this->line($campaign->title.' — '.url('/campaign/'.$campaign->id));
            }
            $this->info('Datos preparados. Usa --refresh-story para renovar la novedad de las últimas 24 horas.');

            return self::SUCCESS;
        } catch (\Throwable $error) {
            foreach ($createdFiles as $path) {
                Storage::disk('local')->delete($path);
            }
            report($error);
            $this->error('No se pudieron preparar los datos. Comprueba las categorías, las migraciones y el almacenamiento.');

            return self::FAILURE;
        }
    }

    private function demoRecord(HasMany $relation, string $key, array $attributes): Model
    {
        $id = Uuid::uuid5(Uuid::NAMESPACE_URL, 'unifundme-guide:'.$relation->getParent()->id.':'.$key)->toString();
        $record = $relation->find($id);
        if (! $record) {
            $record = $relation->make($attributes);
            $record->id = $id;
            $record->save();
        }

        return $record;
    }
}
