# Story Insight Lab · 스토리 인사이트 랩

**Korean text integrity checks for writers, editors and subtitle teams**  
한글 원고와 자막을 기기 안에서 대조합니다. 파일을 바꾸거나 문장을 외부로 보내지 않습니다.

> 원본에는 ‘북문 출입구’라고 적혀 있는데 변환본에는 ‘북문 입구’라고 적혀 있습니다. 다른 줄의 한글이 자모로 풀리고 줄바꿈까지 바뀌면 어디서 한 글자가 빠졌는지 찾기 어렵습니다. 이 예제에서는 둘째 줄의 ‘출’만 본문 누락으로 표시합니다.

[English guide](#english-guide) · [핵심 코드](lab.js) · [재현 테스트](test/lab.test.js) · [MIT](LICENSE)

## 바로 시험하기

1. 저장소의 **Code → Download ZIP**으로 파일을 내려받아 압축을 풉니다.
2. `index.html`과 `lab.js`를 같은 폴더에 두고 브라우저로 `index.html`을 엽니다.
3. **원고 비교 → 예시 보기**를 누릅니다. 다른 탭에서도 예시를 열어 결과를 확인할 수 있습니다.

| 화면 | 입력과 검사 범위 | 예시에서 확인할 결과 |
| --- | --- | --- |
| 원고 비교 | UTF-8 TXT 초고와 수정본. 한글 조합, 줄바꿈 형식, 맨 앞 BOM과 본문 차이를 구분 | 2행에서 ‘출’ 누락 |
| 자막 검수 | SRT 또는 WebVTT, 선택한 대사 원문. 시간 겹침, 빈 구간, 연속 중복, 번호와 본문 확인 | 번호 건너뜀, 시간 겹침, ‘차표’의 ‘차’ 누락 |
| 설정 대조 | 장면별 인물, 장소, 시작과 종료 시각. 별명을 대표 이름과 연결 | 같은 인물의 동시 등장과 미등록 이름 |
| 장면 점검 | 사용자가 정한 질문과 장면별 확인 상태 | 검토 대상 7개 중 5개 확인, 1개 수정 필요 |
| 작품 평가표 | 직접 정한 항목, 가중치, 평점과 판단 근거 | 4점, 3점, 5점에 가중치 2, 2, 1을 적용하면 76점 |

## 결과를 읽는 법

**원고와 자막**  
원고는 유니코드 NFC로 조합한 뒤 비교하며 공백과 마지막 줄바꿈을 보존합니다. 반복되는 행이나 인접한 수정은 한 구간에 묶일 수 있습니다. 파일당 8 MiB, 원고와 자막은 15만 줄까지 지원합니다. 자막은 일반적인 SRT와 WebVTT 구간을 검사하며 형식 전체를 인증하지 않습니다. 대사 원문과 비교할 때는 공백과 줄바꿈을 무시하고 첫 차이와 가까운 자막 시간 행을 표시합니다. 화자명과 지문은 원문에서 먼저 빼세요. 대사가 겹치거나 같은 말을 반복하는 장면은 사람이 검토합니다.

**설정 대조**  
한 줄에 한 사람의 기록을 적습니다. 표에서 탭으로 나눈 다섯 열도 붙여 넣을 수 있습니다. 같은 이름이나 별명으로 등록한 인물이 같은 시각에 서로 다른 장소에 나타나면 두 행의 번호가 표시됩니다. 날짜를 생략하면 첫날입니다. 회상과 장면 전환, 이동 시간은 입력한 사람의 판단이 필요합니다.

```text
역 앞 | 수안 | 정류장 | 23:40 | 2일 00:10
가게 | 반장 | 시장 | 2일 00:05 | 2일 00:20
```

인물 목록에 `수안 | 반장`을 입력하면 두 기록 사이에 5분이 겹칩니다. 자유 형식의 원고에서 인물과 사건을 추출하지 않습니다.

**점검률과 평점**  
점검률은 확인 완료와 수정 필요를 더해 계산합니다. 해당 없음은 제외하며 소수점 아래를 버립니다. 작품 평가표는 각 항목에 직접 준 1~5점에 가중치 1~10을 적용합니다. 모든 대상에 점수를 매겨야 가중 평균을 100점으로 환산합니다. 흥행이나 독자 반응을 예측하지 않습니다.

**파일과 개인정보**  
앱은 원고를 업로드하거나 서버에 저장하지 않습니다. 창을 닫기 전에 필요한 결과를 저장하세요. 원고·자막·설정 검사 결과 JSON에는 원문과 파일명이 없습니다. 다시 불러올 수 있는 장면 점검표와 작품 평가표 JSON에는 직접 적은 이름, 질문, 메모 등이 들어 있습니다. 개인 자료는 공개 이슈나 저장소에 올리지 마세요.

## 개발자용 사용법

Node.js 20 이상에서 패키지 설치 없이 실행합니다. 아래 명령의 입력 파일은 각자 비교할 파일로 바꿉니다.

```sh
node --test
node cli.js before.txt after.txt
node cli.js --subtitles captions.srt dialogue.txt
node cli.js --scenes scenes.tsv names.txt
```

자막의 대사 원문과 장면표의 인물 목록은 생략할 수 있습니다. 출력은 JSON입니다. 문제가 없으면 0, 검토할 차이가 있으면 1, 파일을 읽지 못했거나 인수가 잘못되면 2로 종료합니다.

```js
const lab = require("./lab.js");
const result = lab.compare("북문 출입구", "북문 입구");
console.log(lab.report(result).changes);
// [ { kind: 'removed', left: [ 1, 1 ], right: [ 1, 1 ] } ]
```

## 한글 검증 범위

[유니코드 표준 3.12절](https://www.unicode.org/versions/Unicode16.0.0/core-spec/chapter-3/)의 분해식으로 한글 완성형 음절 U+AC00~U+D7A3을 검사합니다.

| 시험 | 합성 예제 | 기대 결과 |
| --- | ---: | --- |
| 한 음절을 자모로 분해하고 BOM과 줄바꿈 변경 | 11,172 | 본문 일치 |
| 주변 음절을 분해한 상태에서 대상 음절 한 글자 삭제 | 11,172 | 누락 문자와 행 번호 일치 |

Node.js 24.24.0에서 두 시험의 22,344건이 통과했습니다. 고정된 가상 문맥을 이용한 결과입니다. 실제 작품에서의 정확도와 사용 규모는 별도 검증이 필요합니다.

## 오류 제보와 기여

공개 이슈에는 사용한 기능, 실행 환경, 짧은 가상 입력, 예상 결과와 실제 결과를 적어 주세요. 파일명과 개인 정보는 지워 주세요. 새 규칙을 제안할 때는 문제가 있는 예제와 정상으로 처리해야 할 예제를 함께 보내 주세요. 변경 전후에 `node --test`로 같은 증상을 다시 확인할 수 있어야 합니다.

## English guide

Story Insight Lab compares Korean text before and after conversion. It runs offline and requires no account. Download the ZIP, extract it, keep `index.html` next to `lab.js`, then open the HTML file. The interface is in Korean. Choose **예시 보기** in any tab for a synthetic example.

- **원고 비교** compares two UTF-8 files after normalizing canonical Unicode forms, line endings and a leading BOM. Whitespace changes remain visible.
- **자막 검수** flags timing, numbering and text issues in common SRT and WebVTT cues. An optional dialogue transcript locates the first mismatch, ignoring whitespace. This is a review aid, not a conformance validator.
- **설정 대조** compares structured appearance records. Use scene, person, place, start and end, separated by tabs or vertical bars. Alias lists use one person per line. Overlapping appearances at different locations are flagged for review.
- **장면 점검** tracks review coverage. **작품 평가표** calculates a user-defined weighted rating. Both support local JSON round trips and include user input in saved files.

Use Node.js 20+ to run `node --test`. Run `node cli.js before.txt after.txt`, `node cli.js --subtitles cues.vtt` or `node cli.js --scenes scenes.tsv`. Exit codes are 0 for no findings, 1 for review and 2 for input errors. Diff ranges contain a one-based start line and line count. When integrating the library, call `report()` before logging a comparison. Raw `compare()` data includes excerpts.

The tests cover 11,172 modern Hangul syllables in each of two fixed contexts, canonical equivalence and single-syllable loss. All 22,344 generated cases passed on Node.js 24.24.0. These checks do not measure production accuracy or adoption. Please report issues with a minimal synthetic example and a matching regression test.
