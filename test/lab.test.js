"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { readUTF8, compare, report, tally, makeBoard, validateBoard, MAX_BYTES } = require("../lab");
const { mkdtempSync, writeFileSync, rmSync } = require("node:fs");
const folder = mkdtempSync(path.join(require("node:os").tmpdir(), "story-checks-"));
test.after(()=>rmSync(folder,{recursive:true,force:true}));
const sample = name => path.join(folder, name + ".txt");
writeFileSync(sample("before"),"공원 안내도\r\n북문 출입구\r\n자전거 보관소");
writeFileSync(sample("after"),"공원 안내도".normalize("NFD")+"\n북문 입구\n자전거 보관소");

test("identical empty files and identical Korean text", () => {
  for (const s of ["","안내소","한 줄\n다음 줄\n"]) {
    const r = compare(s,s);
    assert.ok(r.identical && r.sameText);
    assert.deepEqual(r.changes, []);
  }
});
test("decomposed Hangul (both LVT and LV + T) is canonicalized", () => {
  const x = compare("한글", "한".normalize("NFD")+"그\u11AF");
  assert.equal(x.after.splitHangul, 2);
  assert.ok(x.sameText && !x.identical && !x.sameBeforeNFC);
});
test("compatibility jamo and isolated jamo are preserved", () => {
  assert.equal(compare("ㄱㅏ", "가").sameText, false);
  assert.equal(compare("\u1100", "").before.splitHangul, 0);
});
test("UTF-8 BOM and line endings are reported but do not change text", () => {
  const raw = readUTF8(Buffer.from("\uFEFF첫째\r둘째\r\n셋째\n"));
  const r = compare(raw, "첫째\n둘째\n셋째\n");
  assert.ok(r.sameText && r.before.bom && !r.sameLineBreaks && !r.identical);
  assert.deepEqual(r.before.endings, { LF:1, CRLF:1, CR:1 });
  assert.equal(compare("중\uFEFF간","중간").sameText, false);
});
test("whitespace, blank lines and punctuation survive comparison", () => {
  for (const text of ["표지 ", "표지\n", "표지\t", "표지.", "표\u200B지"]) {
    assert.equal(compare("표지", text).sameText, false);
  }
});
test("a missing character is located even when the encoding changes", () => {
  const r = compare(...["before","after"].map(p => readUTF8(readFileSync(sample(p)))));
  assert.equal(r.after.splitHangul, 5);
  assert.equal(r.changes.length, 1);
  assert.equal(r.changes[0].kind, "removed");
  assert.equal(r.changes[0].oldPart, "출");
  assert.deepEqual(r.changes[0].left, [2,1]);
});
test("line insertion does not flag later common lines", () => {
  const r = compare("가\n나\n다","가\n추가\n나\n다");
  assert.deepEqual(report(r).changes,[{kind:"added",left:[2,0],right:[2,1]}]);
});
test("duplicate lines and two separate edits", () => {
  const r = compare("가\n가\n나\n다\n라", "가\n나\n다\n마");
  assert.deepEqual(r.changes.map(v => v.kind), ["removed","changed"]);
});
test("emoji on either side of an edit remain intact", () => {
  const c = compare("물품📕 도착 🚝","물품📗 도착 🚝").changes[0];
  assert.deepEqual([c.oldPart,c.newPart],["📕","📗"]);
});
test("reports omit source text, including the common context", () => {
  const summary = JSON.stringify(report(compare("북문 안내소","북문 매표소")));
  for (const s of ["북문","안내","매표","소"]) assert.ok(!summary.includes(s));
});
test("invalid UTF-8, binary data and oversized inputs fail explicitly", () => {
  assert.throws(() => readUTF8(Uint8Array.of(0xFF)));
  assert.throws(() => readUTF8(Uint8Array.of(0)));
  assert.throws(() => readUTF8(new Uint8Array(MAX_BYTES+1)));
  assert.throws(() => compare("\n".repeat(150000), ""));
});
test("review coverage includes items awaiting revision and excludes skipped items", () => {
  assert.deepEqual(tally(["done","revise","skip","open"]), {
    done:1, revise:1, skip:1, open:1, total:3, checked:2, percent:66
  });
  assert.equal(tally(["skip"]).percent, null);
  assert.equal(tally(["revise"]).percent, 100);
  assert.equal(tally(Array(200).fill("done").concat("open")).percent,99);
});
test("JSON import preserves status without carrying extra fields", () => {
  const b = makeBoard(["도착","출발"],["시간","장소"]);
  b.scenes[0].values[1] = "revise";
  assert.equal(b.scenes[1].values[1],"open");
  const copy = validateBoard(JSON.parse(JSON.stringify({...b,extra:1})));
  assert.deepEqual(copy,b);
  copy.scenes[0].values[1] = "skip";
  assert.equal(b.scenes[0].values[1],"revise");
});
test("empty, oversized or inconsistent scene boards are rejected", () => {
  for (const value of [null, {}, {version:1, questions:["?"], scenes:[{name:"x",values:[]}]},
    {version:1, questions:["?"], scenes:[{name:"x",values:["bad"]}]}]) {
    assert.throws(() => validateBoard(value));
  }
  assert.throws(() => makeBoard([" "], ["장소"]));
  assert.throws(() => makeBoard(Array(501).fill("장면"), ["장소"]));
});
test("CLI returns 0 for equivalent text, 1 for changes, 2 for usage errors", () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, "../cli.js"), ...args], {encoding:"utf8"});
  assert.equal(run(sample("before"),sample("before")).status,0);
  const edited = run(sample("before"),sample("after"));
  assert.equal(edited.status,1);
  assert.equal(JSON.parse(edited.stdout).sameText,false);
  assert.equal(run().status,2);
});


