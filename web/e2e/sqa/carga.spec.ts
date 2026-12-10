import type { APIRequestContext, TestInfo } from '@playwright/test';
import { performance } from 'node:perf_hooks';
import { test, expect, fixtures as f, data } from '../tests/fixtures';

type Observation = { durationMs: number; status: number; error?: string };

async function measure(request: APIRequestContext, path: string): Promise<Observation> {
  const start = performance.now();
  try {
    const response = await request.get(path, { timeout: 10_000 });
    await response.body();
    return { durationMs: performance.now() - start, status: response.status() };
  } catch (error) {
    return { durationMs: performance.now() - start, status: 0, error: String(error) };
  }
}

async function record(testInfo: TestInfo, label: string, values: Observation[], elapsedMs: number) {
  const sorted = values.map(value => value.durationMs).sort((a, b) => a - b);
  const result = {
    label, samples: values.length, elapsedMs,
    p50Ms: sorted[Math.ceil(sorted.length * 0.50) - 1],
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1],
    maxMs: sorted.at(-1),
    errors: values.filter(value => value.status !== 200).length,
    requestsPerSecond: values.length / (elapsedMs / 1000),
    observations: values,
    environment: 'Laravel php -S local, SQLite temporal, un proceso servidor; sin servicios externos',
  };
  await testInfo.attach(label, { body: Buffer.from(JSON.stringify(result, null, 2)), contentType: 'application/json' });
  return result;
}

for (const target of ['catalogo', 'detalle'] as const) {
  test('SQA-REN-' + (target === 'catalogo' ? '01' : '02') + ' latencia local de ' + target, async ({ request }, testInfo) => {
    test.setTimeout(60_000);
    const path = target === 'catalogo'
      ? '/api/v1/campaigns/public'
      : '/api/v1/campaigns/public/' + f.campaigns.published;
    await data(await request.get(path));
    const start = performance.now();
    const values: Observation[] = [];
    for (let index = 0; index < 20; index++) values.push(await measure(request, path));
    const result = await record(testInfo, target, values, performance.now() - start);
    expect(result.errors).toBe(0);
    expect(result.p95Ms, 'Umbral exploratorio local propuesto de 2 segundos').toBeLessThanOrEqual(2000);
  });
}

test('SQA-EST-01 carga escalonada y recuperación del catálogo', async ({ request }, testInfo) => {
  test.setTimeout(90_000);
  const path = '/api/v1/campaigns/public';
  for (const concurrency of [1, 5, 10, 20]) {
    const start = performance.now();
    const values = await Promise.all(Array.from({ length: concurrency }, () => measure(request, path)));
    const result = await record(testInfo, 'concurrencia-' + concurrency, values, performance.now() - start);
    expect(result.errors, 'Detener la escalada si falla más del 25 %').toBeLessThanOrEqual(concurrency * 0.25);
    expect(result.errors).toBe(0);
  }
  await data(await request.get(path));
});

test('SQA-EST-02 ráfaga de detalle conserva los datos y recupera la consulta', async ({ request }, testInfo) => {
  test.setTimeout(60_000);
  const path = '/api/v1/campaigns/public/' + f.campaigns.published;
  const before = await data(await request.get(path));
  const start = performance.now();
  const values = await Promise.all(Array.from({ length: 20 }, () => measure(request, path)));
  const result = await record(testInfo, 'rafaga-detalle-20', values, performance.now() - start);
  expect(result.errors).toBe(0);
  const after = await data(await request.get(path));
  expect(after.id).toBe(before.id);
  expect(Number(after.currentAmount)).toBe(Number(before.currentAmount));
});
