<?php

// CLI bootstrap for the first administrator on a service without shell access.
// Passwords come exclusively from runtime secrets, never from arguments or logs.
use App\Models\AdminProfile;
use App\Models\User;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;

require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();
$email = strtolower(trim((string) getenv('BOOTSTRAP_ADMIN_EMAIL')));
$password = (string) getenv('BOOTSTRAP_ADMIN_PASSWORD');
if ($email === '' && $password === '') {
    exit(0);
}
$validator = Validator::make(['email' => $email, 'password' => $password], [
    'email' => 'required|email',
    'password' => ['required', 'min:12', 'regex:/^(?=.*[A-Z])(?=.*\d).+$/'],
]);
if ($validator->fails()) {
    fwrite(STDERR, "Configure a valid bootstrap email and password (12+ characters, uppercase and number).\n");
    exit(1);
}
try {
    DB::transaction(function () use ($email, $password): void {
        $existing = User::where('email', $email)->first();
        if ($existing) {
            if (! $existing->roles()->where('name', 'super_admin')->exists()) {
                throw new RuntimeException('Bootstrap refused: an existing account is not a superadministrator.');
            }
            // Never reset an existing administrator's password on redeploy.
            return;
        }
        $user = User::create([
            'email' => $email,
            'password_hash' => Hash::make($password),
            'is_active' => true,
            'email_verified' => true,
        ]);
        $user->assignRole('super_admin');
        AdminProfile::create(['user_id' => $user->id, 'first_name' => 'Administrador', 'access_level' => 'super_admin']);
    });
} catch (Throwable) {
    fwrite(STDERR, "Administrator bootstrap failed. Use an unused email or review the database configuration.\n");
    exit(1);
}
fwrite(STDOUT, "Administrator bootstrap checked. Remove bootstrap secrets after your first successful login.\n");
