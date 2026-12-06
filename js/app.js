/**
 * EcoSync Dashboard Application Logic
 * Integrates Cloudflare Worker endpoints, handles state, UI updates, and real-time interactions.
 */

import { CONFIG } from './config.js';
import { api } from './api.js';
import { TelemetryChart } from './chart.js';

class EcoSyncApp {
  constructor() {
    this.owner = null;
    this.devices = [];
    this.selectedDevice = null;
    this.selectedRange = CONFIG.DEFAULT_RANGE; // 'day'
    this.selectedMetric = CONFIG.DEFAULT_METRIC; // 'cost'
    this.currentReadings = [];
    this.activeRequestId = 0;
    this.alertedAnomalyIds = new Set();
    this.pollTimer = null;

    // DOM Elements
    this.dom = {
      ownerAvatar: document.getElementById('owner-avatar'),
      ownerName: document.getElementById('owner-name'),
      ownerRole: document.getElementById('owner-role'),
      ownerOrg: document.getElementById('owner-org'),
      devicesCountBadge: document.getElementById('devices-count-badge'),
      assetList: document.getElementById('asset-list'),
      pageAssetTitle: document.getElementById('page-asset-title'),
      refreshBtn: document.getElementById('refresh-btn'),
      refreshLabel: document.getElementById('refresh-label'),
      errorBanner: document.getElementById('error-banner'),
      errorMessage: document.getElementById('error-message'),
      retryBtn: document.getElementById('retry-btn'),

      // KPI Elements
      kpiEnergyVal: document.getElementById('kpi-energy-val'),
      kpiEnergySub: document.getElementById('kpi-energy-sub'),
      kpiDrawVal: document.getElementById('kpi-draw-val'),
      kpiCostVal: document.getElementById('kpi-cost-val'),
      kpiTariffLabel: document.getElementById('kpi-tariff-label'),
      kpiProjectionVal: document.getElementById('kpi-projection-val'),
      kpiAnomalyVal: document.getElementById('kpi-anomaly-val'),
      kpiAnomalyStatus: document.getElementById('kpi-anomaly-status'),
      kpiAnomalyIcon: document.getElementById('kpi-anomaly-icon'),
      kpiAnomalyIconWrap: document.getElementById('kpi-anomaly-icon-wrap'),

      // Chart Elements
      chartHeading: document.getElementById('chart-heading'),
      chartSection: document.getElementById('chart-section'),
      modeCostBtn: document.getElementById('mode-cost'),
      modeKwhBtn: document.getElementById('mode-kwh'),
      rangeBtns: document.querySelectorAll('#time-range-group .pill-btn'),

      // Table Elements
      monthlyTableBody: document.getElementById('monthly-table-body'),
      tariffFooterNote: document.getElementById('tariff-footer-note'),

      // Toast Elements
      anomalyToast: document.getElementById('anomaly-toast'),
      toastTitle: document.getElementById('toast-title'),
      toastMessage: document.getElementById('toast-message'),
      toastClose: document.getElementById('toast-close')
    };

    // Initialize Chart
    this.chart = new TelemetryChart(this.dom.chartSection, {
      metric: this.selectedMetric,
      tariff: 8.0
    });
  }

  /**
   * Application bootstrap sequence.
   */
  async init() {
    this._bindEvents();
    this._updateRefreshTime();
    await this.loadInitialData();
    this._startAnomalyPolling();
  }

