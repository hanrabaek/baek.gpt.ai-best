"use strict";
const { statSync, readFileSync } = require("node:fs");
const lab = require("./lab.js");
function read(path) {
  const meta = statSync(path);
  if (!meta.isFile() || meta.size > lab.MAX_BYTES) throw Error("Expected a regular file of at most 8 MiB.");
  return lab.readUTF8(readFileSync(path));
}
try {
  const args = process.argv.slice(2);
  let result, flagged;
  if (["--subtitles","--scenes"].includes(args[0]) && [2,3].includes(args.length)) {
    const operation = args.shift() === "--scenes" ? lab.continuity : lab.subtitles;
    result = operation(...args.map(read));
    flagged = result.issues.length > 0;
  } else if (args.length === 2 && !args[0].startsWith("--")) {
    result = lab.report(lab.compare(read(args[0]),read(args[1])));
    flagged = !result.sameText;
  } else {
    throw Error("Usage: node cli.js ORIGINAL.txt REVISED.txt | --subtitles FILE [SCRIPT] | --scenes FILE [ROSTER]");
  }
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = flagged ? 1 : 0;
} catch (error) {
  console.error(error.code || error.message);
  process.exitCode = 2;
}
