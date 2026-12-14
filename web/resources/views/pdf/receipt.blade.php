<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Comprobante de aporte — UniFundMe</title>
<style>
    @page { margin: 36px; }
    body { font-family: DejaVu Sans, sans-serif; color: #17221b; font-size: 11px; line-height: 1.5; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .header { border-bottom: 2px solid #426f17; margin-bottom: 22px; }
    .header td { vertical-align: middle; padding: 0 0 14px; }
    .brand { width: 230px; height: auto; }
    h1 { font-size: 18px; margin: 0; }
    .heading { text-align: right; }
    .notice { padding: 12px; background: #f0f5ea; margin-bottom: 20px; }
    .details td { padding: 10px 8px; border-bottom: 1px solid #d8ded5; vertical-align: top; word-wrap: break-word; }
    .label { width: 27%; color: #536153; }
    .reference { font-size: 10px; word-wrap: break-word; }
    .total { background: #f9fafb; border: 1px solid #d8ded5; padding: 16px; margin-top: 24px; }
    .amount { font-size: 23px; color: #426f17; font-weight: bold; margin: 4px 0 0; }
    footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #d8ded5; color: #536153; font-size: 9px; }
</style>
</head>
<body>
<table class="header"><tr>
    <td><img class="brand" src="{{ $brandLogo }}" alt="UniFundMe"></td>
    <td class="heading"><h1>Comprobante de aporte</h1><span>UniFundMe</span></td>
</tr></table>
<div class="notice"><strong>Operación con saldo simulado.</strong><br>No se realizó un cobro bancario.</div>
<table class="details">
    <tr><td class="label">Referencia</td><td class="reference">{{ $investment->id }}</td></tr>
    <tr><td class="label">Donante</td><td>{{ $investment->investor->investor?->first_name }} {{ $investment->investor->investor?->last_name }}</td></tr>
    <tr><td class="label">Correo</td><td>{{ $investment->investor->email }}</td></tr>
    <tr><td class="label">Campaña</td><td>{{ $investment->campaign->title }}</td></tr>
    <tr><td class="label">Fecha y hora</td><td>{{ $investment->created_at->timezone('America/La_Paz')->format('d/m/Y H:i') }} (Bolivia)</td></tr>
    <tr><td class="label">Estado</td><td>{{ ['completed' => 'Registrado', 'pending' => 'Pendiente', 'refunded' => 'Reembolsado', 'failed' => 'No completado'][$investment->status] ?? $investment->status }}</td></tr>
    @if($investment->reward)<tr><td class="label">Recompensa</td><td>{{ $investment->reward->title }}</td></tr>
    @else<tr><td class="label">Recompensa</td><td>Sin recompensa</td></tr>@endif
    <tr><td class="label">Moneda</td><td>{{ $investment->currency === 'BOB' ? 'Bolivianos (BOB)' : $investment->currency }}</td></tr>
</table>
<div class="total">Total del aporte<p class="amount">{{ $investment->currency === 'BOB' ? 'Bs' : $investment->currency }} {{ number_format($investment->amount, 2, ',', '.') }}</p></div>
<footer>Comprobante digital generado por UniFundMe. Corresponde a una simulación y no acredita un pago bancario.</footer>
</body>
</html>
