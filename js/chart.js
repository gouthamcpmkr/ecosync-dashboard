/**
 * Vanilla SVG Chart Component
 * High-performance interactive telemetry line chart matching the revised continuous-line Stitch design.
 */

export class TelemetryChart {
  constructor(containerEl, options = {}) {
    this.container = containerEl;
    this.svg = this.container.querySelector('#telemetry-chart');
    this.tooltip = this.container.querySelector('#chart-tooltip');
    this.ttDate = this.container.querySelector('#tt-date');
    this.ttVal = this.container.querySelector('#tt-kwh');
    this.ttUnit = this.container.querySelector('#tt-unit');
    this.ttSecondary = this.container.querySelector('#tt-cost');

    // Chart dynamic elements
    this.strokePath = this.container.querySelector('#chart-stroke-path');
    this.areaPath = this.container.querySelector('#chart-area-path');
    this.pointsGroup = this.container.querySelector('#chart-points');
    this.activeInspection = this.container.querySelector('#active-inspection');
    this.inspectVert = this.container.querySelector('#inspect-vert');
    this.inspectHoriz = this.container.querySelector('#inspect-horiz');
    this.inspectRing = this.container.querySelector('#inspect-ring');
    this.inspectCenter = this.container.querySelector('#inspect-center');
    this.inspectInnerDot = this.container.querySelector('#inspect-inner-dot');
    this.xAxisLabels = this.container.querySelector('#x-axis-labels');
    this.yAxisGroup = this.container.querySelector('#y-axis-group');
    this.chartEmptyState = this.container.querySelector('#chart-empty-state');

    this.options = Object.assign({
      width: 920,
      height: 320,
      padding: { top: 30, right: 30, bottom: 40, left: 60 },
      metric: 'cost', // 'cost' | 'kwh'
      tariff: 8.0
    }, options);

    this.readings = [];
    this.currentRange = 'day';
    this.precomputedPoints = [];
    this._initEvents();
  }

  _initEvents() {
    // Mouse movement tracking: finds closest point to cursor along X axis
    this.svg.addEventListener('mousemove', (e) => {
      if (!this.precomputedPoints || this.precomputedPoints.length === 0) return;
      const svgRect = this.svg.getBoundingClientRect();
      const mouseSvgX = ((e.clientX - svgRect.left) / svgRect.width) * this.options.width;

      let closestPoint = this.precomputedPoints[0];
      let minDiff = Math.abs(closestPoint.cx - mouseSvgX);

      for (let i = 1; i < this.precomputedPoints.length; i++) {
        const diff = Math.abs(this.precomputedPoints[i].cx - mouseSvgX);
        if (diff < minDiff) {
          minDiff = diff;
          closestPoint = this.precomputedPoints[i];
        }
      }

      this.highlightPoint(closestPoint);
    });
  }

  /**
   * Set display metric: 'cost' (₹) or 'kwh'
   */
  setMetric(metric) {
    if (this.options.metric === metric) return;
    this.options.metric = metric;
    this.render(this.readings, this.currentRange);
  }

  /**
   * Set tariff in ₹/kWh
   */
  setTariff(rate) {
    this.options.tariff = Number(rate) || 8.0;
  }

  /**
   * Render continuous line chart according to range and readings data.
   */
  render(readings = [], range = 'day') {
    this.readings = Array.isArray(readings) ? readings : [];
    this.currentRange = (range || 'day').toLowerCase();

    if (this.readings.length === 0) {
      this._renderEmptyState();
      return;
    }

    if (this.chartEmptyState) {
      this.chartEmptyState.style.display = 'none';
    }
    this.svg.style.display = 'block';

    const { width, height, padding, metric, tariff } = this.options;
    const plotWidth = width - padding.left - padding.right;
    const plotHeight = height - padding.top - padding.bottom;

    // Build timeline domain and divisions based on range
    const timeline = this._buildTimeline(this.readings, this.currentRange);

    // Bin readings into timeline steps
    const binnedData = this._binReadings(this.readings, timeline, tariff, metric);

    // Calculate Y Scale Max
    const maxVal = Math.max(...binnedData.map(d => d.val), 0.001);
    const niceMax = this._calculateNiceMax(maxVal);

    // Compute exact SVG coordinates (cx, cy)
    this.precomputedPoints = binnedData.map((d) => {
      const cx = padding.left + (d.ratio * plotWidth);
      const cy = padding.top + plotHeight - (d.val / niceMax) * plotHeight;
      return { ...d, cx, cy };
    });

    // Build smooth continuous path and gradient area fill
    const pathD = this._generateSmoothPath(this.precomputedPoints);
    const firstPoint = this.precomputedPoints[0];
    const lastPoint = this.precomputedPoints[this.precomputedPoints.length - 1];
    const baselineY = height - padding.bottom;
    const areaD = `${pathD} L ${lastPoint.cx.toFixed(1)} ${baselineY} L ${firstPoint.cx.toFixed(1)} ${baselineY} Z`;

    this.strokePath.setAttribute('d', pathD);
    this.areaPath.setAttribute('d', areaD);

    // Render Y-Axis
    this._renderYAxis(niceMax, plotHeight, padding, width);

    // Render X-Axis with max 10 divisions
    this._renderXAxis(timeline.axisLabels, padding, plotWidth, baselineY + 20);

    // Discrete points are removed per revised continuous line spec
    this._renderPoints();

    // Default inspection trigger: closest point with actual data, or middle
    const pointWithData = this.precomputedPoints.find(p => p.hasData) || this.precomputedPoints[Math.floor(this.precomputedPoints.length / 2)];
    if (pointWithData) {
      this.highlightPoint(pointWithData);
    }
  }

