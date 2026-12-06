/**
 * Central Configuration for EcoSync Dashboard
 * Single source of truth for backend endpoints and operational parameters.
 */
export const CONFIG = {
  // Configured Cloudflare Worker Base URL
  WORKER_BASE_URL: 'https://royal-cherry-470d.goutham-b250847ee.workers.dev',

  // Default graph display options
  DEFAULT_RANGE: 'day', // 'day' | 'week' | 'month' | 'year' | 'max'
  DEFAULT_METRIC: 'cost', // 'cost' (₹) | 'kwh'

  // Anomaly polling interval (ms)
  ANOMALY_POLL_INTERVAL_MS: 30000,

  // Network request timeout (ms)
  REQUEST_TIMEOUT_MS: 10000
};
