import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

export function fixtureText(name: string): string {
  return gunzipSync(readFileSync(`tests/fixtures/text/${name}.xml.gz`)).toString('utf8');
}
