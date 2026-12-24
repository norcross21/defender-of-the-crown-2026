// Every recorded tune: both versions are there, and the file runs past the point it loops at.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const code = readFileSync(new URL('../src/audio.js', import.meta.url), 'utf8');
const RECORDED = eval(`(${code.match(/const RECORDED = (\{[\s\S]*?\n\});/)[1]})`);
const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

// Length in seconds, from the movie header of an .m4a file.
const seconds = file => {
  const d = readFileSync(new URL(`../audio/${file}`, import.meta.url)), at = d.indexOf('mvhd') + 4;
  assert.ok(at > 4, `${file} is not an .m4a file`);
  return d[at] ? Number(d.readBigUInt64BE(at + 24)) / d.readUInt32BE(at + 20) : d.readUInt32BE(at + 16) / d.readUInt32BE(at + 12);
};
for (const [name, { loop }] of Object.entries(RECORDED)) {
  for (const version of ['hd', '1986']) {
    const long = seconds(`${name}-${version}.m4a`);
    if (Array.isArray(loop)) assert.ok(loop[0] < loop[1] && long > loop[1] && long - loop[1] < 0.5, `${name}-${version}: ${long}s, loops at ${loop[1]}s`);
    else assert.ok(long > 10);
  }
  assert.ok(main.includes(`'${name}'`), `${name} is never played`);
}
console.log('PASSED MUSIC TESTS');
