<?php

namespace App\Http\Controllers;

use App\Services\PrivateFileLinks;
use App\Services\PrivateFileStorage;
use Illuminate\Http\Request;

class FileController extends Controller
{
    public function show(Request $request, string $path)
    {
        abort_if(str_contains($path, '..') || str_contains($path, '\\') || ! preg_match('#^(kyc|documents)/[a-zA-Z0-9._-]+$#D', $path), 404);
        PrivateFileLinks::authorizeDownload($request, $path);

        return PrivateFileStorage::response($path, inline: true);
    }
}
