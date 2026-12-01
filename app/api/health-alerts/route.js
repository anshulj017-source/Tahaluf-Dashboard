import { NextResponse } from 'next/server';
import { GET as getEventsHealth } from '../admin/events/route.js';
import { getHealthIssues, getVisibleEventActivityStatuses, mergeHealthIssues } from '../../../lib/healthNotificationUtils.mjs';
import { getDimensionSettings } from '../../../lib/dimensionMonitoring.mjs';
import { getHealthNotificationState } from '../../../lib/healthNotifications.mjs';
import { isHealthCheckEnabled, isIssueIgnored } from '../../../lib/dimensionStandards.mjs';
import { getEventsConfig } from '../../../lib/eventsConfig.js';
import { getHealthEventDefinitions, mergeClosedEventsIntoActivityStatuses } from '../../../lib/healthEventGroups.mjs';

export const dynamic = 'force-dynamic';

function formatIssueHeadline(issue) {
  const ev = issue.eventName || issue.eventId || 'Event';
  if (issue.status === 'activity-halt') {
    return `Complete Delivery Pause: ${ev} Daily Spend Dropped to $0.00`;
  }
  if (issue.status === 'spend-cliff') {
    const drop = issue.anomalyDetails?.dropPercent != null ? `${issue.anomalyDetails.dropPercent}%` : '≥ 40%';
    if (issue.anomalyDetails?.partialDay) {
      return `Spend Pace Alert: ${ev} is ${drop} below expected pace`;
    }
    return `Spend Cliff Detected: ${ev} Daily Spend Dropped by ${drop}`;
  }
  if (issue.status === 'missing-data') {
    return `Missing Event Rows: No Tagged Data Found for ${ev}`;
  }
  if (issue.status === 'metric-discrepancy') {
    return `Metric Discrepancy: ${ev} Regression in 24h Metrics`;
  }
  if (issue.status === 'dimension-discrepancy' || issue.status === 'dimension-unavailable') {
    return `Dimension Compliance Discrepancy: ${ev}`;
  }
  if (issue.status === 'stale') {
    return `Sheet Sync Stale: Serving Cached Snapshot for ${ev}`;
  }
  if (issue.status === 'unavailable' || issue.status === 'storage-error') {
    return `Sheet Source Unavailable: ${ev}`;
  }
  return `Health Alert: ${ev} (${issue.status || 'review required'})`;
}

export async function GET() {
  try {
    const { readAdminSetting } = await import('../../../lib/adminSettingsStore.mjs');
    const budgets = await readAdminSetting('apiBudgets', { policy: { lowQuotaMode: false } }).catch(() => ({}));
    if (budgets?.policy?.lowQuotaMode === true) {
      return NextResponse.json({
        success: true,
        count: 0,
        issues: [],
        eventStatuses: [],
        paused: true,
        message: 'Health alerts checking and reporting is completely disabled in CPU Saver mode.'
      }, {
        headers: {
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600'
        }
      });
    }

    const [state, rawDimensionSettings] = await Promise.all([
      getHealthNotificationState().catch(() => ({ settings: { dashboardEnabled: true } })),
      getDimensionSettings().catch(() => ({}))
    ]);

    // If dashboard alerts are disabled in health settings, return clean empty list
    if (state?.settings?.dashboardEnabled === false) {
      const config = await getEventsConfig();
      const mergedStatuses = mergeClosedEventsIntoActivityStatuses(config.events, rawDimensionSettings?.eventStatuses);
      return NextResponse.json({
        success: true,
        count: 0,
        issues: [],
        eventStatuses: getVisibleEventActivityStatuses(getHealthEventDefinitions(config.events), mergedStatuses)
      }, {
        headers: {
          'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
          'CDN-Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300'
        }
      });
    }

    const healthResponse = await getEventsHealth(new Request('http://localhost/api/admin/events?inspectOnly=true'));
    const healthPayload = await healthResponse.json();

    if (!healthResponse.ok || !healthPayload.success) {
      return NextResponse.json({
        success: false,
        error: healthPayload.error || 'Failed to inspect event health.'
      }, { status: 500 });
    }

    const mergedStatuses = mergeClosedEventsIntoActivityStatuses(
      healthPayload.config?.events || [],
      rawDimensionSettings?.eventStatuses
    );
    const dimensionSettings = { ...rawDimensionSettings, eventStatuses: mergedStatuses };

    const rawIssues = getHealthIssues(healthPayload.sheetHealth || [], dimensionSettings);
    const retainedIssues = Object.values(state?.activeIssues || {})
      .map(item => item.issue)
      .filter(issue => issue && isHealthCheckEnabled(issue, dimensionSettings));
    const activeIssues = mergeHealthIssues(rawIssues, retainedIssues)
      .filter(issue => !isIssueIgnored(issue, dimensionSettings));
    const eventStatuses = getVisibleEventActivityStatuses(
      getHealthEventDefinitions(healthPayload.config?.events || []),
      dimensionSettings?.eventStatuses
    );

    const formattedIssues = activeIssues.map(issue => {
      const severity = issue.severity || (
        ['activity-halt', 'missing-data', 'unavailable', 'storage-error'].includes(issue.status)
          ? 'critical'
          : 'warning'
      );

      const date = issue.anomalyDetails?.date ||
        issue.discrepancies?.[0]?.date ||
        issue.date ||
        null;

      const headline = formatIssueHeadline(issue);
      const summary = issue.anomalyDetails?.message || issue.message || headline;

      return {
        key: issue.key,
        eventId: issue.eventId,
        eventName: issue.eventName || issue.eventId,
        kind: issue.kind || 'Actuals',
        category: issue.category || 'feed',
        status: issue.status,
        severity,
        date,
        headline,
        summary
      };
    });

    return NextResponse.json({
      success: true,
      count: formattedIssues.length,
      issues: formattedIssues,
      eventStatuses
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
        'CDN-Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=120, stale-while-revalidate=300'
      }
    });
  } catch (error) {
    console.error('[API HEALTH ALERTS] Error evaluating alerts:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Internal error'
    }, { status: 500 });
  }
}
