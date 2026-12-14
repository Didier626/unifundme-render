<?php

namespace App\Http\Middleware;

use App\Models\User;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;

class RequirePermanentPassword
{
    public function handle(Request $request, Closure $next)
    {
        $user = $request->user();
        $token = $user?->currentAccessToken();
        if ($user?->must_change_password || ($token instanceof PersonalAccessToken && in_array(User::PASSWORD_SETUP_ABILITY, $token->abilities, true))) {
            return response()->json([
                'code' => 'PASSWORD_CHANGE_REQUIRED',
                'message' => 'Cambia tu contraseña temporal antes de acceder al panel.',
            ], 403);
        }

        return $next($request);
    }
}