// Unicode Standard §3.12 (Conjoining Jamo Behavior).
// Construct canonical Jamo independently of String.prototype.normalize.
// https://www.unicode.org/versions/Unicode16.0.0/core-spec/chapter-3/
const leading = 19, vowels = 21, finals = 28;
const count = leading * vowels * finals;
function syllable(i) {
  const onset = Math.floor(i / (vowels * finals));
  const vowel = Math.floor(i / finals) % vowels;
  const coda = i % finals;
  return {
    composed: String.fromCodePoint(0xAC00 + i),
    decomposed: String.fromCodePoint(0x1100 + onset, 0x1161 + vowel)
      + (coda ? String.fromCodePoint(0x11A7 + coda) : "")
  };
}
function decoded(text) {
  return readUTF8(Buffer.from(text, "utf8"));
}

test("All 11,172 modern syllables match their decomposed form across BOM and line-ending changes", () => {
  let passed = 0;
  for (let i = 0; i < count; i++) {
    const { composed, decomposed } = syllable(i);
    const result = compare(decoded("A\r\n[" + composed + "]\r\nB"),
      decoded("\uFEFFA\n[" + decomposed + "]\nB"));
    assert.ok(result.sameText && !result.identical && !result.sameLineBreaks);
    assert.ok(!result.before.bom && result.after.bom);
    assert.equal(result.after.splitHangul, 1);
    assert.equal(result.changes.length, 0);
    passed++;
  }
  assert.equal(passed, 11172);
});

test("All 11,172 one-syllable deletions are localized even when adjacent text is decomposed", () => {
  let passed = 0;
  for (let i = 0; i < count; i++) {
    const { composed } = syllable(i);
    const before = decoded("A\r\n안[" + composed + "]내\r\nB");
    const after = decoded("\uFEFFA\n\u110B\u1161\u11AB[]\u1102\u1162\nB");
    const result = compare(before, after);
    assert.equal(result.sameText, false);
    assert.equal(result.after.splitHangul, 2);
    assert.equal(result.changes.length, 1);
    const c = result.changes[0];
    assert.equal(c.oldPart, composed);
    assert.equal(c.newPart, "");
    assert.deepEqual(report(result).changes, [{kind:"removed",left:[2,1],right:[2,1]}]);
    passed++;
  }
  assert.equal(passed, 11172);
});

