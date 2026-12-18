// Safety check for database migrations that are applied to the REAL database automatically.
// Only "ordinary" migrations pass. Anything dangerous OR unclear is stopped (the person applies it by hand with the
// word TAIKYTI and the check code). Rules: docs/SPRENDIMAI.md ("Automatinės migracijos").
//
// How it works: the SQL text is first "masked": comments, text in quotes and quoted names are replaced by spaces
// (same length, same line breaks), so a word inside a comment or a string can neither trigger nor hide a rule.
// Text between $$ ... $$ is the body of a function (not run when the migration is applied) and is ignored.
// A DO block IS run and cannot be checked reliably, so it always stops. Every statement is checked by the rules, and
// every match in it is reported (not only the first). The check protects against mistakes, not against every possible
// case: the description of a migration pull request must always explain its effect (docs/SPRENDIMAI.md).

const ALLOWED_FIRST = new Set(['create', 'alter', 'comment', 'grant', 'revoke', 'insert', 'update', 'drop', 'set', 'reset', 'begin', 'commit', 'notify']);
const SHARED_TABLES = ['reference_foods', 'off_foods']; // shared reference data: nobody's personal data

// words that are followed by "(" but are not function calls
const NOT_CALLS = new Set(['values', 'select', 'from', 'where', 'and', 'or', 'not', 'in', 'exists', 'any', 'all', 'as', 'on', 'set', 'then', 'when', 'else',
  'case', 'is', 'by', 'join', 'using', 'returning', 'with', 'union', 'limit', 'over', 'array', 'row', 'distinct', 'between', 'like', 'ilike', 'into', 'add',
  'column', 'constraint', 'check', 'default', 'conflict', 'excluded', 'only', 'table', 'index', 'type', 'if', 'to', 'for', 'each', 'key', 'references',
  'numeric', 'decimal', 'varchar', 'char', 'character', 'varying', 'timestamptz', 'timestamp', 'time', 'bit', 'interval', 'generated', 'always', 'stored', 'do', 'nothing']);
// harmless built-in functions (no schema name, or auth.uid): none of them can change or delete data
const SAFE_CALLS = new Set(['gen_random_uuid', 'now', 'current_date', 'lower', 'upper', 'trim', 'btrim', 'length', 'char_length', 'coalesce', 'nullif', 'greatest', 'least',
  'round', 'abs', 'concat', 'left', 'right', 'substr', 'substring', 'array_length', 'cardinality', 'jsonb_build_object', 'jsonb_build_array', 'to_jsonb', 'jsonb_typeof',
  'date_trunc', 'extract', 'make_date', 'to_char', 'unnest', 'generate_series', 'auth.uid', 'pg_catalog.lower', 'pg_catalog.upper']);

function isSpaceChar(ch) {
  return ch === '\n' || ch === '\r';
}

/** Replaces comments, strings and quoted names by blanks. Returns { masked, segments } or { error, line }. */
export function mask(sql) {
  const out = sql.split('');
  const segments = []; // dollar-quoted bodies: [start, end) of the content
  const n = sql.length;
  const lineAt = (pos) => sql.slice(0, pos).split('\n').length;
  const blank = (from, to, ch = ' ') => {
    for (let k = from; k < to; k++) if (!isSpaceChar(sql[k])) out[k] = ch;
  };
  let i = 0;
  while (i < n) {
    const c = sql[i];
    const d = sql[i + 1];
    if (c === '-' && d === '-') {
      let j = i;
      while (j < n && sql[j] !== '\n') j++;
      blank(i, j);
      i = j;
    } else if (c === '/' && d === '*') {
      let depth = 1;
      let j = i + 2;
      while (j < n && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') { depth++; j += 2; }
        else if (sql[j] === '*' && sql[j + 1] === '/') { depth--; j += 2; }
        else j++;
      }
      if (depth > 0) return { error: 'neuždarytas /* komentaras', line: lineAt(i) };
      blank(i, j);
      i = j;
    } else if (c === "'") {
      const prev = sql[i - 1];
      const escapes = (prev === 'E' || prev === 'e') && !/\w/.test(sql[i - 2] ?? ' ');
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (escapes && sql[j] === '\\') { j += 2; continue; }
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") { j += 2; continue; }
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) return { error: 'neuždarytas teksto ženklas \'', line: lineAt(i) };
      blank(i + 1, j);
      i = j + 1;
    } else if (c === '"') {
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') { j += 2; continue; }
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) return { error: 'neuždarytas vardas kabutėse', line: lineAt(i) };
      blank(i + 1, j, '_'); // a quoted name stays a "word", so it cannot be mistaken for a keyword
      i = j + 1;
    } else if (c === '$' && !/\w/.test(sql[i - 1] ?? ' ')) {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i, i + 80));
      if (!m) { i++; continue; }
      const tag = m[0];
      const end = sql.indexOf(tag, i + tag.length);
      if (end < 0) return { error: `neuždarytas ${tag} blokas`, line: lineAt(i) };
      segments.push({ start: i + tag.length, end });
      blank(i + tag.length, end);
      i = end + tag.length;
    } else {
      i++;
    }
  }
  return { masked: out.join(''), segments };
}

