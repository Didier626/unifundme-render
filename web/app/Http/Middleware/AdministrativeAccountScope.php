<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class AdministrativeAccountScope
{
    public function handle(Request $request, Closure $next)
    {
        if ($request->is('api/v1/investors/me/*', 'api/v1/entrepreneurs/me/*', 'api/v1/investments*',
            'api/v1/users/me/campaign-*', 'api/v1/users/me/shared-campaigns', 'api/v1/users/me/saved-campaigns*',
            'api/v1/campaigns/*/team*', 'api/v1/campaigns/*/collaboration*', 'api/v1/ai-campaign/*')) {
            abort_if($request->user()->isAdministrative(), 403, 'Las cuentas administrativas gestionan el sistema y no participan como donadores, emprendedores o integrantes de campañas.');
        }

        return $next($request);
    }
}
