import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignNavigation } from '../src/utils/campaignNavigation.ts';

test('bookmarks retain their destination after consolidating public progress', () => {
  for (const [query, hash, tab, trackingSection] of [
    ['', '', 'historia', 'hitos'],
    ['tab=transparencia', '', 'transparencia', 'hitos'],
    ['tab=actualizaciones', '', 'actualizaciones', 'hitos'],
    ['tab=actualizaciones&section=bitacora', '', 'actualizaciones', 'bitacora'],
    ['tab=transparencia&section=hitos', '', 'actualizaciones', 'hitos'],
    ['tab=transparencia&subtab=bitacora', '', 'actualizaciones', 'bitacora'],
    ['tab=transparencia&subTab=hitos', '', 'actualizaciones', 'hitos'],
    ['tab=transparencia', '#bitacora', 'actualizaciones', 'bitacora'],
    ['tab=actualizaciones&section=unknown', '', 'actualizaciones', 'hitos'],
    ['tab=comentarios', '', 'comentarios', 'hitos'],
    ['tab=unknown', '', 'historia', 'hitos'],
  ]) assert.deepEqual(campaignNavigation(new URLSearchParams(query), hash), { tab, trackingSection });
});
