// The demo worlds' counts as the recorded answers give them, counted the home's own way
// (src/core/home.ts, loaded through Vite so the count has one home), beside the list built into the
// page (src/core/demos.ts). The walks compare a card to the recording, never to a number of their own;
// walk/record.mjs refuses a recording the built-in list does not match.
//   import { fixtureCounts } from './fixture-counts.mjs'; const c = await fixtureCounts(fx);
//   c.byId[id] = { name, maps, layouts, line, built: { maps, layouts, line } }; c.mismatch = [...]
import { createServer } from 'vite';
import { keyOf } from './worlds.mjs';

export async function fixtureCounts(fx) {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  try {
    const { worldCount, countWords } = await vite.ssrLoadModule('/src/core/home.ts');
    const { DEMOS } = await vite.ssrLoadModule('/src/core/demos.ts');
    const byId = {};
    const mismatch = [];
    for (const d of DEMOS) {
      const hit = fx.api[keyOf(`https://www.onlyworlds.com/api/v2/map/?world=${d.id}&limit=1000`)];
      const built = { maps: d.maps, layouts: d.layouts, line: countWords(d) };
      if (!hit) {
        mismatch.push(`${d.name}: its maps are not in the recording`);
        byId[d.id] = { name: d.name, maps: null, layouts: null, line: null, built };
        continue;
      }
      const c = worldCount(JSON.parse(hit.body).data ?? []);
      byId[d.id] = { name: d.name, maps: c.maps, layouts: c.layouts, line: countWords(c), built };
      if (c.maps !== d.maps || c.layouts !== d.layouts) mismatch.push(`${d.name}: built in ${built.line}, recorded ${countWords(c)}`);
    }
    return { byId, mismatch };
  } finally {
    await vite.close();
  }
}
