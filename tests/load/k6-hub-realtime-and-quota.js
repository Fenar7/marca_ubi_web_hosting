/**
 * @file k6-hub-realtime-and-quota.js
 * @description k6 load & quota stress benchmark for Client Hub portal endpoints and
 *              `keepalive-and-sweep` continuity route.
 *              Run: `k6 run -e BASE_URL=http://localhost:3003 tests/load/k6-hub-realtime-and-quota.js`
 */

import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 20,
  duration: '30s',
  thresholds: {
    http_req_duration: ['p(95)<800'],
    http_req_failed: ['rate<0.01'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3003';

export default function () {
  const loginRes = http.get(`${BASE_URL}/hub/login`);
  check(loginRes, {
    'hub login status 200': (r) => r.status === 200,
  });

  const cronUnauth = http.post(`${BASE_URL}/api/hub/cron/keepalive-and-sweep`, null, {
    headers: { Authorization: 'Bearer wrong-token' },
  });
  check(cronUnauth, {
    'cron unauthorized returns 401': (r) => r.status === 401,
  });

  sleep(1);
}