const {subtitles,continuity,score} = require("../lab");
const codes = result => result.issues.map(i=>i.code);
test("SRT separates a real deletion from line wrapping and tags",()=>{
  const s="1\r\n00:00:00,100 --> 00:00:01,900\r\n<i>문을</i>\r\n열어요.\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\n어서!";
  assert.deepEqual(codes(subtitles(s,"문을 열어요. 어서!".normalize("NFD"))),[]);
  const r=subtitles(s,"문을 열어요. 어서요!");
  assert.deepEqual(r.mismatch,{line:7,position:9});
  assert.ok(!JSON.stringify(r).includes("문을"));
});
test("WebVTT ignores notes, voice tags and settings",()=>{
  const s="\uFEFFWEBVTT\n\nNOTE for editor\ncomment\n\nA\n00:01.400 --> 00:03.000 align:start\n<v Speaker>오늘 &amp; 내일";
  assert.deepEqual(codes(subtitles(s,"오늘 & 내일")),[]);
});
test("cue sequence, duplicates, overlap and zero-duration cues",()=>{
  const s="1\n00:00:00,000 --> 00:00:08,000\n가\n\n3\n00:00:03,000 --> 00:00:04,000\n가\n\n3\n00:00:04,000 --> 00:00:05,000\n나\n\n2\n00:00:08,000 --> 00:00:08,000";
  const c=codes(subtitles(s));
  for(const k of ["GAP","REPEAT","OVERLAP","REPEATED_ID","ORDER_ID","DURATION","EMPTY"]) assert.ok(c.includes(k));
  assert.equal(c.filter(k=>k==="OVERLAP").length,2);
});
test("bad timestamps and empty files cannot pass",()=>{
  assert.deepEqual(codes(subtitles("1\n00:66:00,000 --> 00:70:00,000\n대사")),["TIMESTAMP","NO_CUES"]);
  assert.deepEqual(codes(subtitles("")),["NO_CUES"]);
});
test("aliases join overlapping appearances regardless of row order",()=>{
  const s="가|반장|정류장|11:00|11:20\n나|수안|교실|10:50|11:10\n다|수안|교실|11:20|11:30";
  const r=continuity(s,"김수안|수안|반장");
  assert.deepEqual(r.issues,[{code:"LOCATION",line:1,related:2}]);
  assert.ok(!JSON.stringify(r).includes("수안"));
});
test("same place and adjacent times are allowed; days can cross midnight",()=>{
  const s="가|수안|역|23:40|2일 00:30\n나|수안|역|2일 00:00|2일 00:05\n다|수안|집|2일 00:30|2일 01:00";
  assert.deepEqual(codes(continuity(s)),[]);
});
test("bad rows, unknown names, invalid times, duplicate alias rules",()=>{
  assert.deepEqual(codes(continuity("줄\nA|미등록|장소|01:00|02:00\nB|다|역|08:00|07:00","다")),["FIELDS","NAME","CLOCK"]);
  assert.throws(()=>continuity("A|B|C|01:00|02:00","가|나\n다|나"));
});
test("scores are withheld until complete; skipped ratings are excluded",()=>{
  const item = (value,weight=1)=>({name:"장면",weight,value,note:""});
  assert.equal(score([item(5),item(null)]).points,null);
  assert.equal(score([item("skip")]).points,null);
  assert.equal(score([item(4,2),item(3,2),item(5),item("skip")]).points,76);
  assert.throws(()=>score([item(6)]));
  assert.throws(()=>score([item(3,0)]));
});
test("CLI subtitle reports omit input filenames and text",()=>{
  writeFileSync(sample("subtitle-input"),"1\n00:00:05,000 --> 00:00:02,000\n개인대사");
  const r=spawnSync(process.execPath,[path.join(__dirname,"../cli.js"),"--subtitles",sample("subtitle-input")],{encoding:"utf8"});
  assert.equal(r.status,1);
  assert.deepEqual(codes(JSON.parse(r.stdout)),["DURATION"]);
  assert.doesNotMatch(r.stdout,/개인대사|subtitle-input/);
});
