/** Public Evolvia hair API for Physio, with cache transport installed. */
import * as evolviaHair from 'fws-evolvia/engine';
import { createHairCacheTransport } from 'fws-evolvia/engine';

// Install IndexedDB-backed cache transport (no server endpoint in Physio).
try {
  const transport = evolviaHair.createHairCacheTransport?.({
    endpoint: '/__physio/runtime/hairs',
    databaseName: 'physio-evolvia-hair',
    chunkUploads: true,
  });
  if (transport) evolviaHair.configureHairCacheTransport(transport);
} catch { /* cache is optional; generation still works */ }

export * from 'fws-evolvia/engine';
