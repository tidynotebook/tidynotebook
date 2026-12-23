import assert from 'node:assert/strict';
import test from 'node:test';
import type { NotificationHealth } from '@tidynotebook/core';
import { createMetrics } from './metrics.ts';

const health: NotificationHealth = {
  overdueSchedules: 2,
  overdueDeliveries: 1,
  missedSchedules: 0,
  failedAttempts: 0,
  deadLetters: 0,
  goneDeliveries: 0,
  goneRecipients: 0,
  finishedDeliveries: 0,
  acceptedWithoutReceipt: 0,
  unknownReceiptGaps: 0,
  monitoredReceipts: 0,
  monitoredReceiptGaps: 0,
  lateReceipts: 0,
  receiptFailureRecipients: 0,
  receiptResends: 0,
  maxDispatchLagSeconds: 7,
};

await test('requests become counters and cumulative duration buckets', () => {
  const metrics = createMetrics({ liveConnections: () => 3, pools: () => [] });
  metrics.request('api_read', 200, 20);
  metrics.request('api_read', 204, 700);
  metrics.request('api_read', 503, 60_000);
  const lines = metrics.render().split('\n');
  for (const line of [
    '# TYPE tidynotebook_http_requests_total counter',
    'tidynotebook_http_requests_total{route_group="api_read",status_class="2xx"} 2',
    'tidynotebook_http_requests_total{route_group="api_read",status_class="5xx"} 1',
    '# TYPE tidynotebook_http_request_duration_seconds histogram',
    'tidynotebook_http_request_duration_seconds_bucket{route_group="api_read",le="0.01"} 0',
    'tidynotebook_http_request_duration_seconds_bucket{route_group="api_read",le="0.05"} 1',
    'tidynotebook_http_request_duration_seconds_bucket{route_group="api_read",le="1"} 2',
    'tidynotebook_http_request_duration_seconds_bucket{route_group="api_read",le="10"} 2',
    'tidynotebook_http_request_duration_seconds_bucket{route_group="api_read",le="+Inf"} 3',
    'tidynotebook_http_request_duration_seconds_count{route_group="api_read"} 3',
    'tidynotebook_live_connections 3',
  ])
    assert.ok(lines.includes(line), line);
  assert.equal(lines.at(-1), '');
});

await test('two open pools with one name give one series', () => {
  const pool = { max: 5, total: 4, idle: 1, waiting: 2 };
  const text = createMetrics({
    liveConnections: () => 0,
    pools: () => [
      { ...pool, name: 'content' },
      { ...pool, name: 'content' },
    ],
  }).render();
  assert.match(text, /connections\{pool="content",state="active"\} 6\n/);
  assert.match(text, /max_connections\{pool="content"\} 10\n/);
  assert.equal(text.match(/waiting\{pool="content"\} 4\n/g)?.length, 1);
});

await test('an old reminder reading gives no value', () => {
  let time = 0;
  const metrics = createMetrics({
    liveConnections: () => 0,
    pools: () => [],
    now: () => time,
  });
  metrics.reminders(health);
  assert.match(metrics.render(), /queue_lag_seconds 7\n/);
  assert.match(metrics.render(), /overdue\{stage="schedule"\} 2\n/);
  time = 200_000;
  assert.doesNotMatch(metrics.render(), /reminder_queue/);
});