  _bindEvents() {
    // Manual Refresh
    this.dom.refreshBtn.addEventListener('click', () => {
      this.dom.refreshBtn.classList.add('spinning');
      this.loadAssetOverview(this.selectedDevice).finally(() => {
        setTimeout(() => this.dom.refreshBtn.classList.remove('spinning'), 500);
      });
    });

    // Retry Button on error
    this.dom.retryBtn.addEventListener('click', () => {
      this._hideError();
      this.loadInitialData();
    });

    // Metric Toggle Buttons
    this.dom.modeCostBtn.addEventListener('click', () => this.setMetric('cost'));
    this.dom.modeKwhBtn.addEventListener('click', () => this.setMetric('kwh'));

    // Range Buttons
    this.dom.rangeBtns.forEach(btn => {
      btn.addEventListener('click', (e) => {
        const range = e.currentTarget.getAttribute('data-range');
        if (range) this.setRange(range);
      });
    });

    // Toast Close Button
    this.dom.toastClose.addEventListener('click', () => {
      this.dom.anomalyToast.classList.add('hidden');
    });

    // Visibility change: pause polling when tab is hidden
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this._stopAnomalyPolling();
      } else {
        this._startAnomalyPolling();
      }
    });
  }

  /**
   * Load Owner and Device List concurrently.
   */
  async loadInitialData() {
    this._hideError();
    try {
      const [ownerRes, devicesRes] = await Promise.all([
        api.fetchOwner(),
        api.fetchDevices()
      ]);

      if (ownerRes && ownerRes.success && ownerRes.owner) {
        this.owner = ownerRes.owner;
        this._renderOwner(this.owner);
        this.chart.setTariff(this.owner.electricity_rate || 8.0);
      }

      if (devicesRes && devicesRes.success && Array.isArray(devicesRes.devices)) {
        this.devices = devicesRes.devices;
        this._renderDeviceList(this.devices);

        // Auto-select first asset per specifications
        if (this.devices.length > 0) {
          this.selectDevice(this.devices[0]);
        } else {
          this._renderEmptyDevices();
        }
      }
    } catch (err) {
      console.error('Initial data load failed:', err);
      this._showError(`Connection Error: ${err.message}. Ensure the local server is running on http://localhost:3000.`);
    }
  }

  _renderOwner(owner) {
    const name = owner.name || 'Account Owner';
    const org = owner.organization_name || 'EcoSync Energy';
    const rate = owner.electricity_rate || 8.0;

    this.dom.ownerName.textContent = name;
    this.dom.ownerOrg.textContent = org;
    this.dom.ownerRole.textContent = owner.organization_type ? owner.organization_type.toUpperCase() + ' Sub-metering' : 'Sub-metering';
    this.dom.kpiTariffLabel.textContent = `Commercial Slab @ ₹${Number(rate).toFixed(2)}/kWh`;
    this.dom.tariffFooterNote.textContent = `Sub-tariff rate applied: ₹${Number(rate).toFixed(2)}/unit`;

    // Initials avatar
    const initials = name.split(' ').map(p => p[0]).join('').substring(0, 2).toUpperCase() || 'ES';
    this.dom.ownerAvatar.textContent = initials;
  }

  _renderDeviceList(devices) {
    this.dom.devicesCountBadge.textContent = `Online: ${devices.length}/${devices.length}`;
    let html = '';

    devices.forEach((dev) => {
      const isRoom = dev.asset_type === 'room';
      const icon = isRoom ? 'meeting_room' : 'precision_manufacturing';
      const sub = isRoom ? 'Room Unit' : 'Industrial Equipment';

      html += `
        <div class="asset-item" data-device-id="${dev.device_id}" id="asset-item-${dev.device_id}">
          <div style="display: flex; align-items: center; gap: 8px; min-width: 0;">
            <span class="material-symbols-outlined" style="font-size: 18px; color: var(--color-on-surface-variant);">${icon}</span>
            <div class="asset-meta">
              <span class="asset-name">${dev.asset_name || dev.device_id}</span>
              <span class="asset-sub">${sub} · ${dev.device_id}</span>
            </div>
          </div>
          <div class="asset-status">
            <span class="status-dot live"></span>
            <span>Live</span>
          </div>
        </div>
      `;
    });

    this.dom.assetList.innerHTML = html;

    // Attach click handlers to asset items
    devices.forEach(dev => {
      const itemEl = document.getElementById(`asset-item-${dev.device_id}`);
      if (itemEl) {
        itemEl.addEventListener('click', () => this.selectDevice(dev));
      }
    });
  }

  _renderEmptyDevices() {
    this.dom.devicesCountBadge.textContent = 'Online: 0';
    this.dom.assetList.innerHTML = `
      <div style="padding: 16px; color: var(--color-on-surface-variant); font-size: 12px; text-align: center;">
        No active monitored devices registered in system.
      </div>
    `;
    this.dom.pageAssetTitle.textContent = 'No Monitored Assets';
  }

  /**
   * Select an asset and load all its telemetry.
   */
  selectDevice(device) {
    if (!device) return;
    this.selectedDevice = device;

    // Update sidebar highlight
    const items = this.dom.assetList.querySelectorAll('.asset-item');
    items.forEach(el => el.classList.remove('active'));
    const activeEl = document.getElementById(`asset-item-${device.device_id}`);
    if (activeEl) activeEl.classList.add('active');

    // Update main header
    this.dom.pageAssetTitle.textContent = `${device.asset_name || device.device_id} — Overview`;
    this.dom.kpiEnergySub.textContent = `${device.asset_name} · All-time Total`;

    this.loadAssetOverview(device);
  }

  /**
   * Fetch all overview data for selected asset with race condition protection.
   */
  async loadAssetOverview(device) {
    if (!device) return;
    const reqId = ++this.activeRequestId;

    // Reset KPI values to skeleton indicator while loading
    this._setKpisLoading();

    try {
      const anomalyRange = (this.selectedRange === 'year' || this.selectedRange === 'max') ? 'month' : this.selectedRange;
      const [summaryRes, readingsRes, monthlyRes, anomaliesRes] = await Promise.allSettled([
        api.fetchDashboardSummary(device.device_id),
        api.fetchReadings(device.device_id, this.selectedRange),
        api.fetchMonthlyAnalytics(device.device_id, 12),
        api.fetchAnomalies(device.device_id, anomalyRange)
      ]);

      // If a newer request has started, discard this result to prevent stale leaks
      if (reqId !== this.activeRequestId) return;

      this._updateRefreshTime();

      // 1. Dashboard Summary
      if (summaryRes.status === 'fulfilled' && summaryRes.value && summaryRes.value.success) {
        this._renderSummaryKpis(summaryRes.value);
      } else {
        this.dom.kpiEnergyVal.textContent = '0.00';
        this.dom.kpiCostVal.textContent = '₹0.00';
      }

      // 2. Readings & Chart
      if (readingsRes.status === 'fulfilled' && readingsRes.value && readingsRes.value.success) {
        this.currentReadings = readingsRes.value.readings || [];
        this.chart.render(this.currentReadings, this.selectedRange);

        // Update latest power draw from the newest reading
        if (this.currentReadings.length > 0) {
          const latest = this.currentReadings[this.currentReadings.length - 1];
          const latestKw = (latest.power / 1000).toFixed(2);
          this.dom.kpiDrawVal.textContent = `${latestKw} kW · Live`;
        }
      } else {
        this.currentReadings = [];
        this.chart.render([], this.selectedRange);
      }

      // 3. Monthly Analytics Table
      if (monthlyRes.status === 'fulfilled' && monthlyRes.value && monthlyRes.value.success) {
        this._renderMonthlyTable(monthlyRes.value.analytics || []);
      } else {
        this._renderEmptyMonthlyTable();
      }

      // 4. Anomalies
      if (anomaliesRes.status === 'fulfilled' && anomaliesRes.value && anomaliesRes.value.success) {
        this._renderAnomalies(anomaliesRes.value);
      } else {
        this.dom.kpiAnomalyVal.textContent = 'Unavailable';
        this.dom.kpiAnomalyStatus.textContent = 'Endpoint Error';
      }

    } catch (err) {
      if (reqId === this.activeRequestId) {
        console.error('Error fetching asset overview:', err);
        this._showError(`Failed loading telemetry: ${err.message}`);
      }
    }
  }

  _setKpisLoading() {
    this.dom.kpiEnergyVal.textContent = '...';
    this.dom.kpiCostVal.textContent = '...';
    this.dom.kpiAnomalyVal.textContent = '...';
  }

  _renderSummaryKpis(summary) {
    const kwh = Number(summary.total_energy_kwh) || 0;
    const cost = Number(summary.estimated_cost_inr) || (kwh * (this.owner?.electricity_rate || 8.0));

    this.dom.kpiEnergyVal.textContent = kwh.toFixed(2);
    this.dom.kpiCostVal.textContent = this._formatCurrency(cost);

    // End of month estimation
    const projKwh = kwh * 1.5;
    const projCost = projKwh * (this.owner?.electricity_rate || 8.0);
    this.dom.kpiProjectionVal.textContent = `Est. ${this._formatCurrency(projCost)}`;
  }

  _renderAnomalies(anomaliesData) {
    const list = anomaliesData.anomalies || [];
    const count = list.length;

    if (count > 0) {
      this.dom.kpiAnomalyVal.textContent = `${count} Alert${count > 1 ? 's' : ''}`;
      this.dom.kpiAnomalyStatus.textContent = list[0].type.replace(/_/g, ' ');
      this.dom.kpiAnomalyIcon.textContent = 'warning';
      this.dom.kpiAnomalyIconWrap.className = 'kpi-icon-wrap warning';

      // Check for demonstration browser alert
      this._checkForDemoNotifications(list);
    } else {
      this.dom.kpiAnomalyVal.textContent = 'All Normal';
      this.dom.kpiAnomalyStatus.textContent = 'No surge or drop';
      this.dom.kpiAnomalyIcon.textContent = 'verified_user';
      this.dom.kpiAnomalyIconWrap.className = 'kpi-icon-wrap primary';
    }
  }

  /**
   * Section 15: Handle DEMO Notification alert for newly detected critical events.
   */
  _checkForDemoNotifications(anomalies) {
    if (!anomalies || anomalies.length === 0) return;

    // Filter critical anomalies not yet alerted
    const criticals = anomalies.filter(a => {
      const id = `${a.timestamp}_${a.type}_${a.device_id}`;
      return (a.severity === 'critical' || a.severity === 'warning') && !this.alertedAnomalyIds.has(id);
    });

    if (criticals.length > 0) {
      const first = criticals[0];
      const eventId = `${first.timestamp}_${first.type}_${first.device_id}`;
      this.alertedAnomalyIds.add(eventId);

      const title = `Telemetry Alert: ${first.asset_name || first.device_id}`;
      const msg = `${first.message} (${first.severity.toUpperCase()})`;

      // Visual Toast Notification
      this.dom.toastTitle.textContent = title;
      this.dom.toastMessage.textContent = msg;
      this.dom.anomalyToast.classList.remove('hidden');

      // Auto-dismiss toast after 8 seconds
      setTimeout(() => {
        this.dom.anomalyToast.classList.add('hidden');
      }, 8000);

      // Trigger browser alert as explicitly requested in prompt.md section 15
      // Wrapped in setTimeout to allow render to complete first
      setTimeout(() => {
        alert(`[DEMO NOTIFICATION REQUEST]\n${title}\n${msg}\n(Note: This is a demonstration alert; no external SMS/WhatsApp was dispatched.)`);
      }, 300);
    }
  }

  _renderMonthlyTable(analyticsList) {
    if (!analyticsList || analyticsList.length === 0) {
      this._renderEmptyMonthlyTable();
      return;
    }

    // Sort Jan → Dec regardless of API return order
    const sorted = analyticsList.slice().sort((a, b) => {
      const na = Number(a.month_number) || parseInt(String(a.month).split('-')[1], 10) || 0;
      const nb = Number(b.month_number) || parseInt(String(b.month).split('-')[1], 10) || 0;
      return na - nb;
    });

    let html = '';
    sorted.forEach(m => {
      const isCurrent = m.is_current;
      const energy = Number(m.total_energy_kwh) || 0;
      const cost = Number(m.estimated_cost_inr) || 0;
      const peak = m.peak_load_kw !== null && m.peak_load_kw !== undefined ? `${Number(m.peak_load_kw).toFixed(1)} kW` : '—';

      // Badge status styling
      let statusBadge = '<span class="status-badge neutral">Normal</span>';
      if (m.status === 'insufficient_data') {
        statusBadge = '<span class="status-badge neutral">Insufficient Data</span>';
      } else if (m.status === 'no_usage') {
        statusBadge = '<span class="status-badge neutral" style="opacity: 0.6;">No Usage</span>';
      } else if (m.anomaly) {
        statusBadge = `<span class="status-badge warning"><span class="material-symbols-outlined" style="font-size: 13px;">warning</span>${m.anomaly}</span>`;
      } else if (m.change_vs_baseline_pct && m.change_vs_baseline_pct < 0) {
        statusBadge = `<span class="status-badge optimal"><span class="material-symbols-outlined" style="font-size: 13px;">check_circle</span>Optimal ${m.change_vs_baseline_pct}%</span>`;
      }

      html += `
        <tr>
          <td>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-weight: ${isCurrent ? '600' : '500'}; color: var(--color-on-surface);">${m.label || m.month}</span>
              ${isCurrent ? '<span class="status-badge neutral" style="font-size: 10px;">Current</span>' : ''}
            </div>
          </td>
          <td class="text-right num-cell">${energy > 0 ? energy.toFixed(2) + ' kWh' : '—'}</td>
          <td class="text-right num-cell">${cost > 0 ? this._formatCurrency(cost) : '—'}</td>
          <td class="text-right num-cell">${peak}</td>
          <td class="text-center">${statusBadge}</td>
        </tr>
      `;
    });

    this.dom.monthlyTableBody.innerHTML = html;
  }

  _renderEmptyMonthlyTable() {
    this.dom.monthlyTableBody.innerHTML = `
      <tr>
        <td colspan="5" class="text-center" style="padding: 24px; color: var(--color-on-surface-variant);">
          No monthly analytics records returned for this asset.
        </td>
      </tr>
    `;
  }

  /**
   * Metric toggle: 'cost' or 'kwh'
   */
  setMetric(metric) {
    if (this.selectedMetric === metric) return;
    this.selectedMetric = metric;

    if (metric === 'cost') {
      this.dom.modeCostBtn.classList.add('active');
      this.dom.modeKwhBtn.classList.remove('active');
      this.dom.chartHeading.textContent = 'Energy Cost Trend';
    } else {
      this.dom.modeKwhBtn.classList.add('active');
      this.dom.modeCostBtn.classList.remove('active');
      this.dom.chartHeading.textContent = 'Energy Consumption Trend';
    }

    this.chart.setMetric(metric);
  }

  /**
   * Range selection: 'day', 'week', 'month', 'year', 'max'
   */
  setRange(range) {
    if (this.selectedRange === range) return;
    this.selectedRange = range;

    this.dom.rangeBtns.forEach(btn => {
      if (btn.getAttribute('data-range') === range) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Refetch asset data for new range
    if (this.selectedDevice) {
      this.loadAssetOverview(this.selectedDevice);
    }
  }

  _startAnomalyPolling() {
    this._stopAnomalyPolling();
    this.pollTimer = setInterval(async () => {
      if (document.hidden || !this.selectedDevice) return;
      try {
        const anomalyRange = (this.selectedRange === 'year' || this.selectedRange === 'max') ? 'month' : this.selectedRange;
        const res = await api.fetchAnomalies(this.selectedDevice.device_id, anomalyRange);
        if (res && res.success) {
          this._renderAnomalies(res);
        }
      } catch (err) {
        console.warn('Background anomaly poll error:', err.message);
      }
    }, CONFIG.ANOMALY_POLL_INTERVAL_MS);
  }

  _stopAnomalyPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  _formatCurrency(val) {
    return '₹' + Number(val).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

  _updateRefreshTime() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('en-IN', { hour12: false });
    this.dom.refreshLabel.textContent = `Updated ${timeStr}`;
  }

  _showError(msg) {
    this.dom.errorMessage.textContent = msg;
    this.dom.errorBanner.style.display = 'flex';
  }

  _hideError() {
    this.dom.errorBanner.style.display = 'none';
  }
}

// Start Application on DOM Ready
document.addEventListener('DOMContentLoaded', () => {
  const app = new EcoSyncApp();
  app.init();
});
