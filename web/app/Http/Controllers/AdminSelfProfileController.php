<?php

namespace App\Http\Controllers;

use App\Models\AdminProfile;
use App\Support\Api;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AdminSelfProfileController extends Controller
{
    private function data(Request $request, AdminProfile $profile): array
    {
        return [...$profile->only(['first_name', 'last_name', 'display_name', 'bio', 'created_at']),
            'email' => $request->user()->email, 'access_level' => $profile->access_level];
    }

    public function show(Request $request)
    {
        $profile = AdminProfile::where('user_id', $request->user()->id)->where('is_active', true)->firstOrFail();

        return Api::ok($this->data($request, $profile));
    }

    public function update(Request $request)
    {
        $data = $request->validate([
            'firstName' => 'required|string|min:2|max:100', 'lastName' => 'required|string|min:2|max:100',
            'displayName' => 'nullable|string|max:150', 'bio' => 'nullable|string|max:2000',
            'accessLevel' => 'prohibited', 'isActive' => 'prohibited', 'userId' => 'prohibited',
            'canManageUsers' => 'prohibited', 'canManageFinances' => 'prohibited', 'canApproveCampaigns' => 'prohibited',
        ]);

        return DB::transaction(function () use ($request, $data) {
            $profile = AdminProfile::where('user_id', $request->user()->id)->where('is_active', true)->lockForUpdate()->firstOrFail();
            $profile->update(array_intersect_key(Api::snake($data), array_flip(['first_name', 'last_name', 'display_name', 'bio'])));

            return Api::ok($this->data($request, $profile->fresh()));
        });
    }
}
