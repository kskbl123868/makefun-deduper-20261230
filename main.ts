import { readdirSync, readFileSync, writeFileSync } from "node:fs";

// Last-Line Deduper: keep each distinct line once, at its last occurrence,
// in last-occurrence order. One reverse pass over the raw bytes: FNV-1a
// hash per line (computed back to front), an open-addressing table of
// exemplar line starts with full byte verification on every probe hit,
// kept ranges recorded and copied out in forward order. No decoding, so
// lines compare byte-exactly and only LF ends a line.

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
const names = readdirSync(inDir);
let name = names[0];
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith(".in")) { name = names[i]; break; }
}
const buf = readFileSync(inDir + "/" + name);
const len = buf.length;
const outPath = outDir + "/" + (name.endsWith(".in") ? name.slice(0, -3) : name) + ".out";

// A single line is its own answer.
if (buf.indexOf(10) === len - 1) {
  writeFileSync(outPath, buf);
} else {
  const imul = Math.imul;
  // Table capacity: smallest power of two at least len/4 (min 1024), so
  // the load factor stays low; it doubles if distinct lines ever fill
  // three quarters of it. The bucket index is the hash's low bits:
  // FNV-1a's odd-prime multiply is a bijection on low bits, so lines
  // sharing a prefix or a suffix still spread across buckets.
  let cap = 1 << (32 - Math.clz32(Math.max(1024, Math.ceil(len / 4)) - 1));
  let mask = cap - 1;
  let table = new Int32Array(cap);
  let growAt = (cap * 3) >> 2;
  let distinct = 0;
  let kept = new Int32Array(Math.max(1024, len >> 1));
  let nk = 0;
  let h = 2166136261 | 0;
  let end = len - 1;

  for (let i = len - 2; i >= -1; i--) {
    const c = i >= 0 ? buf[i] : 10;
    if (c !== 10) {
      h = imul(h ^ c, 16777619);
      continue;
    }
    const s = i + 1;
    const lineLen = end - s;
    let idx = h & mask;
    for (;;) {
      const stored = table[idx];
      if (stored === 0) {
        table[idx] = s + 1;
        if (nk + 2 > kept.length) {
          const bigger = new Int32Array(kept.length * 2);
          bigger.set(kept);
          kept = bigger;
        }
        kept[nk++] = s;
        kept[nk++] = lineLen + 1;
        if (++distinct > growAt) {
          // Rehash into a table twice the size, recomputing each
          // exemplar's hash from its bytes.
          const old = table;
          cap *= 2;
          mask = cap - 1;
          growAt = (cap * 3) >> 2;
          table = new Int32Array(cap);
          for (let j = 0; j < old.length; j++) {
            const st = old[j];
            if (st === 0) continue;
            const s2 = st - 1;
            const e2 = buf.indexOf(10, s2);
            let hh = 2166136261 | 0;
            for (let k = e2 - 1; k >= s2; k--) hh = imul(hh ^ buf[k], 16777619);
            let id2 = hh & mask;
            while (table[id2] !== 0) id2 = (id2 + 1) & mask;
            table[id2] = st;
          }
        }
        break;
      }
      const s2 = stored - 1;
      let eq = true;
      if (lineLen > 48) {
        eq = buf[s2 + lineLen] === 10 &&
          buf.compare(buf, s2, s2 + lineLen, s, s + lineLen) === 0;
      } else {
        for (let k = 0; k < lineLen; k++) {
          if (buf[s + k] !== buf[s2 + k]) { eq = false; break; }
        }
        if (eq && buf[s2 + lineLen] !== 10) eq = false;
      }
      if (eq) break;
      idx = (idx + 1) & mask;
    }
    h = 2166136261 | 0;
    end = i;
  }

  const out = Buffer.allocUnsafe(len);
  let w = 0;
  for (let j = nk - 2; j >= 0; j -= 2) {
    let s = kept[j];
    const e = s + kept[j + 1];
    while (s < e) out[w++] = buf[s++];
  }
  writeFileSync(outPath, out.subarray(0, w));
}
