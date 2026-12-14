"use strict";

// The same pure functions run in the browser and in Node. No network or storage.
const StoryLab = (() => {
  const MAX_BYTES = 8 * 1024 * 1024;
  const MAX_LINES = 150000;
  const states = ["open", "done", "revise", "skip"];

  function readUTF8(bytes) {
    if (bytes.byteLength > MAX_BYTES) throw Error("8 MiB 이하의 파일을 선택하세요.");
    let s;
    try {
      // Keep a leading byte order mark so it can be reported separately.
      s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw Error("UTF-8로 읽을 수 없습니다. 인코딩을 확인하세요.");
    }
    if (s.includes("\0")) throw Error("NUL 문자가 있습니다. 일반 UTF-8 TXT 파일을 선택하세요.");
    return s;
  }

  function inspect(raw) {
    const text = raw.replace(/^\uFEFF/, "");
    const breaks = text.match(/\r\n|[\r\n]/g) || [];
    if (breaks.length >= MAX_LINES) throw Error("파일 하나당 15만 줄까지 비교할 수 있습니다.");
    const endings = { LF: 0, CRLF: 0, CR: 0 };
    for (const b of breaks) endings[b === "\n" ? "LF" : b === "\r" ? "CR" : "CRLF"]++;
    const lf = text.replace(/\r\n?/g, "\n");
    const nfc = lf.normalize("NFC");
    // A modern syllable can be encoded as L + V (+ T), or LV + T.
    let splitHangul = 0;
    for (const m of lf.matchAll(/[\u1100-\u1112][\u1161-\u1175][\u11A8-\u11C2]?|[가-힣][\u11A8-\u11C2]/gu)) {
      if (m[0] !== m[0].normalize("NFC")) splitHangul++;
    }
    return {
      summary: { bom: raw.startsWith("\uFEFF"), endings, splitHangul, nfc: nfc === lf,
                 lines: nfc ? breaks.length + 1 : 0 },
      breaks, lf, lines: nfc ? nfc.split("\n") : []
    };
  }

  // Unique shared lines in increasing order anchor the two texts. Repetitions
  // can make an edit ambiguous, so return changed ranges, not edit history.
  function anchors(a, b) {
    function unique(lines) {
      const positions = new Map();
      lines.forEach((s, i) => positions.set(s, positions.has(s) ? -1 : i));
      return positions;
    }
    const left = unique(a), right = unique(b);
    const tails = [];
    for (const [s, i] of left) {
      const j = right.get(s);
      if (i < 0 || j === undefined || j < 0) continue;
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (tails[mid].j < j) lo = mid + 1;
        else hi = mid;
      }
      tails[lo] = { i, j, prev: tails[lo - 1] };
    }
    const pairs = [[a.length, b.length]];
    for (let p = tails.at(-1); p; p = p.prev) pairs.push([p.i, p.j]);
    return pairs.reverse();
  }

  function compare(before, after) {
    const x = inspect(before), y = inspect(after);
    const a = x.lines, b = y.lines;
    const changes = [];
    let start = 0, next = 0;
    for (const [i, j] of anchors(a, b)) {
      let end = i, stop = j;
      while (start < end && next < stop && a[start] === b[next]) { start++; next++; }
      while (start < end && next < stop && a[end-1] === b[stop-1]) { end--; stop--; }
      if (start < end || next < stop) {
        const from = a.slice(start, end).join("\n");
        const to = b.slice(next, stop).join("\n");
        let p = 0, q = 0;
        while (p < Math.min(from.length, to.length) && from[p] === to[p]) p++;
        // Keep both boundaries outside UTF-16 surrogate pairs.
        if (p && /[\uD800-\uDBFF]/.test(from[p-1])) p--;
        while (q < Math.min(from.length, to.length) - p && from.at(-q-1) === to.at(-q-1)) q++;
        if (q && /[\uDC00-\uDFFF]/.test(from.at(-q))) q--;
        const oldPart = from.slice(p, from.length - q), newPart = to.slice(p, to.length - q);
        const kind = end === start ? "added" : stop === next ? "removed"
          : !oldPart ? "added" : !newPart ? "removed" : "changed";
        changes.push({ kind, left: [start + 1, end - start], right: [next + 1, stop - next],
                       oldPart, newPart, prefix: from.slice(0, p), suffix: from.slice(from.length - q) });
      }
      start = i + 1; next = j + 1;
    }
    return {
      identical: before === after,
      sameText: changes.length === 0,
      sameLineBreaks: x.breaks.length === y.breaks.length && x.breaks.every((v,i) => v === y.breaks[i]),
      sameBeforeNFC: x.lf === y.lf,
      before: x.summary, after: y.summary, changes
    };
  }

  // Keep the machine-readable report free of filenames and source text.
  function report(result) {
    return { ...result, changes: result.changes.map(({kind, left, right}) => ({kind, left, right})) };
  }

  function tally(values) {
    const count = { open: 0, done: 0, revise: 0, skip: 0 };
    for (const value of values) {
      if (!states.includes(value)) throw Error("지원하지 않는 점검 상태입니다.");
      count[value]++;
    }
    const checked = count.done + count.revise, total = checked + count.open;
    const percent = total ? Math.floor(100 * checked / total) : null;
    return { ...count, checked, total, percent };
  }

  function makeBoard(names, questions) {
    return validateBoard({ version: 1, questions, scenes: names.map(name =>
      ({ name, values: questions.map(() => "open") })) });
  }

  function validateBoard(data) {
    const valid = s => typeof s === "string" && s.trim() && s.length <= 180;
    const qs = data?.questions, scenes = data?.scenes;
    if (data?.version !== 1 || !Array.isArray(qs) || !qs.length || qs.length > 20 ||
        !qs.every(valid) || !Array.isArray(scenes) || !scenes.length || scenes.length > 500 ||
        !scenes.every(row => valid(row?.name) && Array.isArray(row.values) &&
          row.values.length === qs.length && row.values.every(v => states.includes(v)))) {
      throw Error("장면 1~500개, 항목 1~20개, 각 180자 이내로 작성한 점검표를 사용하세요.");
    }
    return {version: 1, questions: qs.slice(), scenes: scenes.map(({name, values}) =>
      ({name, values: values.slice()}))};
  }

  return { readUTF8, compare, report, tally, makeBoard, validateBoard, MAX_BYTES };
})();
if (typeof module !== "undefined") module.exports = StoryLab;
"use strict";
const Review = (() => {
  const rows = s => s.normalize("NFC").replace(/^\uFEFF/, "").split(/\r\n?|\n/);
  function timecode(s, vtt) {
    const m = /^(?:(\d{2,}):)?(\d\d):(\d\d)([,.])(\d{3})$/.exec(s);
    if (!m || m[2] >= 60 || m[3] >= 60 || (!vtt && !m[1]) || m[4] !== (vtt ? "." : ",")) return null;
    const n = ((Number(m[1] || 0)*60 + Number(m[2]))*60 + Number(m[3]))*1000 + Number(m[5]);
    return Number.isSafeInteger(n) ? n : null;
  }

  // A review pass over common SRT and WebVTT cues, not a full rendering parser.
  function subtitles(text, script = "") {
    const lines = rows(text);
    if (lines.length > 150000) throw Error("자막은 15만 줄까지 검사할 수 있습니다.");
    const vtt = /^WEBVTT(?:[ \t]|$)/.test(lines[0]);
    const cues = [], issues = [], ids = new Map();
    function note(code, line, related) {
      issues.push(related ? { code,line,related } : { code,line });
    }
    let prev, longest, lastNumber;
    for (let at = vtt ? 1 : 0; at < lines.length;) {
      while (at < lines.length && !lines[at].trim()) at++;
      if (at === lines.length) break;
      const base = at;
      while (at < lines.length && lines[at].trim()) at++;
      if (vtt && /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(lines[base])) continue;
      const hasId = !lines[base].includes("-->");
      const i = base + Number(hasId);
      if (hasId) {
        const id = lines[base].trim();
        if (!vtt && !/^[1-9]\d*$/.test(id)) note("NUMBER",base+1);
        if (ids.has(id)) note("REPEATED_ID",base+1,ids.get(id));
        ids.set(id,base+1);
        if (!vtt && /^\d+$/.test(id)) {
          if (lastNumber !== undefined && Number(id) > lastNumber+1) note("GAP",base+1);
          if (lastNumber !== undefined && Number(id) < lastNumber) note("ORDER_ID",base+1);
          lastNumber = Number(id);
        }
      } else if (!vtt) note("NUMBER",base+1);
      const m = i < at && /^(\S+)\s+-->\s+(\S+)(?:[ \t]+.*)?$/.exec(lines[i].trim());
      const start = m ? timecode(m[1],vtt) : null;
      const end = m ? timecode(m[2],vtt) : null;
      if (start === null || end === null) { note("TIMESTAMP",Math.min(i+1,at)); continue; }
      if (end <= start) note("DURATION",i+1);
      if (prev && start < prev.start) note("ORDER",i+1,prev.line);
      if (longest && longest.end > start && end > longest.start && end > start) note("OVERLAP",i+1,longest.line);
      const payload = lines.slice(i+1,at);
      if (payload.some(s => s.includes("-->"))) note("SEPARATOR",i+1);
      const body = payload.join(" ").replace(/<\/?(?:i|b|u|font|c|v|lang|ruby|rt)(?:[. \t][^>]*)?>/gi,"")
        .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
      if (!body) note("EMPTY",i+1);
      if (body && prev && prev.body === body) note("REPEAT",i+1,prev.line);
      prev = { start,end,line:i+1,body };
      if (end > start && (!longest || end > longest.end)) longest = prev;
      cues.push(prev);
    }
    if (!cues.length) note("NO_CUES",1);
    const compact = s => s.normalize("NFC").replace(/\s+/gu,"");
    const original = compact(script);
    const rendered = compact(cues.map(c => c.body).join(" "));
    let mismatch = null;
    if (original && original !== rendered) {
      let p = 0;
      while (p < Math.min(original.length,rendered.length) && original[p] === rendered[p]) p++;
      if (p && /[\uD800-\uDBFF]/.test(original[p-1])) p--;
      let offset = 0, near = cues.at(-1)?.line || 1;
      for (const c of cues) {
        offset += compact(c.body).length;
        if (offset > p) { near = c.line; break; }
      }
      mismatch = { position:Array.from(original.slice(0,p)).length+1, line:near };
      note("SCRIPT",near);
    }
    return { format:vtt ? "WebVTT" : "SRT", cues:cues.length, compared:!!original, mismatch, issues };
  }

  function clock(s) {
    const m = /^(?:(\d{1,4})일\s+)?([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
    return m && Number(m[1]||1) > 0 ? (Number(m[1]||1)-1)*1440 + Number(m[2])*60 + Number(m[3]) : null;
  }
  const key = s => s.trim().toLowerCase().replace(/\s+/g, " ");
  function continuity(text, roster = "") {
    const names = new Map(), actors = new Map(), scenes = new Map(), issues = [];
    const entries = rows(text);
    if (entries.length > 5000) throw Error("장면표는 5,000줄까지 지원합니다.");
    rows(roster).forEach((s,i) => {
      if (!s.trim()) return;
      const parts = s.split("|").map(key);
      if (parts.some(p=>!p)) throw Error("인물 목록 " + (i+1) + "행의 표기를 확인하세요.");
      for (const n of parts) {
        if (names.has(n) && names.get(n) !== parts[0]) throw Error("인물 목록 " + (i+1) + "행에 겹치는 별명이 있습니다.");
        names.set(n, parts[0]);
      }
    });
    let count = 0;
    entries.forEach((s,i) => {
      if (!s.trim()) return;
      const line = i+1;
      const parts = s.split(s.includes("\t") ? "\t" : "|").map(key);
      if (parts.length !== 5 || parts.some(p=>!p)) { issues.push({code:"FIELDS",line});return; }
      const [scene,person,place,a,b] = parts;
      const start = clock(a), end = clock(b);
      if (start === null || end === null || end <= start) { issues.push({code:"CLOCK",line});return; }
      if (names.size && !names.has(person)) issues.push({code:"NAME",line});
      const actor = names.get(person) || person;
      const entry = {scene,place,start,end,line};
      const id = JSON.stringify([scene,actor]);
      const other = scenes.get(id);
      if (other) issues.push({code:other.start === start && other.end === end && other.place === place ?
        "SAME_ROW" : "SCENE",line,related:other.line});
      else scenes.set(id,entry);
      if (!actors.has(actor)) actors.set(actor,[]);
      actors.get(actor).push(entry);
      count++;
    });
    for (const list of actors.values()) {
      list.sort((a,b)=>a.start-b.start || a.line-b.line);
      let active = [];
      for (const row of list) {
        active = active.filter(p=>p.end > row.start);
        const clash = active.find(p=>p.place !== row.place && p.scene !== row.scene);
        if (clash) issues.push({code:"LOCATION",line:row.line,related:clash.line});
        active.push(row);
      }
    }
    if (!count && !issues.length) throw Error("장면표를 입력하세요.");
    return {rows:count, actors:actors.size, issues:issues.sort((a,b)=>a.line-b.line)};
  }

  function score(items) {
    if (!Array.isArray(items) || !items.length || items.length > 30) throw Error("평가 항목은 1~30개까지 가능합니다.");
    let sum = 0, weight = 0, missing = 0, applicable = 0;
    for (const x of items) {
      if (!x || typeof x.name !== "string" || !x.name.trim() || x.name.length>120 ||
          !Number.isInteger(x.weight) || x.weight<1 || x.weight>10 ||
          typeof x.note !== "string" || x.note.length>1000) throw Error("항목, 가중치, 메모를 확인하세요.");
      if (x.value === "skip") continue;
      applicable++;
      if (x.value === null) {missing++;continue;}
      if (!Number.isInteger(x.value) || x.value<1 || x.value>5) throw Error("평점은 1~5점입니다.");
      sum += x.value*x.weight; weight += x.weight;
    }
    return { total:applicable, missing, points:missing || !weight ? null : Math.round(sum/weight*200)/10 };
  }
  return {subtitles,continuity,score};
})();
if (typeof module !== "undefined") Object.assign(module.exports, Review);
