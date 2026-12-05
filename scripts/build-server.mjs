// Bundles the server, and the script that records the featured journeys, into ES modules.
import { build } from 'esbuild';

const common = { bundle: true, platform: 'node', target: 'node22', format: 'esm', packages: 'external', logLevel: 'warning' };
await build({ ...common, entryPoints: ['server/main.ts'], outfile: 'dist/server/main.mjs' });
await build({ ...common, entryPoints: ['scripts/precompute.ts'], outfile: 'dist/scripts/precompute.mjs' });
await build({ ...common, entryPoints: ['scripts/seed-lobbying.mts'], outfile: 'dist/scripts/seed-lobbying.mjs' });
