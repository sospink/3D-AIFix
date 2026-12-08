import assert from 'node:assert/strict';
import { test } from 'node:test';
import { liveRouteUrl, readLiveRoute } from '../features/production/route';
import { monitorChartSeries, resourceValues } from '../features/admin/PlatformLoadChart';
import type { AdminPoint } from '../features/admin/adminTypes';

test('administrator detail routes survive refresh without a selected project', () => {
  for (const adminPanel of ['resources', 'models', 'system', 'monitoring', 'attention', 'audit'] as const) {
    const route = { page: 'workspace' as const, projectId: '', assetId: '', adminPanel };
    assert.deepEqual(readLiveRoute(liveRouteUrl(route).slice(1)), route);
  }
  assert.equal(readLiveRoute('?page=workspace&panel=arbitrary').adminPanel, undefined);
  assert.equal(readLiveRoute('?page=assets&panel=models').adminPanel, undefined);
  assert.equal(liveRouteUrl({ page: 'assets', projectId: '', assetId: '', adminPanel: 'models' }), '/?page=assets');
});

test('unobserved monitor history remains null and actual zero stays zero', () => {
  const missing: AdminPoint = {
    date: '2026-12-07', cpuPercent: null, memoryPercent: null, storageBytes: null,
    fileCount: null, apiRequests: null, apiErrors: null, samples: 0,
  };
  for (const mode of ['compute', 'storage', 'api'] as const) {
    assert.deepEqual(resourceValues(missing, mode), [null, null]);
  }
  const observed = { ...missing, cpuPercent: 0, memoryPercent: 38.5, storageBytes: 1572864, fileCount: 2, apiRequests: 0, apiErrors: 0, samples: 1 };
  assert.deepEqual(resourceValues(observed, 'compute'), [0, 38.5]);
  assert.deepEqual(resourceValues(observed, 'storage'), [1.5, 2]);
  assert.deepEqual(resourceValues(observed, 'api'), [0, 0]);
});

test('new monitoring shows actual minute samples until multiple daily observations exist', () => {
  const point: AdminPoint = { date: '2026-12-07', cpuPercent: 12, memoryPercent: 31, storageBytes: 2, fileCount: 1, apiRequests: 0, apiErrors: 0, samples: 1 };
  const minute = [{ ...point, date: '2026-12-07 11:00' }, { ...point, date: '2026-12-07 11:01', cpuPercent: 13 }];
  assert.deepEqual(monitorChartSeries([point], minute), { minute: true, points: minute, observedDays: 1 });
  const daily = [{ ...point, date: '2026-12-06' }, point];
  assert.deepEqual(monitorChartSeries(daily, minute), { minute: false, points: daily, observedDays: 2 });
  assert.deepEqual(monitorChartSeries([point], []), { minute: false, points: [point], observedDays: 1 });
});
