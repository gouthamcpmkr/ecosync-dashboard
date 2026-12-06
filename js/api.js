import { CONFIG } from './config.js';

/**
 * Robust, read-only API Client for the Cloudflare Worker backend.
 * Enforces timeouts, error normalization, and strict read-only operation.
 */
class ApiClient {
  constructor(baseUrl) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
  }

  /**
   * Internal GET request runner with timeout and abort support.
   */
  async _get(path, queryParams = {}, externalSignal = null) {
    const url = new URL(this.baseUrl + path);
    Object.entries(queryParams).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.append(key, value);
      }
    });

    const timeoutController = new AbortController();
    const timeoutId = setTimeout(() => timeoutController.abort(), CONFIG.REQUEST_TIMEOUT_MS);

    // Merge external signal with timeout
    const signal = externalSignal
      ? anySignal([externalSignal, timeoutController.signal])
      : timeoutController.signal;

    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'Accept': 'application/json'
        },
        signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        let errorDetails = '';
        try {
          const errJson = await response.json();
          errorDetails = errJson.message || errJson.error || JSON.stringify(errJson);
        } catch {
          errorDetails = await response.text();
        }
        throw new Error(`API error ${response.status}: ${errorDetails || response.statusText}`);
      }

      return await response.json();
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error(`Request timed out or cancelled for ${path}`);
      }
      throw err;
    }
  }

  /**
   * Fetch owner & organization details.
   */
  async fetchOwner(signal = null) {
    return this._get('/api/owner', {}, signal);
  }

  /**
   * Fetch list of registered assets (rooms and machines).
   */
  async fetchDevices(signal = null) {
    return this._get('/api/devices', {}, signal);
  }

  /**
   * Fetch aggregate telemetry summary.
   * @param {string|null} deviceId Optional device identifier.
   */
  async fetchDashboardSummary(deviceId = null, signal = null) {
    const params = deviceId ? { device_id: deviceId } : {};
    return this._get('/api/dashboard/summary', params, signal);
  }

  /**
   * Fetch time-series readings for graphing.
   * @param {string} deviceId Device identifier.
   * @param {string} range 'day' | 'week' | 'month' | 'year' | 'max'
   */
  async fetchReadings(deviceId, range = 'day', signal = null) {
    return this._get('/api/readings', { device_id: deviceId, range }, signal);
  }

  /**
   * Fetch peak power load.
   * @param {string} deviceId Device identifier.
   * @param {string} range 'day' | 'week' | 'month' | 'year' | 'max'
   */
  async fetchPeakLoad(deviceId, range = 'day', signal = null) {
    return this._get('/api/peak-load', { device_id: deviceId, range }, signal);
  }

  /**
   * Fetch 12-month analytics breakdown.
   * @param {string} deviceId Device identifier.
   * @param {number} months Number of past months.
   */
  async fetchMonthlyAnalytics(deviceId, months = 12, signal = null) {
    return this._get('/api/analytics/monthly', { device_id: deviceId, months }, signal);
  }

  /**
   * Fetch detected telemetry anomalies.
   * @param {string} deviceId Device identifier.
   * @param {string} range 'day' | 'week' | 'month'
   */
  async fetchAnomalies(deviceId, range = 'day', signal = null) {
    return this._get('/api/anomalies', { device_id: deviceId, range }, signal);
  }
}

/**
 * Polyfill helper to combine multiple AbortSignals safely.
 */
function anySignal(signals) {
  const controller = new AbortController();
  for (const signal of signals) {
    if (!signal) continue;
    if (signal.aborted) {
      controller.abort();
      return controller.signal;
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }
  return controller.signal;
}

export const api = new ApiClient(CONFIG.WORKER_BASE_URL);
