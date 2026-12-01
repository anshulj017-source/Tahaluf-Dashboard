const COMBINED_BIO_CPHI_EVENT_ID = 'bio-cphi-main';

const BIO_CPHI_EVENTS = [
  { id: 'bio-26', name: 'BIO 26', matchName: 'BIO 26', documentName: 'BIO / CPHI shared sheet' },
  { id: 'cphi-26', name: 'CPHI 26', matchName: 'CPHI 26', documentName: 'BIO / CPHI shared sheet' }
];

function getLogicalEvents(configEvent) {
  if (configEvent.id === COMBINED_BIO_CPHI_EVENT_ID) {
    return BIO_CPHI_EVENTS.map(event => ({
      ...configEvent,
      ...event,
      configEventId: configEvent.id,
      sourceName: event.matchName
    }));
  }
  if (configEvent.id === 'cphi-li') {
    return [{
      ...configEvent,
      id: 'cphi-26',
      name: 'CPHI 26',
      sourceName: 'CPHI 26',
      configEventId: configEvent.id,
      documentName: configEvent.name
    }];
  }
  return [{
    ...configEvent,
    configEventId: configEvent.id,
    documentName: configEvent.name
  }];
}

/**
 * Maps an Events Manager config ID to the Health Audit event ID(s) it covers.
 */
export function getHealthEventIdsForConfigId(configEventId) {
  if (configEventId === COMBINED_BIO_CPHI_EVENT_ID) return ['bio-26', 'cphi-26'];
  if (configEventId === 'cphi-li') return ['cphi-26'];
  return configEventId ? [configEventId] : [];
}

/**
 * Maps a Health Audit event ID back to the Events Manager config ID(s).
 */
export function getConfigEventIdsForHealthId(healthEventId, configEvents = []) {
  const existingIds = new Set((configEvents || []).map(ev => ev.id));
  let candidates;
  if (healthEventId === 'bio-26') candidates = [COMBINED_BIO_CPHI_EVENT_ID];
  else if (healthEventId === 'cphi-26') candidates = ['cphi-li', COMBINED_BIO_CPHI_EVENT_ID];
  else candidates = [healthEventId];

  return existingIds.size > 0
    ? candidates.filter(id => existingIds.has(id))
    : candidates;
}

/**
 * Merges `isClosed` flags from Events Manager config into Health Audit `eventStatuses`
 * so closed editions (without an active next-year schedule) are treated as `ended`
 * across Health Audit, alerts suppression, and banner display.
 */
export function mergeClosedEventsIntoActivityStatuses(configEvents = [], eventStatuses = {}) {
  const merged = { ...(eventStatuses || {}) };
  for (const configEvent of (configEvents || [])) {
    if (!configEvent?.isClosed || configEvent.nextLaunchDate) continue;
    for (const healthId of getHealthEventIdsForConfigId(configEvent.id)) {
      if (!merged[healthId]) {
        merged[healthId] = {
          status: 'ended',
          changedAt: configEvent.closedAt || null,
          changedBy: 'Events Manager',
          linkedFromEventsConfig: true
        };
      }
    }
  }
  return merged;
}

export function getHealthEventDefinitions(configEvents = []) {
  const definitions = new Map();
  for (const configEvent of configEvents) {
    for (const event of getLogicalEvents(configEvent)) {
      if (!definitions.has(event.id)) {
        definitions.set(event.id, {
          id: event.id,
          name: event.name,
          status: event.status,
          visibility: event.visibility
        });
      }
    }
  }
  return [...definitions.values()];
}

export function isHealthEventId(configEvents = [], eventId) {
  return getHealthEventDefinitions(configEvents).some(event => event.id === eventId);
}

export function getHealthEventSources(configEvents = []) {
  const sources = configEvents.flatMap(configEvent => getLogicalEvents(configEvent).flatMap(event => [
    {
      ...event,
      eventId: event.id,
      eventName: event.name,
      kind: 'Actuals',
      gid: configEvent.gid || '',
      sourceDocumentName: event.documentName,
      sourceDocumentId: configEvent.id
    },
    ...(configEvent.plannedGid
      ? [{
          ...event,
          eventId: event.id,
          eventName: event.name,
          kind: 'Planned',
          gid: configEvent.plannedGid,
          sourceDocumentName: `${event.name} Planned`,
          sourceDocumentId: `${configEvent.id}:planned`
        }]
      : [])
  ])).filter(source => source.gid);
  const unique = new Map();
  for (const source of sources) {
    const key = `${source.eventId}:${source.kind}:${source.sourceDocumentId}`;
    if (!unique.has(key)) unique.set(key, source);
  }
  return [...unique.values()];
}
