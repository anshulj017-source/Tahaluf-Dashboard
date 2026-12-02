import { NextResponse } from 'next/server';
import { readAdminSetting } from '../../../lib/adminSettingsStore.mjs';
import { DEFAULT_FEATURE_CONFIG } from '../../../lib/dashboardFeatures.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  let bundledBudgets = { services: {}, updatedAt: null };
  try {
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const budgetsFile = path.join(process.cwd(), 'config', 'apiBudgets.json');
    bundledBudgets = JSON.parse(await fs.readFile(budgetsFile, 'utf8'));
  } catch {}

  try {
    const [rawConfig, budgets] = await Promise.all([
      readAdminSetting('dashboardFeatures', DEFAULT_FEATURE_CONFIG),
      readAdminSetting('apiBudgets', bundledBudgets)
    ]);
    const config = {
      ...DEFAULT_FEATURE_CONFIG,
      ...rawConfig,
      modes: { ...DEFAULT_FEATURE_CONFIG.modes, ...(rawConfig?.modes || {}) },
      customUsers: { ...(rawConfig?.customUsers || {}) },
      featureUpdated: {
        ...(DEFAULT_FEATURE_CONFIG.featureUpdated || {}),
        ...(rawConfig?.featureUpdated || {})
      },
      history: Array.isArray(rawConfig?.history) ? rawConfig.history : []
    };
    const policy = {
      lowQuotaMode: budgets.policy?.lowQuotaMode === true,
      ...(budgets.policy?.pauseAnalyticsTracking !== undefined ? { pauseAnalyticsTracking: budgets.policy.pauseAnalyticsTracking === true } : {}),
      ...(budgets.policy?.pauseApiUsageTracking !== undefined ? { pauseApiUsageTracking: budgets.policy.pauseApiUsageTracking === true } : {}),
      ...(budgets.policy?.pauseBackgroundPolling !== undefined ? { pauseBackgroundPolling: budgets.policy.pauseBackgroundPolling === true } : {}),
      ...(budgets.policy?.pauseDimensionValidation !== undefined ? { pauseDimensionValidation: budgets.policy.pauseDimensionValidation === true } : {}),
      ...(budgets.policy?.pauseHealthCron !== undefined ? { pauseHealthCron: budgets.policy.pauseHealthCron === true } : {})
    };
    return NextResponse.json({ success: true, config, policy }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[FEATURES] Read failed, falling back to local defaults:', error.message || error);
    try {
      const fs = await import('node:fs/promises');
      const path = await import('node:path');
      const file = path.join(process.cwd(), 'config', 'dashboardFeatures.json');
      const diskConfig = JSON.parse(await fs.readFile(file, 'utf8'));
      const fallbackConfig = {
        ...DEFAULT_FEATURE_CONFIG,
        ...diskConfig,
        modes: { ...DEFAULT_FEATURE_CONFIG.modes, ...(diskConfig?.modes || {}) },
        customUsers: { ...(diskConfig?.customUsers || {}) }
      };
      const fallbackPolicy = {
        lowQuotaMode: bundledBudgets?.policy?.lowQuotaMode === true,
        ...(bundledBudgets?.policy?.pauseAnalyticsTracking !== undefined ? { pauseAnalyticsTracking: bundledBudgets.policy.pauseAnalyticsTracking === true } : {}),
        ...(bundledBudgets?.policy?.pauseApiUsageTracking !== undefined ? { pauseApiUsageTracking: bundledBudgets.policy.pauseApiUsageTracking === true } : {}),
        ...(bundledBudgets?.policy?.pauseBackgroundPolling !== undefined ? { pauseBackgroundPolling: bundledBudgets.policy.pauseBackgroundPolling === true } : {}),
        ...(bundledBudgets?.policy?.pauseDimensionValidation !== undefined ? { pauseDimensionValidation: bundledBudgets.policy.pauseDimensionValidation === true } : {}),
        ...(bundledBudgets?.policy?.pauseHealthCron !== undefined ? { pauseHealthCron: bundledBudgets.policy.pauseHealthCron === true } : {}),
      };
      return NextResponse.json({ success: true, config: fallbackConfig, policy: fallbackPolicy }, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
      return NextResponse.json({ success: true, config: DEFAULT_FEATURE_CONFIG, policy: { lowQuotaMode: bundledBudgets?.policy?.lowQuotaMode === true } }, { headers: { 'Cache-Control': 'no-store' } });
    }
  }
}