  /**
   * Build start/end time, step interval, and max 10 axis divisions.
   */
  _buildTimeline(readings, range) {
    // For fixed ranges (day/week/month/year) anchor to NOW so the domain
    // always covers the last 24h / 7d / 31d / 12mo regardless of how many readings exist.
    const now = new Date();
    const latestTime = (range === 'max' && readings.length > 0)
      ? new Date(readings[readings.length - 1].timestamp)
      : now;
    const y = latestTime.getFullYear();
    const m = latestTime.getMonth();
    const d = latestTime.getDate();

    let startTime, endTime, stepMs;
    const axisLabels = [];

    switch (range) {
      case 'day': {
        // 00:00 to 24:00 in steps of 30 minutes
        startTime = new Date(y, m, d, 0, 0, 0, 0).getTime();
        endTime = new Date(y, m, d, 24, 0, 0, 0).getTime();
        stepMs = 30 * 60 * 1000; // 30 minutes

        // Max 10 divisions: 9 divisions at 3-hour steps (00:00 to 24:00)
        for (let h = 0; h <= 24; h += 3) {
          const labelText = h === 24 ? '24:00' : `${String(h).padStart(2, '0')}:00`;
          axisLabels.push({ text: labelText, ratio: h / 24 });
        }
        break;
      }

      case 'week': {
        // Last 7 days in 30-min intervals
        const dayOfWeek = latestTime.getDay(); // 0 is Sunday
        startTime = new Date(y, m, d - dayOfWeek, 0, 0, 0, 0).getTime();
        endTime = startTime + (7 * 24 * 3600 * 1000); // 7 full days
        stepMs = 30 * 60 * 1000; // 30 minutes

        // 7 divisions: Sunday to Saturday (no 00:00 or 24:00)
        const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        weekDays.forEach((name, idx) => {
          axisLabels.push({ text: name, ratio: idx / (weekDays.length - 1) });
        });
        break;
      }

      case 'month': {
        // Last 31 days (beginning date to ending date)
        startTime = new Date(y, m, 1, 0, 0, 0, 0).getTime();
        const lastDay = new Date(y, m + 1, 0).getDate();
        endTime = new Date(y, m, lastDay, 24, 0, 0, 0).getTime();
        stepMs = 60 * 60 * 1000; // 1-hour interval (sampled from 30 min for performance)

        // Max 10 divisions: 7 evenly spaced dates without 00:00 or 24:00
        const monthShort = latestTime.toLocaleString('en-US', { month: 'short' });
        const dayIntervals = [1, Math.round(lastDay * 0.16), Math.round(lastDay * 0.33), Math.round(lastDay * 0.5), Math.round(lastDay * 0.67), Math.round(lastDay * 0.83), lastDay];
        dayIntervals.forEach(dayNum => {
          axisLabels.push({
            text: `${dayNum} ${monthShort}`,
            ratio: (dayNum - 1) / (lastDay - 1)
          });
        });
        break;
      }

      case 'year': {
        // Last 12 months (Jan to Dec)
        startTime = new Date(y, 0, 1, 0, 0, 0, 0).getTime();
        endTime = new Date(y, 11, 31, 24, 0, 0, 0).getTime();
        stepMs = 24 * 60 * 60 * 1000; // 1 day steps

        // 7 divisions: Jan to Dec without 24:00
        const yearMonths = ['Jan', 'Mar', 'May', 'Jul', 'Sep', 'Nov', 'Dec'];
        yearMonths.forEach((lbl, idx) => {
          axisLabels.push({ text: lbl, ratio: idx / (yearMonths.length - 1) });
        });
        break;
      }

      case 'max':
      default: {
        // First data to last data in 30-min intervals
        const times = readings.map(r => new Date(r.timestamp).getTime());
        const rawMin = Math.min(...times);
        const rawMax = Math.max(...times);

        if (rawMax - rawMin < 30 * 60 * 1000) {
          startTime = rawMin - 12 * 3600 * 1000;
          endTime = rawMax + 12 * 3600 * 1000;
          stepMs = 30 * 60 * 1000;
        } else {
          startTime = rawMin;
          endTime = rawMax;
          const totalDuration = endTime - startTime;
          stepMs = totalDuration > 300 * 30 * 60 * 1000 ? totalDuration / 100 : 30 * 60 * 1000;
        }

        // 6 divisions: evenly spaced, no 00:00 or 24:00
        const divisions = 5;
        for (let i = 0; i <= divisions; i++) {
          const t = startTime + (i / divisions) * (endTime - startTime);
          const dt = new Date(t);
          let lbl = '';
          if ((endTime - startTime) > 24 * 3600 * 1000) {
            lbl = `${dt.getDate()} ${dt.toLocaleString('en-US', { month: 'short' })}`;
          } else {
            const timeStr = `${dt.getHours().toString().padStart(2, '0')}:${dt.getMinutes().toString().padStart(2, '0')}`;
            lbl = (timeStr === '00:00' || timeStr === '24:00') ? `${dt.getDate()} ${dt.toLocaleString('en-US', { month: 'short' })}` : timeStr;
          }
          axisLabels.push({ text: lbl, ratio: i / divisions });
        }
        break;
      }
    }

    return { startTime, endTime, stepMs, axisLabels };
  }

