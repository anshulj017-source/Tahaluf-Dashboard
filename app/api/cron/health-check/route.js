import { NextResponse } from 'next/server';
import { getEventsConfig } from '../../../../lib/eventsConfig.js';
import { getHealthIssues } from '../../../../lib/healthNotificationUtils.mjs';
import { sendDailyHealthDigest } from '../../../../lib/healthNotifications.mjs';
import { GET as getEventsHealth } from '../../admin/events/route.js';
import { GET as refreshSheet } from '../../sheets/route.js';
import { getDimensionSettings } from '../../../../lib/dimensionMonitoring.mjs';
import { eventHealthChecks } from '../../../../lib/dimensionStandards.mjs';
import { mergeClosedEventsIntoActivityStatuses } from '../../../../lib/healthEventGroups.mjs';
import { readMonitoringSettings } from '../../../../lib/apiUsage.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

function isAuthorized(request) {
  const secret = process.env.CRON_SECRET;
  return Boolean(secret && request.headers.get('authorization') === `Bearer ${secret}`);
}

async function refreshSource(requestUrl, source, headers) {
  const refreshUrl = new URL(
    `/api/sheets?type=combined${source.gid ? `&gid=${encodeURIComponent(source.gid)}` : ''}&refresh=true`,
    requestUrl
  );
  const response = await refreshSheet(new Request(refreshUrl, { headers }));
  return {
    eventId: source.eventId,
    kind: source.kind,
    cacheStatus: response.headers.get('X-Cache') || 'UNKNOWN',
    ok: response.ok
  };
}

export async function GET(request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized scheduled health check.' }, { status: 401 });
  }

  try {
    const monitoringSettings = await readMonitoringSettings().catch(() => ({}));
    if (monitoringSettings.policy?.lowQuotaMode === true || monitoringSettings.policy?.pauseHealthCron === true) {
      return NextResponse.json({
        success: true,
        paused: true,
        message: 'Scheduled daily health check cron is paused in CPU Saver / Low-Quota mode.'
      });
    }

    const config = await getEventsConfig();
    const checkSettings = await getDimensionSettings();
    const sources = config.events.filter(event => {
      const checks = eventHealthChecks(event.id, checkSettings);
      return checks.sheetChecksEnabled || checks.metricChecksEnabled || checks.dimensionChecksEnabled || checks.activityChecksEnabled;
    }).flatMap(event => [
      { eventId: event.id, name: event.name, kind: 'Actuals', gid: event.gid || '' },
      ...(event.plannedGid
        ? [{ eventId: event.id, name: event.name, kind: 'Planned', gid: event.plannedGid }]
        : [])
    ]);
    const refreshResults = [];
    for (let offset = 0; offset < sources.length; offset += 3) {
      const batchResults = await Promise.all(
        sources.slice(offset, offset + 3).map(source =>
          refreshSource(request.url, source, request.headers)
        )
      );
      refreshResults.push(...batchResults);
    }

    const healthResponse = await getEventsHealth();
    const healthPayload = await healthResponse.json();
    if (!healthResponse.ok || !healthPayload.success) {
      throw new Error(healthPayload.error || 'Could not load the event health report.');
    }

    const rawDimensionSettings = await getDimensionSettings();
    const dimensionSettings = {
      ...rawDimensionSettings,
      eventStatuses: mergeClosedEventsIntoActivityStatuses(config.events, rawDimensionSettings?.eventStatuses)
    };
    const issues = getHealthIssues(healthPayload.sheetHealth || [], dimensionSettings);
    const digest = await sendDailyHealthDigest(issues);
    return NextResponse.json({
      success: true,
      checkedSources: refreshResults.length,
      refreshResults,
      activeIssues: issues.length,
      digest
    });
  } catch (error) {
    console.error('[HEALTH CRON] Scheduled health check failed:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
