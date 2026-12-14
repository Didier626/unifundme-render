<?php

namespace App\Http\Controllers;

use App\Models\Campaign;
use App\Models\CampaignMilestone;
use App\Models\CampaignStatusHistory;
use App\Models\CampaignUpdate;
use App\Models\Category;
use App\Services\CampaignFinance;
use App\Services\CampaignDisbursements;
use App\Services\CampaignPublication;
use App\Services\CampaignTeamPermissions;
use App\Services\FinancialMovementAudit;
use App\Services\FundingPlanBudget;
use App\Services\InvestmentEngine;
use App\Services\MilestoneState;
use App\Services\Notifier;
use App\Services\PrivateFileLinks;
use App\Services\PrivateUpdateAttachments;
use App\Services\ProfileReadiness;
use App\Support\Api;
use App\Support\CampaignTypes;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use App\Services\PublicImageStorage;
use App\Services\PrivateFileStorage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class CampaignController extends Controller
{
    public static function authorizeOwner(Request $r, Campaign $campaign, bool $allowAdmin = false): void
    {
        abort_unless($campaign->creator_id === $r->user()?->id || ($allowAdmin && $r->user()?->roles()->whereIn('name', ['admin', 'super_admin'])->exists()), 403, 'No tienes permiso para gestionar esta campaña.');
    }

    private function publicCampaign(Campaign $c): void
    {
        abort_unless($c->isPubliclyReadable(), 404);
    }

    public function categories()
    {
        return Api::ok(Category::where('is_active', true)->orderBy('sort_order')->get());
    }

    private function listing(Request $r, bool $public)
    {
        $r->validate(['campaignType' => 'sometimes|nullable|string|max:100', 'hasVideo' => 'sometimes|boolean']);
        $query = Campaign::with(['creator.entrepreneur', 'category', 'categories', 'rewards', 'fundingPlan', 'milestones']);
        if ($public) {
            $query->whereIn('status', Campaign::PUBLIC_STATUSES);
            if ($r->boolean('hasVideo')) {
                $query->whereNotNull('video_url')->whereRaw("TRIM(video_url) <> ''");
            }
        } else {
            $query->where('creator_id', $r->user()->id);
            if ($r->filled('status')) {
                $query->where('status', $r->input('status'));
            } elseif ($preset = $r->input('filterPreset')) {
                // Keep older API presets while exposing the precise groups used by the UI.
                $groups = [...Campaign::FILTER_GROUPS, 'draft' => ['draft', 'rejected'], 'approval' => ['pending_review', 'in_review', 'approved'], 'published' => ['published', 'partially_funded', 'funded'], 'archived' => ['failed', 'cancelled', 'completed', 'suspended']];
                if (isset($groups[$preset])) {
                    $query->whereIn('status', $groups[$preset]);
                }
            }
        }
        if ($r->filled('categoryId')) {
            $query->where(function ($q) use ($r) {
                $q->where('category_id', $r->input('categoryId'))->orWhereHas('categories', fn ($q) => $q->where('categories.id', $r->input('categoryId')));
            });
        }
        if ($r->filled('campaignType')) {
            $query->where('campaign_type', $r->input('campaignType'));
        }
        $search = $r->input('q', $r->input('search'));
        if ($search) {
            $query->where(fn ($q) => $q->where('title', 'like', '%'.$search.'%')->orWhere('short_description', 'like', '%'.$search.'%'));
        }
        foreach (['createdFrom' => ['created_at', '>='], 'createdTo' => ['created_at', '<='], 'endDateFrom' => ['end_date', '>='], 'endDateTo' => ['end_date', '<=']] as $input => [$field,$operator]) {
            if ($r->filled($input)) {
                $r->validate([$input => 'date']);
                $query->whereDate($field, $operator, $r->input($input));
            }
        }
        $sort = in_array($r->input('sortBy'), ['created_at', 'current_amount', 'goal_amount', 'end_date', 'title']) ? $r->input('sortBy') : 'created_at';
        $query->orderBy($sort, strtoupper($r->input('sortOrder', 'DESC')) === 'ASC' ? 'asc' : 'desc');
        $query->orderBy('id');

        return Api::ok(Api::page($query, $r, fn ($c) => $c->apiData()));
    }

    public function index(Request $r)
    {
        return $this->listing($r, false);
    }

    public function publicIndex(Request $r)
    {
        return $this->listing($r, true);
    }

    public function show(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign);

        return Api::ok($campaign->apiData());
    }

    public function publicShow(Campaign $campaign)
    {
        $this->publicCampaign($campaign);

        return Api::ok([...$campaign->apiData(),
            'entrepreneur_identity_verified' => $campaign->creator?->entrepreneur?->identity_verified,
        ]);
    }

    public function view(Campaign $campaign)
    {
        $this->publicCampaign($campaign);
        $campaign->increment('view_count');

        return Api::ok(['viewCount' => $campaign->view_count]);
    }

    public function save(Request $r, ProfileReadiness $readiness, ?Campaign $campaign = null)
    {
        $creating = ! $campaign?->exists;
        if ($creating) {
            $missing = $readiness->missing($r->user()->entrepreneur);
            abort_if((bool) $missing, 422, 'Completa tu perfil para crear campañas. Falta: '.implode(', ', $missing));
        } else {
            self::authorizeOwner($r, $campaign);
            CampaignTypes::requireSupported($campaign->campaign_type);
            abort_unless(in_array($campaign->status, ['draft', 'rejected']), 422, 'Solo se pueden editar campañas en borrador o rechazadas.');
        }
        $required = $creating ? 'required' : 'sometimes';
        $goal = $r->input('goalAmount');
        if (is_float($goal)) {
            $r->merge(['goalAmount' => json_encode($goal)]);
        }
        $planPositions = $r->validate(['fundingPlan.*.id' => 'sometimes|uuid', 'fundingPlan.*.sortOrder' => 'nullable|integer|min:0|max:2147483647']);
        $disbursement = $r->validate([
            'disbursementPlan' => 'sometimes|array|list|max:20',
            'disbursementPlan.*.id' => 'sometimes|uuid',
            'disbursementPlan.*.title' => 'required|string|min:3|max:200',
            'disbursementPlan.*.purpose' => 'required|string|max:2000',
            'disbursementPlan.*.expectedEvidence' => 'required|string|max:2000',
            'disbursementPlan.*.amountCents' => 'required|integer|min:1|max:999999999999999',
        ]);
        $r->validate(['campaignType' => ['sometimes', 'required', Rule::in(CampaignTypes::SUPPORTED)], 'campaign_type' => 'prohibited', 'type' => 'prohibited'], ['campaignType.in' => 'Selecciona donación o campaña con recompensas. La inversión accionaria no está disponible.']);
        $data = $r->validate(['title' => "$required|string|min:5|max:200", 'description' => "$required|string|min:30|max:100000", 'shortDescription' => 'nullable|string|max:1000', 'goalAmount' => $required.'|'.Campaign::GOAL_AMOUNT_RULES, 'categoryId' => 'sometimes|uuid|exists:categories,id', 'categoryIds' => 'sometimes|array|max:10', 'categoryIds.*' => 'uuid|exists:categories,id', 'endDate' => 'nullable|date|after:now', 'videoUrl' => 'nullable|url:http,https|max:2048', 'campaignType' => ['sometimes', Rule::in(CampaignTypes::SUPPORTED)], 'location' => 'nullable|string|max:255', 'rewards' => 'sometimes|array|max:30', 'rewards.*.title' => 'required|string|max:255', 'rewards.*.description' => 'nullable|string|max:5000', 'rewards.*.minPercentage' => 'required|numeric|min:0|max:100', 'rewards.*.maxPercentage' => 'required|numeric|min:0|max:100|gte:rewards.*.minPercentage', 'fundingPlan' => 'sometimes|array|max:30', 'fundingPlan.*.category' => 'required|string|max:150', 'fundingPlan.*.description' => 'nullable|string|max:2000', 'fundingPlan.*.amount' => 'required|numeric|min:0.01|max:9999999999999.99|decimal:0,2', 'fundingPlan.*.percentage' => 'nullable|numeric|min:0', 'fundingPlan.*.sortOrder' => 'nullable|integer|min:0']);

        if (isset($data['fundingPlan'])) {
            $data['fundingPlan'] = array_replace_recursive($data['fundingPlan'], $planPositions['fundingPlan'] ?? []);
        }

        return DB::transaction(function () use ($r, $data, $campaign, $creating, $disbursement) {
            if (! $creating) {
                $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
                CampaignTypes::requireSupported($campaign->campaign_type);
                abort_unless(in_array($campaign->status, ['draft', 'rejected']), 422, 'Solo se pueden editar campañas en borrador o rechazadas.');
            }
            $attrs = Api::snake(collect($data)->except(['categoryIds', 'rewards', 'fundingPlan'])->all());
            $categoryIds = $data['categoryIds'] ?? (isset($data['categoryId']) ? [$data['categoryId']] : null);
            if ($creating || $categoryIds !== null) {
                $attrs['category_id'] = $categoryIds[0] ?? Category::where('is_active', true)->value('id');
            }
            abort_if(($creating || $categoryIds !== null) && ! $attrs['category_id'], 422, 'No hay categorías disponibles. Ejecuta los seeders.');
            if ($creating) {
                $campaign = Campaign::create([...$attrs, 'creator_id' => $r->user()->id, 'slug' => Str::slug($data['title']).'-'.Str::lower(Str::random(8))]);
                $r->user()->entrepreneur()->increment('total_campaigns');
            } else {
                $campaign->update($attrs);
            }
            if ($categoryIds !== null) {
                $campaign->categories()->sync($categoryIds);
            } elseif ($creating) {
                $campaign->categories()->sync([$campaign->category_id]);
            }
            if (isset($data['rewards'])) {
                $campaign->rewards()->delete();
                foreach ($data['rewards'] as $tier) {
                    $campaign->rewards()->create([...Api::snake($tier), 'currency' => $campaign->currency ?? 'BOB']);
                }
            }
            $campaign->refresh();
            CampaignTypes::requireRewards($campaign);
            $disbursements = app(CampaignDisbursements::class);
            if (isset($disbursement['disbursementPlan'])) {
                $disbursements->replacePlan($campaign, $disbursement['disbursementPlan']);
            } elseif (isset($data['goalAmount']) && ! $creating) {
                $disbursements->validateTotal($campaign);
            }
            $budget = app(FundingPlanBudget::class);
            if (isset($data['fundingPlan'])) {
                $budget->replace($campaign, $data['fundingPlan']);
            } elseif (isset($data['goalAmount']) && ! $creating) {
                $budget->replace($campaign, $budget->inputs($campaign));
            }

            return Api::ok($campaign->fresh()->apiData(), $creating ? 201 : 200);
        });
    }

    public function transition(Request $r, Campaign $campaign, Notifier $notifier, CampaignPublication $publication)
    {
        self::authorizeOwner($r, $campaign);

        return DB::transaction(function () use ($r, $campaign, $notifier, $publication) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            self::authorizeOwner($r, $campaign);
            CampaignTypes::requireSupported($campaign->campaign_type);
            $publish = str_ends_with($r->path(), '/publish');
            $allowed = $publish ? ['approved'] : ['draft', 'rejected'];
            abort_unless(in_array($campaign->status, $allowed), 422, 'La campaña no permite esta transición de estado.');
            if ($publish) {
                $publication->validate($campaign);
            } else {
                CampaignTypes::requireRewards($campaign);
            }
            $old = $campaign->status;
            $next = $publish ? 'published' : 'pending_review';
            $campaign->update(['status' => $next, ...($publish ? ['published_at' => $campaign->published_at ?? now()] : [])]);
            CampaignStatusHistory::create(['campaign_id' => $campaign->id, 'from_status' => $old, 'to_status' => $next, 'changed_by' => $r->user()->id, 'reason' => $publish ? 'Lanzamiento público' : 'Envío para revisión']);
            $notifier->send($campaign->creator_id, 'campaign_'.$next, 'Estado de campaña actualizado', $campaign->title.': '.$next, $campaign->id);

            return Api::ok($campaign->fresh()->apiData());
        });
    }

    public function returnToDraft(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign);

        return DB::transaction(function () use ($r, $campaign) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            self::authorizeOwner($r, $current);
            abort_unless(
                $current->status === 'approved' && $current->end_date && $current->end_date->lessThanOrEqualTo(now()),
                422,
                'Solo puedes devolver a borrador una campaña aprobada con fecha vencida.'
            );
            $current->update(['status' => 'draft']);
            CampaignStatusHistory::create([
                'campaign_id' => $current->id,
                'from_status' => 'approved',
                'to_status' => 'draft',
                'changed_by' => $r->user()->id,
                'reason' => 'Devolución a borrador por fecha vencida. Requiere nueva revisión.',
            ]);

            return Api::ok($current->fresh()->apiData());
        });
    }

    public function history(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign, true);

        return Api::ok(CampaignStatusHistory::with('actor.admin')->where('campaign_id', $campaign->id)->latest()->get()->map(fn ($h) => [...$h->attributesToArray(), 'feedback' => $h->reason, 'changed_by_email' => $h->actor?->email, 'changed_by_name' => $h->isAutomaticClosure() ? 'Sistema (cierre automático)' : ($h->actor?->admin?->first_name ?? $h->actor?->email)]), 200, false);
    }

    public function destroy(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign, true);

        return DB::transaction(function () use ($campaign, $r) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            abort_if($campaign->investments()->exists(), 422, 'La campaña tiene inversiones y no puede eliminarse.');
            abort_if($campaign->financialMovements()->withTrashed()->exists(), 422, 'La campaña tiene movimientos financieros con trazabilidad y no puede eliminarse.');
            if ($campaign->creator_id === $r->user()->id) {
                abort_unless(in_array($campaign->status, ['draft', 'rejected']), 422, 'Solo se pueden eliminar borradores o campañas rechazadas.');
            }
            $campaign->creator?->entrepreneur()->where('total_campaigns', '>', 0)->decrement('total_campaigns');
            $campaign->delete();

            return Api::ok();
        });
    }

    public function finalize(Request $r, Campaign $campaign, InvestmentEngine $engine)
    {
        self::authorizeOwner($r, $campaign);

        return Api::ok($engine->finalize($campaign, $r->user()->id)->apiData());
    }

    public function cover(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign);
        $r->validate(['file' => 'required|file|mimes:jpg,jpeg,png,webp,avif|max:10240']);

        return DB::transaction(function () use ($r, $campaign) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            self::authorizeOwner($r, $current);
            $url = app(PublicImageStorage::class)->store($r->file('file'), 'campaigns/'.$current->id.'/cover');
            $current->update(['cover_image_url' => $url]);

            return Api::ok($current->fresh()->apiData());
        });
    }

    public function progress(Request $r, Campaign $campaign, CampaignFinance $finance)
    {
        self::authorizeOwner($r, $campaign, true);

        return Api::ok($finance->progress($campaign));
    }

    public function publicProgress(Campaign $campaign, CampaignFinance $finance)
    {
        $this->publicCampaign($campaign);

        return Api::ok($finance->progress($campaign));
    }

    public function analytics(Request $r, Campaign $campaign, CampaignFinance $finance)
    {
        self::authorizeOwner($r, $campaign, true);

        return Api::ok($finance->analytics($campaign));
    }

    public function summary(Request $r)
    {
        $campaigns = Campaign::where('creator_id', $r->user()->id)->get();
        $total = (float) $campaigns->sum('current_amount');

        return Api::ok(['totalCampaigns' => $campaigns->count(), 'activeCampaigns' => $campaigns->whereIn('status', ['published', 'partially_funded'])->count(), 'fundedCampaigns' => $campaigns->where('status', 'funded')->count(), 'draftCampaigns' => $campaigns->where('status', 'draft')->count(), 'totalRaised' => $total, 'totalGoalAmount' => (float) $campaigns->sum('goal_amount'), 'totalInvestors' => (int) $campaigns->sum('investor_count'), 'averageFundingPercentage' => $campaigns->count() ? $campaigns->avg(fn ($c) => $c->goal_amount > 0 ? $c->current_amount / $c->goal_amount * 100 : 0) : 0, 'currency' => 'BOB']);
    }

    public function investors(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign, true);
        $query = $campaign->investments()->with(['investor.investor', 'reward'])->where('status', 'completed')->latest();
        $items = $query->get()->groupBy('investor_id')->map(function ($items) {
            $i = $items->first();
            $p = $i->investor?->investor;

            return ['userId' => $i->investor_id, 'firstName' => $p?->first_name ?? 'Usuario', 'lastName' => $p?->last_name ?? '', 'displayName' => $p?->display_name, 'avatarUrl' => $p?->avatar_url, 'location' => $p?->city, 'bio' => $p?->bio, 'email' => $i->investor?->email, 'totalInvested' => (float) $items->sum('amount'), 'investmentCount' => $items->count(), 'lastInvestmentAt' => $i->created_at, 'investmentId' => $i->id, 'rewardTitle' => $i->reward?->title];
        })->values();
        $limit = max(1, min(100, (int) $r->input('limit', 20)));
        $page = max(1, (int) $r->input('page', 1));
        $slice = $items->slice(($page - 1) * $limit, $limit)->values();

        return Api::ok(['data' => $slice, 'meta' => ['totalItems' => $items->count(), 'itemCount' => $slice->count(), 'itemsPerPage' => $limit, 'totalPages' => max(1, (int) ceil($items->count() / $limit)), 'currentPage' => $page]]);
    }

    public function documents(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign, true);

        return Api::ok($campaign->documents()->latest()->get()->map(fn ($document) => PrivateFileLinks::documentData($document)), 200, false);
    }

    public function uploadDocument(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign);
        $data = $r->validate(['file' => 'required|file|mimes:pdf,jpg,jpeg,png,webp,doc,docx|max:20480', 'justification' => 'nullable|string|max:5000', 'uploadId' => 'nullable|uuid']);
        $f = $r->file('file');
        $fingerprint = hash('sha256', hash_file('sha256', $f->getRealPath())."\0".$f->getClientOriginalName()."\0".($data['justification'] ?? ''));
        $path = null;
        try {
            $document = DB::transaction(function () use ($r, $campaign, $data, $f, $fingerprint, &$path) {
                $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
                self::authorizeOwner($r, $current);
                if (! empty($data['uploadId'])) {
                    $existing = $current->documents()->where('upload_key', $data['uploadId'])->first();
                    if ($existing) {
                        abort_unless(hash_equals($existing->upload_fingerprint ?? '', $fingerprint), 409, 'Este identificador de subida ya corresponde a otro archivo.');

                        return $existing;
                    }
                }
                $path = PrivateFileStorage::store($f, 'documents');
                abort_unless($path, 500, 'No se pudo guardar el documento.');

                return $current->documents()->create([
                    'file_url' => '/api/v1/private-files/'.$path, 'original_name' => $f->getClientOriginalName(),
                    'mime_type' => $f->getMimeType(), 'file_size_bytes' => $f->getSize(),
                    'justification' => $data['justification'] ?? null, 'upload_key' => $data['uploadId'] ?? null,
                    'upload_fingerprint' => ! empty($data['uploadId']) ? $fingerprint : null,
                ])->fresh();
            });
        } catch (\Throwable $failure) {
            if ($path) {
                PrivateFileStorage::discard($path);
            }

            throw $failure;
        }

        return Api::ok(PrivateFileLinks::documentData($document), 201, false);
    }

    public function deleteDocument(Request $r, Campaign $campaign, string $document)
    {
        self::authorizeOwner($r, $campaign);

        DB::transaction(function () use ($r, $campaign, $document) {
            $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            self::authorizeOwner($r, $current);
            $doc = $current->documents()->findOrFail($document);
            abort_unless(in_array($current->status, ['draft', 'rejected']), 422, 'Solo se pueden eliminar documentos de campañas en borrador o rechazadas.');
            $doc->delete();
        });

        return Api::ok();
    }

    public function update(Request $r, Campaign $campaign, Notifier $notifier)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'publishUpdates', true);
        $r->merge(['isPublic' => $r->has('isPublic') ? $r->boolean('isPublic') : true]);
        $data = $r->validate([
            'clientId' => 'sometimes|uuid',
            'title' => 'required|string|max:200',
            'content' => 'required|string|max:20000',
            'isPublic' => 'boolean',
            'milestoneId' => ['bail', 'nullable', 'uuid', Rule::exists('campaign_milestones', 'id')->where('campaign_id', $campaign->id)],
            'attachments' => 'sometimes|array|max:10',
            'file' => 'nullable|file|mimes:jpg,jpeg,png,webp,avif,mp4,webm,pdf|max:51200',
        ], [
            'milestoneId.exists' => 'El hito seleccionado no pertenece a esta campaña o ya no está disponible.',
            'milestoneId.uuid' => 'El identificador del hito no es válido.',
        ]);

        $fileFingerprint = $r->hasFile('file') ? hash_file('sha256', $r->file('file')->getRealPath()).'|'.$r->file('file')->getClientOriginalName() : '';
        $fingerprint = hash('sha256', json_encode(collect($data)->except(['clientId', 'file'])->all(), JSON_THROW_ON_ERROR).'|'.$fileFingerprint);
        $storedPath = null;
        $attachmentDisk = $data['isPublic'] ? PublicImageStorage::diskName() : PrivateFileStorage::diskName();
        if (! $data['isPublic']) {
            foreach ($data['attachments'] ?? [] as $attachment) {
                if (is_array($attachment) && array_key_exists('url', $attachment)) {
                    throw ValidationException::withMessages(['attachments' => 'Para una novedad privada, adjunta el archivo directamente. Un enlace público o externo no garantiza su privacidad.']);
                }
            }
        }
        try {
            return DB::transaction(function () use ($r, $campaign, $data, $notifier, $attachmentDisk, $fingerprint, &$storedPath) {
                $current = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
                CampaignTeamPermissions::authorize($r, $current, 'publishUpdates', true);
                $existing = isset($data['clientId']) ? CampaignUpdate::whereKey($data['clientId'])->first() : null;
                if ($existing) {
                    abort_unless($existing->campaign_id === $current->id && $existing->author_id === $r->user()->id
                        && hash_equals($existing->request_fingerprint ?? '', $fingerprint), 409, 'La novedad ya se guardó con otros datos. Actualiza la campaña.');

                    return Api::ok($existing->load('milestone'), 201);
                }
                if (isset($data['milestoneId']) && ! $current->milestones()->whereKey($data['milestoneId'])->lockForUpdate()->first()) {
                    throw ValidationException::withMessages(['milestoneId' => 'El hito seleccionado no pertenece a esta campaña o ya no está disponible.']);
                }
                $attachments = $data['attachments'] ?? [];
                $update = $current->updates()->make(['author_id' => $r->user()->id, 'milestone_id' => $data['milestoneId'] ?? null, 'title' => $data['title'], 'content' => $data['content'], 'is_public' => $data['isPublic'], 'attachments' => $attachments,
                    'request_fingerprint' => isset($data['clientId']) ? $fingerprint : null]);
                if (isset($data['clientId'])) {
                    $update->id = $data['clientId'];
                }
                $update->save();
                if ($r->hasFile('file')) {
                    $file = $r->file('file');
                    $mime = $file->getMimeType();
                    $type = str_starts_with($mime, 'video/') ? 'video' : (str_contains($mime, 'pdf') ? 'document' : 'image');
                    $storedPath = $data['isPublic']
                        ? $file->store('updates', ['disk' => $attachmentDisk] + PublicImageStorage::writeOptions())
                        : PrivateFileStorage::store($file, 'updates/'.$update->id);
                    abort_unless($storedPath, 500, 'No se pudo guardar el archivo de la actualización.');
                    $url = $data['isPublic']
                        ? ($attachmentDisk === 'public' ? '/storage/'.$storedPath : Storage::disk($attachmentDisk)->url($storedPath))
                        : PrivateUpdateAttachments::url($update, basename($storedPath));
                    $attachments[] = ['name' => $file->getClientOriginalName(), 'url' => $url, 'type' => $type];
                    $update->update(['attachments' => $attachments]);
                }
                CampaignTeamPermissions::record($r, $current, 'update_published', 'update', $update->id, ['title' => $update->title]);
                if ($data['isPublic'] && in_array($current->status, Campaign::PUBLIC_STATUSES, true)) {
                    $notifier->campaignUpdatePublished($current, $update);
                }

                return Api::ok($update->load('milestone'), 201);
            });
        } catch (\Throwable $e) {
            if ($storedPath) {
                if ($data['isPublic']) {
                    Storage::disk($attachmentDisk)->delete($storedPath);
                } else {
                    PrivateFileStorage::discard($storedPath);
                }
            }
            throw $e;
        }
    }

    public function stories()
    {
        $updates = CampaignUpdate::with('campaign.creator.entrepreneur')->where('is_public', true)->where('created_at', '>=', now()->subDay())->whereHas('campaign', fn ($q) => $q->whereIn('status', Campaign::PUBLIC_STATUSES))->latest()->limit(200)->get();

        return Api::ok($updates->groupBy('campaign_id')->map(function ($items) {
            $c = $items->first()->campaign;
            $p = $c->creator?->entrepreneur;

            return ['campaignId' => $c->id, 'campaignTitle' => $c->title, 'campaignCoverImageUrl' => $c->cover_image_url, 'entrepreneurName' => $p?->display_name ?? trim(($p?->first_name ?? '').' '.($p?->last_name ?? '')), 'entrepreneurAvatar' => $p?->avatar_url, 'stories' => $items->map(fn ($u) => $u->only(['id', 'title', 'content', 'attachments', 'created_at']))->values()->all()];
        })->values());
    }

    public function saveFundingPlan(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign);
        abort_unless(in_array($campaign->status, ['draft', 'rejected']), 422, 'Solo se pueden editar campañas en borrador o rechazadas.');
        $data = $r->validate([
            'fundingPlan' => 'present|array|max:30',
            'fundingPlan.*.id' => 'sometimes|uuid',
            'fundingPlan.*.category' => 'required|string|max:150',
            'fundingPlan.*.description' => 'nullable|string|max:2000',
            'fundingPlan.*.amount' => 'required|numeric|min:0.01|max:9999999999999.99|decimal:0,2',
            'fundingPlan.*.percentage' => 'nullable|numeric|min:0',
            'fundingPlan.*.sortOrder' => 'nullable|integer|min:0|max:2147483647',
        ]);

        app(FundingPlanBudget::class)->replace($campaign, $data['fundingPlan']);

        return Api::ok(FundingPlanBudget::present($campaign->fresh()));
    }

    public function addFundingPlanItem(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign);
        abort_unless(in_array($campaign->status, ['draft', 'rejected']), 422, 'Solo se pueden editar campañas en borrador o rechazadas.');
        $data = $r->validate([
            'category' => 'required|string|max:150',
            'description' => 'nullable|string|max:2000',
            'amount' => 'required|numeric|min:0.01|max:9999999999999.99|decimal:0,2',
            'percentage' => 'nullable|numeric|min:0',
            'sortOrder' => 'nullable|integer|min:0|max:2147483647',
        ]);
        $item = app(FundingPlanBudget::class)->append($campaign, $data);

        return Api::ok(FundingPlanBudget::itemData($item, $campaign->fresh()), 201);
    }

    public function deleteFundingPlanItem(Request $r, Campaign $campaign, string $itemId)
    {
        self::authorizeOwner($r, $campaign);
        abort_unless(in_array($campaign->status, ['draft', 'rejected']), 422, 'Solo se pueden editar campañas en borrador o rechazadas.');
        app(FundingPlanBudget::class)->remove($campaign, $itemId);

        return Api::ok();
    }

    public function financialMovements(Request $r, Campaign $campaign)
    {
        self::authorizeOwner($r, $campaign, true);
        $query = $campaign->financialMovements()->with('creator')->orderByDesc('movement_date')->orderBy('id');

        if ($r->filled('type')) {
            $query->where('type', $r->input('type'));
        }
        if ($r->filled('category')) {
            $query->where('category', $r->input('category'));
        }
        if ($r->filled('dateFrom')) {
            $query->whereDate('movement_date', '>=', $r->input('dateFrom'));
        }
        if ($r->filled('dateTo')) {
            $query->whereDate('movement_date', '<=', $r->input('dateTo'));
        }

        return Api::ok(Api::page($query, $r));
    }

    public function addFinancialMovement(Request $r, Campaign $campaign, FinancialMovementAudit $audit)
    {
        self::authorizeOwner($r, $campaign);
        $data = $r->validate([
            'clientId' => 'sometimes|uuid',
            'type' => 'required|in:income,expense',
            'concept' => 'required|string|min:3|max:200',
            'category' => 'required|string|min:2|max:150',
            'amount' => 'required|numeric|min:0.01|max:9999999999999.99|decimal:0,2',
            'movementDate' => 'required|date',
            'referenceNumber' => 'nullable|string|max:100',
            'notes' => 'nullable|string|max:2000',
            'receipt' => 'nullable|file|mimes:pdf,jpg,jpeg,png,webp|max:10240',
            'source' => 'prohibited',
            'investmentId' => 'prohibited',
            'status' => 'prohibited',
            'version' => 'prohibited',
        ]);

        $movement = $audit->createManual($campaign, $r->user()->id, $data, $r->file('receipt'));

        return Api::ok($movement, 201);
    }

    public function updateFinancialMovement(Request $r, Campaign $campaign, string $movementId, FinancialMovementAudit $audit)
    {
        self::authorizeOwner($r, $campaign);
        $data = $r->validate([
            'concept' => 'sometimes|string|min:3|max:200',
            'category' => 'sometimes|string|min:2|max:150',
            'referenceNumber' => 'nullable|string|max:100',
            'notes' => 'nullable|string|max:2000',
            'source' => 'prohibited',
            'investmentId' => 'prohibited',
            'status' => 'prohibited',
            'amount' => 'prohibited',
        ]);

        $movement = $audit->update($campaign, $movementId, $r->user()->id, Api::snake($data));

        return Api::ok($movement->fresh());
    }

    public function deleteFinancialMovement(Request $r, Campaign $campaign, string $movementId, FinancialMovementAudit $audit)
    {
        self::authorizeOwner($r, $campaign);
        $audit->delete($campaign, $movementId, $r->user()->id);

        return Api::ok();
    }

    public function uploadMovementReceipt(Request $r, Campaign $campaign, string $movementId, FinancialMovementAudit $audit)
    {
        self::authorizeOwner($r, $campaign);
        $r->validate([
            'clientId' => 'sometimes|uuid',
            'receipt' => 'required|file|mimes:pdf,jpg,jpeg,png,webp|max:10240',
        ]);

        $movement = $audit->replaceReceipt($campaign, $movementId, $r->user()->id, $r->file('receipt'), $r->input('clientId'));

        return Api::ok($movement->fresh());
    }

    public function financialMovementHistory(Request $r, Campaign $campaign, string $movementId, FinancialMovementAudit $audit)
    {
        self::authorizeOwner($r, $campaign, true);
        $movement = $campaign->financialMovements()->withTrashed()->findOrFail($movementId);

        return Api::ok($audit->history($movement));
    }

    public function addMilestone(Request $r, Campaign $campaign)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
        $data = $r->validate([
            'clientId' => 'sometimes|uuid',
            'title' => 'required|string|min:3|max:200',
            'description' => 'nullable|string|max:5000',
            'targetDate' => 'nullable|date',
            'completedDate' => 'nullable|date|before_or_equal:today',
            'status' => 'sometimes|in:pending,in_progress,completed,delayed',
            'progressPercentage' => 'sometimes|integer|min:0|max:100',
            'sortOrder' => 'nullable|integer|min:0|max:2147483647',
        ]);

        $milestone = DB::transaction(function () use ($r, $campaign, $data) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
            $existing = isset($data['clientId']) ? CampaignMilestone::whereKey($data['clientId'])->lockForUpdate()->first() : null;
            abort_if($existing && $existing->campaign_id !== $campaign->id, 409, 'El identificador del hito ya está en uso.');
            $values = MilestoneState::attributes(collect($data)->except('clientId')->all(), $existing);
            $values['sort_order'] = $data['sortOrder'] ?? $existing?->sort_order ?? min(2147483647, ($campaign->milestones()->max('sort_order') ?? -1) + 1);
            if ($existing) {
                foreach ($values as $field => $value) {
                    $stored = $existing->getAttribute($field);
                    $stored = $stored instanceof \DateTimeInterface ? $stored->format('Y-m-d') : $stored;
                    abort_unless((string) $stored === (string) $value, 409, 'El hito ya fue guardado con otros datos. Actualiza la lista y edita el registro existente.');
                }

                return $existing;
            }

            $created = $campaign->milestones()->make([...$values, 'evidence_urls' => []]);
            if (isset($data['clientId'])) {
                $created->id = $data['clientId'];
            }
            $created->save();
            CampaignTeamPermissions::record($r, $campaign, 'milestone_created', 'milestone', $created->id, ['title' => $created->title]);

            return $created;
        });

        return Api::ok($milestone, 201);
    }

    public function updateMilestone(Request $r, Campaign $campaign, string $milestoneId, Notifier $notifier)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
        $milestone = $campaign->milestones()->findOrFail($milestoneId);
        $data = $r->validate([
            'title' => 'sometimes|string|min:3|max:200',
            'description' => 'nullable|string|max:5000',
            'targetDate' => 'nullable|date',
            'completedDate' => 'nullable|date|before_or_equal:today',
            'status' => 'sometimes|in:pending,in_progress,completed,delayed',
            'progressPercentage' => 'sometimes|integer|min:0|max:100',
            'sortOrder' => 'nullable|integer|min:0|max:2147483647',
        ]);

        return DB::transaction(function () use ($r, $campaign, $milestone, $data, $notifier) {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
            $current = $campaign->milestones()->whereKey($milestone->id)->lockForUpdate()->firstOrFail();
            $notify = $current->status !== 'completed' && ($data['status'] ?? '') === 'completed';
            $current->fill(MilestoneState::attributes($data, $current));
            abort_if($current->disbursement_cents !== null && ! in_array($campaign->status, ['draft', 'rejected'], true)
                && $current->isDirty(['title', 'description']), 422, 'El título y el uso de fondos de un hito del plan aprobado se conservan durante la campaña.');
            $current->save();
            if ($current->wasChanged()) {
                CampaignTeamPermissions::record($r, $campaign, 'milestone_updated', 'milestone', $current->id, ['title' => $current->title, 'status' => $current->status]);
            }
            if ($notify) {
                foreach ($campaign->investments()->where('status', 'completed')->pluck('investor_id')->unique() as $investor) {
                    $notifier->send($investor, 'milestone_completed', 'Hito de campaña completado', $campaign->title.': '.$current->title, $campaign->id);
                }
            }

            return Api::ok($current->fresh());
        });
    }

    public function deleteMilestone(Request $r, Campaign $campaign, string $milestoneId)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
        $milestone = $campaign->milestones()->findOrFail($milestoneId);
        DB::transaction(function () use ($r, $campaign, $milestone): void {
            $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
            CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
            $current = $campaign->milestones()->whereKey($milestone->id)->lockForUpdate()->firstOrFail();
            abort_if($current->disbursement_cents !== null && ! in_array($campaign->status, ['draft', 'rejected'], true),
                422, 'Este hito forma parte del plan de desembolsos aprobado.');
            $current->delete();
            CampaignTeamPermissions::record($r, $campaign, 'milestone_deleted', 'milestone', $milestone->id, ['title' => $milestone->title]);
        });

        return Api::ok();
    }

    public function uploadMilestoneEvidence(Request $r, Campaign $campaign, string $milestoneId)
    {
        CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
        $milestone = $campaign->milestones()->findOrFail($milestoneId);
        $data = $r->validate([
            'file' => 'required|file|mimes:pdf,jpg,jpeg,png,webp,mp4,webm,doc,docx|max:51200',
            'title' => 'required|string|max:200',
            'description' => 'nullable|string|max:2000',
            'uploadId' => 'nullable|uuid',
        ]);

        $stored = null;
        try {
            return DB::transaction(function () use ($r, $campaign, $milestone, $data, &$stored) {
                $campaign = Campaign::whereKey($campaign->id)->lockForUpdate()->firstOrFail();
                CampaignTeamPermissions::authorize($r, $campaign, 'manageMilestones', true);
                $current = $campaign->milestones()->whereKey($milestone->id)->lockForUpdate()->firstOrFail();
                $file = $r->file('file');
                $fingerprint = hash('sha256', hash_file('sha256', $file->getRealPath())."\0".$file->getClientOriginalName()."\0".$data['title']."\0".($data['description'] ?? ''));
                $evidence = $current->evidence_urls ?? [];
                $id = $data['uploadId'] ?? (string) Str::uuid();
                foreach ($evidence as $item) {
                    if (($item['id'] ?? null) === $id) {
                        abort_unless(hash_equals($item['upload_fingerprint'] ?? '', $fingerprint), 409, 'Este identificador ya corresponde a otra evidencia.');

                        return Api::ok($current);
                    }
                }
                $stored = PrivateFileStorage::store($file, 'milestones/'.$current->id);
                abort_unless($stored, 500, 'No se pudo guardar la evidencia.');
                $mime = $file->getMimeType();
                $evidence[] = [
                    'id' => $id, 'title' => $data['title'], 'description' => $data['description'] ?? null,
                    'url' => route('milestone.evidence', ['campaign' => $campaign->id, 'milestone' => $current->id, 'evidence' => $id], false),
                    'type' => str_starts_with($mime, 'video/') ? 'video' : (str_starts_with($mime, 'image/') ? 'image' : 'document'),
                    'fileName' => $file->getClientOriginalName(), 'uploadedAt' => now()->toIso8601String(), 'upload_fingerprint' => $fingerprint, 'storage_name' => basename($stored),
                ];
                $current->update(['evidence_urls' => $evidence]);
                CampaignTeamPermissions::record($r, $campaign, 'milestone_evidence_added', 'milestone', $current->id, ['title' => $data['title']]);

                return Api::ok($current->fresh());
            });
        } catch (\Throwable $error) {
            if ($stored) {
                PrivateFileStorage::discard($stored);
            }
            throw $error;
        }
    }
}