  /**
   * Aggregate readings into step intervals along the timeline.
   */
  _binReadings(readings, timeline, tariff, metric) {
    const { startTime, endTime, stepMs } = timeline;
    const totalSpan = Math.max(1, endTime - startTime);
    const numSteps = Math.max(1, Math.round(totalSpan / stepMs));

    const bins = [];
    for (let i = 0; i <= numSteps; i++) {
      const t = startTime + (i * stepMs);
      bins.push({
        time: t,
        date: new Date(t),
        readings: [],
        ratio: (t - startTime) / totalSpan
      });
    }

    // Map readings into bins
    readings.forEach(r => {
      const rt = new Date(r.timestamp).getTime();
      if (rt >= startTime && rt <= endTime) {
        const idx = Math.min(numSteps, Math.max(0, Math.round((rt - startTime) / stepMs)));
        bins[idx].readings.push(r);
      }
    });

    // Compute energy, cost, power per bin
    return bins.map((bin, idx) => {
      let kwh = 0;
      let powerW = 0;
      if (bin.readings.length > 0) {
        kwh = bin.readings.reduce((sum, item) => sum + (Number(item.energy_kwh) || 0), 0);
        powerW = Math.max(...bin.readings.map(item => Number(item.power) || 0));
      }
      const cost = kwh * tariff;
      const val = metric === 'cost' ? cost : kwh;

      return {
        idx,
        date: bin.date,
        kwh,
        cost,
        val,
        powerW,
        hasData: bin.readings.length > 0,
        ratio: bin.ratio
      };
    });
  }

  _calculateNiceMax(val) {
    if (val <= 0.01) return 0.02;
    if (val <= 0.1) return 0.1;
    if (val <= 0.5) return 0.5;
    if (val <= 1) return 1.0;
    if (val <= 5) return 5.0;
    if (val <= 10) return 10.0;
    if (val <= 50) return 50.0;
    if (val <= 100) return 100.0;
    return Math.ceil(val * 1.15);
  }

