// Builds the app's own copy file ("Atsisiųsti visus duomenis") with the SAME code the app uses (src/data/export.ts, src/domain/json-copy.ts),
// from table dumps that stand in for what PostgREST returns. Used only by scripts/test-json-copy.sh.
// Usage: node --experimental-strip-types --no-warnings scripts/json-copy-app-file.mjs DUMP_DIR OUT.json
// DUMP_DIR holds one file per table (<table>.json: a json array of rows, from `select json_agg(t) from public.<table> t`).
import { readFileSync, writeFileSync } from 'node:fs';

import { createExportApi } from '../src/data/export.ts';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error('usage: json-copy-app-file.mjs DUMP_DIR OUT.json');
const SERVER_CAP = 500; // like PostgREST: a page never has more rows than the server allows, whatever limit is asked for

class Query {
  constructor(rows) {
    this.rows = rows;
    this.cols = null;
    this.size = SERVER_CAP;
  }
  select(cols) {
    this.cols = cols === '*' ? null : cols.split(',').map((c) => c.trim());
    return this;
  }
  gt(col, v) { this.rows = this.rows.filter((r) => r[col] > v); return this; }
  in(col, vs) { this.rows = this.rows.filter((r) => vs.includes(r[col])); return this; }
  not(col, op, v) {
    if (op !== 'is' || v !== null) throw new Error('only "not is null" is simulated');
    this.rows = this.rows.filter((r) => r[col] !== null);
    return this;
  }
  order(col) { this.rows = [...this.rows].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0)); return this; }
  limit(n) { this.size = Math.min(n, SERVER_CAP); return this; }
  retry() { return this; }
  then(ok, fail) {
    const page = this.rows.slice(0, this.size).map((r) => (this.cols ? Object.fromEntries(this.cols.map((c) => [c, r[c]])) : r));
    return Promise.resolve({ data: page, error: null, status: 200 }).then(ok, fail);
  }
}
const client = { from: (t) => ({ select: (cols) => new Query(JSON.parse(readFileSync(`${dir}/${t}.json`, 'utf8'))).select(cols) }) };

const { json, counts } = await createExportApi(client).build();
writeFileSync(out, json);
console.log(JSON.stringify(counts));