function findStatements(masked) {
  const list = [];
  let start = 0;
  for (let i = 0; i <= masked.length; i++) {
    if (i === masked.length || masked[i] === ';') {
      const text = masked.slice(start, i);
      if (text.trim()) list.push({ start, end: i, text });
      start = i + 1;
    }
  }
  return list;
}

/** Returns a list of problems: { line, rule, message }. Empty list = safe. */
export function checkMigration(sql) {
  const problems = [];
  const m = mask(sql);
  if (m.error) return [{ line: m.line, rule: 'unclear', message: `Nepavyko tiksliai perskaityti SQL: ${m.error}.` }];
  const lineAt = (pos) => sql.slice(0, pos).split('\n').length;
  const add = (pos, rule, message) => problems.push({ line: lineAt(pos), rule, message });

  for (const st of findStatements(m.masked)) {
    const first = /\S/.exec(st.text);
    const at = st.start + (first ? first.index : 0);
    const firstWord = (/^[a-z]+/i.exec(st.text.trim()) ?? [''])[0].toLowerCase();
    const text = st.text;

    if (firstWord === 'do') add(at, 'do', 'DO blokas vykdo kodą, kurio negalima patikimai patikrinti: automatiškai netaikomas niekada.');
    if (!ALLOWED_FIRST.has(firstWord)) {
      add(at, 'unclear', `Neaiški komanda „${firstWord || text.trim().slice(0, 12)}“: automatiškai leidžiamos tik įprastos (create, alter, grant, revoke, insert ir pan.).`);
    }
    if (/\\/.test(text)) add(at, 'unclear', 'Yra „\\“ simbolis (psql komanda arba neaiškus tekstas).');

    const low = text.toLowerCase();
    const rx = (re, rule, message) => {
      for (const found of low.matchAll(new RegExp(re.source, 'g'))) add(st.start + found.index, rule, message);
    };

    // --- drop: only the harmless kinds ---
    for (const dm of low.matchAll(/\bdrop\b\s*(?:(?:if\s+exists)\s+)?(\w+(?:\s+\w+)?)/g)) {
      const words = dm[1].split(/\s+/);
      const w1 = words[0];
      const okKind = ['function', 'trigger', 'index', 'constraint', 'default'].includes(w1) || (w1 === 'not' && words[1] === 'null');
      if (!okKind) {
        const what = { table: 'lentelės', column: 'stulpelio', schema: 'schemos', policy: 'politikos (RLS)', type: 'tipo', view: 'rodinio', extension: 'plėtinio' }[w1] ?? `„${w1}“`;
        add(st.start + dm.index, 'drop', `Trynimas ${what} (DROP ${w1.toUpperCase()}): pavojinga, taikoma tik rankiniu būdu.`);
      }
    }
    if (/\bdrop\b/.test(low)) rx(/(?<!delete\s)\bcascade\b/, 'drop', 'DROP ... CASCADE ištrintų ir susijusius objektus: pavojinga.');
    rx(/\btruncate\b/, 'truncate', 'TRUNCATE ištuština lentelę: pavojinga.');
    rx(/\bdelete\s+from\b/, 'delete', 'DELETE FROM trina duomenis: pavojinga.');
    rx(/\balter\s+(?:column\s+)?[\w."]+\s+(?:set\s+data\s+)?type\b/, 'type-change', 'Stulpelio tipo keitimas: pavojinga.');
    rx(/\bdisable\s+row\s+level\s+security\b/, 'rls', 'RLS išjungimas: pavojinga.');
    rx(/\bno\s+force\s+row\s+level\s+security\b/, 'rls', 'RLS (FORCE) išjungimas: pavojinga.');
    rx(/\balter\s+policy\b/, 'rls', 'RLS politikos keitimas: pavojinga.');
    rx(/\bdisable\s+trigger\b/, 'trigger', 'Trigerio išjungimas: pavojinga.');
    rx(/\brename\b/, 'rename', 'Pervadinimas gali sugadinti programą ar duomenis: pavojinga.');
    rx(/\balter\s+(?:role|user|database|system)\b/, 'unclear', 'Rolių, naudotojų ar visos bazės nustatymai: tik rankiniu būdu.');

    // --- privileges ---
    if (firstWord === 'grant' || /\balter\s+default\s+privileges\b/.test(low)) {
      rx(/\banon\b/, 'anon', 'Teisės vartotojui anon (neprisijungusiems): pavojinga.');
      rx(/\bto\s+(?:[\w,\s]*,\s*)?public\b/, 'anon', 'Teisės visiems (PUBLIC) apima ir neprisijungusius: pavojinga.');
      rx(/\b(?:delete|truncate|all)\b/, 'grant', 'Teisė trinti ar „visos teisės“: pavojinga.');
    }
    if (firstWord === 'create' && /\bpolicy\b/.test(low)) {
      rx(/\banon\b|\bto\s+(?:[\w,\s]*,\s*)?public\b/, 'anon', 'Politika neprisijungusiems (anon / PUBLIC): pavojinga.');
    }

    // --- changing existing rows (every UPDATE in the statement) ---
    const updRe = /\bupdate\s+(?:only\s+)?([\w."]+)(?:\s+(?:as\s+)?(?!set\b)[\w"]+)?\s+set\b/g;
    let updCount = 0;
    for (const upd of low.matchAll(updRe)) {
      updCount++;
      const table = upd[1].replace(/^public\./, '').replace(/"/g, '');
      if (!SHARED_TABLES.includes(table)) {
        add(st.start + upd.index, 'update', 'UPDATE keičia esamus duomenis: pavojinga (leidžiama tik bendrų žinyno lentelių duomenims).');
      }
    }
    if (firstWord === 'update' && updCount === 0) add(at, 'unclear', 'Neįprasta UPDATE komanda: negalima patikrinti.');
    if (firstWord === 'insert' && /\bon\s+conflict\b[\s\S]*\bdo\s+update\b/.test(low)) {
      const target = (/\binsert\s+into\s+([\w."]+)/.exec(low) ?? [])[1]?.replace(/^public\./, '').replace(/"/g, '');
      const sharedRows = target === 'portions' && /\bwhere\s+user_id\s+is\s+null\b/.test(low);
      if (!SHARED_TABLES.includes(target) && !sharedRows) {
        add(at, 'update', 'INSERT ... ON CONFLICT DO UPDATE gali pakeisti esamus naudotojo duomenis: pavojinga.');
      }
    }

    // --- functions that run while the migration is applied: only well-known harmless ones ---
    const runs = firstWord === 'insert' || firstWord === 'update' || /^alter\s+table\b/.test(low.trim()) ||
      /^create\s+(?:or\s+replace\s+)?(?:materialized\s+view|table\b[\s\S]*\bas\s+(?:select|with|table|values))/.test(low.trim());
    if (runs) {
      const stripped = low
        .replace(/\binsert\s+into\s+[\w."]+\s*\([^)]*\)/g, 'insert into t')
        .replace(/\bon\s+conflict\s*\([^)]*\)/g, 'on conflict')
        .replace(/\b(?:references\s+[\w."]+|foreign\s+key|primary\s+key|unique)\s*\([^)]*\)/g, ' ')
        .replace(/\bas\s+[\w"]+\s*\([^)]*\)/g, ' ')
        .replace(/\bset\s+\([^)]*\)\s*=/g, 'set x =');
      for (const call of stripped.matchAll(/\b(?:([a-z_][\w]*)\.)?([a-z_][\w]*)\s*\(/g)) {
        const name = call[1] ? `${call[1]}.${call[2]}` : call[2];
        if (NOT_CALLS.has(name) || SAFE_CALLS.has(name)) continue;
        add(st.start + call.index, 'function', `Kviečiama funkcija „${name}“, kurios patikra nežino (ji gali keisti ar trinti duomenis): automatiškai netaikoma.`);
      }
    }

    // --- things that open data to others ---
    rx(/\bsecurity\s+definer\b/, 'security-definer', 'SECURITY DEFINER funkcija veikia savininko teisėmis ir apeina RLS: pavojinga.');
    if (/^create\s+(?:or\s+replace\s+)?(?:(?:temp|temporary|recursive)\s+)*(?:materialized\s+)?view\b/.test(low.trim())) {
      const invoker = /\bsecurity_invoker\s*(?:=\s*(?:true|on|1)\b|[,)])/.test(low);
      if (!invoker || /\bmaterialized\b/.test(low)) add(at, 'view', 'Rodinys be security_invoker = true apeina RLS (materializuotas – visada): pavojinga.');
    }
    if (/^alter\s+view\b/.test(low.trim()) && /\bsecurity_invoker\b/.test(low) && !/\bsecurity_invoker\s*=\s*(?:true|on|1)\b/.test(low)) {
      add(at, 'view', 'Rodinio security_invoker išjungimas apeina RLS: pavojinga.');
    }
    if (/^create\s+policy\b/.test(low.trim())) {
      const table = (/\bon\s+([\w."]+)/.exec(low) ?? [])[1]?.replace(/^public\./, '').replace(/"/g, '');
      if (!/\bto\s+authenticated\b/.test(low) || /\bto\b[^;]*\b(?:anon|public)\b/.test(low)) {
        add(at, 'policy', 'Politika be aiškaus „to authenticated“ (ar su anon / PUBLIC): pavojinga.');
      }
      const sharedRead = SHARED_TABLES.includes(table) && /\bfor\s+select\b/.test(low);
      if (!sharedRead && !/\bauth\.uid\s*\(\s*\)/.test(low)) {
        add(at, 'policy', 'Politika naudotojo lentelei be auth.uid(): gali atverti kitų žmonių duomenis.');
      }
    }
  }
  return problems;
}