  _generateSmoothPath(points) {
    if (points.length === 0) return '';
    if (points.length === 1) return `M ${points[0].cx} ${points[0].cy}`;

    let d = `M ${points[0].cx.toFixed(1)} ${points[0].cy.toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const mx = ((p0.cx + p1.cx) / 2).toFixed(1);
      d += ` C ${mx} ${p0.cy.toFixed(1)}, ${mx} ${p1.cy.toFixed(1)}, ${p1.cx.toFixed(1)} ${p1.cy.toFixed(1)}`;
    }
    return d;
  }

  _renderYAxis(maxVal, plotHeight, padding, totalWidth) {
    const steps = 5;
    let html = '';
    const metricPrefix = this.options.metric === 'cost' ? '₹' : '';
    const metricSuffix = this.options.metric === 'kwh' ? ' kWh' : '';

    for (let i = 0; i <= steps; i++) {
      const ratio = i / steps;
      const y = padding.top + plotHeight - (ratio * plotHeight);
      const val = (ratio * maxVal);
      const formattedVal = val >= 10 ? val.toFixed(0) : val >= 1 ? val.toFixed(1) : val.toFixed(3);

      html += `
        <line x1="${padding.left}" y1="${y.toFixed(1)}" x2="${totalWidth - padding.right}" y2="${y.toFixed(1)}"
              stroke="${i === 0 ? '#6d7a77' : '#bcc9c6'}"
              stroke-dasharray="${i === 0 ? 'none' : '3 3'}"
              stroke-width="${i === 0 ? '1.2' : '1'}" />
        <text x="${padding.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="currentColor" opacity="0.6" font-size="11" font-family="monospace">
          ${metricPrefix}${formattedVal}${metricSuffix}
        </text>
      `;
    }
    this.yAxisGroup.innerHTML = html;
  }

  _renderXAxis(axisLabels, padding, plotWidth, yPos) {
    let html = '';
    axisLabels.forEach(lbl => {
      const cx = padding.left + (lbl.ratio * plotWidth);
      html += `
        <text x="${cx.toFixed(1)}" y="${yPos}" text-anchor="middle" fill="currentColor" opacity="0.6" font-size="11" font-family="monospace">
          ${lbl.text}
        </text>
      `;
    });
    this.xAxisLabels.innerHTML = html;
  }

  /**
   * Requirement 1: Remove small circle dots representation for each point.
   */
  _renderPoints() {
    this.pointsGroup.innerHTML = '';
  }

  /**
   * Requirement 2: Show single small circle representation and tooltip summary at closest point.
   */
  highlightPoint(point) {
    if (!point) return;

    const { padding, width, height, metric } = this.options;

    // Position crosshairs
    this.inspectVert.setAttribute('x1', point.cx);
    this.inspectVert.setAttribute('x2', point.cx);
    this.inspectVert.setAttribute('y1', padding.top);
    this.inspectVert.setAttribute('y2', height - padding.bottom);

    this.inspectHoriz.setAttribute('x1', padding.left);
    this.inspectHoriz.setAttribute('x2', point.cx);
    this.inspectHoriz.setAttribute('y1', point.cy);
    this.inspectHoriz.setAttribute('y2', point.cy);

    // Position single small circle dotted representation
    this.inspectRing.setAttribute('cx', point.cx);
    this.inspectRing.setAttribute('cy', point.cy);
    this.inspectCenter.setAttribute('cx', point.cx);
    this.inspectCenter.setAttribute('cy', point.cy);
    if (this.inspectInnerDot) {
      this.inspectInnerDot.setAttribute('cx', point.cx);
      this.inspectInnerDot.setAttribute('cy', point.cy);
    }

    // Update Tooltip Content
    this.ttDate.textContent = this._formatTooltipDate(point.date);
    if (metric === 'cost') {
      this.ttVal.textContent = '₹' + point.cost.toFixed(2);
      this.ttUnit.textContent = '';
      this.ttSecondary.textContent = `Energy: ${point.kwh.toFixed(4)} kWh` + (point.powerW > 0 ? ` · ${point.powerW.toFixed(0)} W` : '');
    } else {
      this.ttVal.textContent = point.kwh.toFixed(4);
      this.ttUnit.textContent = 'kWh';
      this.ttSecondary.textContent = `Cost: ₹${point.cost.toFixed(2)}` + (point.powerW > 0 ? ` · ${point.powerW.toFixed(0)} W` : '');
    }

    // Position Tooltip relative to chart container
    const containerRect = this.container.getBoundingClientRect();
    const svgRect = this.svg.getBoundingClientRect();
    const scaleX = svgRect.width / width;
    const scaleY = svgRect.height / height;

    const px = (point.cx * scaleX) + (svgRect.left - containerRect.left);
    const py = (point.cy * scaleY) + (svgRect.top - containerRect.top);

    this.tooltip.classList.remove('hidden');
    const tooltipWidth = 160;
    const leftPos = Math.max(10, Math.min(px - (tooltipWidth / 2), containerRect.width - tooltipWidth - 20));
    const topPos = Math.max(10, py - 85);

    this.tooltip.style.left = `${leftPos}px`;
    this.tooltip.style.top = `${topPos}px`;
  }

  _formatTooltipDate(d) {
    if (isNaN(d.getTime())) return 'Unknown Time';
    const dayStr = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    const timeStr = `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    return `${dayStr} · ${timeStr}`;
  }

  _renderEmptyState() {
    this.svg.style.display = 'none';
    this.tooltip.classList.add('hidden');
    if (this.chartEmptyState) {
      this.chartEmptyState.style.display = 'flex';
    }
  }
}
