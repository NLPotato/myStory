// Sanity check for the template particle helpers in src/ResumeCoach.tsx.
// Run: node scripts/particle-check.mjs   (no test framework needed)
// It cuts the block between "particles:start" and "particles:end" out of the
// component file, transpiles it with TypeScript and runs the cases below.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tsx = fs.readFileSync(path.join(root, "src", "ResumeCoach.tsx"), "utf8");
const start = tsx.indexOf("/* particles:start");
const end = tsx.indexOf("/* particles:end */");
if (start < 0 || end < 0) throw new Error("particles:start / particles:end markers not found");

const js = ts.transpileModule(
  "const splitTpl = (tpl: string) => tpl.split(/\\{([^}]+)\\}/);\n" + tsx.slice(start, end),
  { compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.None } },
).outputText;
const { composeTemplate, splitTpl, finalSound } = new Function(
  `${js}; return { composeTemplate, splitTpl, finalSound };`,
)();

/** Fill the blanks of `tpl` in order with `values` and compose. */
const fill = (tpl, ...values) => {
  const parts = splitTpl(tpl);
  const fills = {};
  values.forEach((v, n) => (fills[2 * n + 1] = v));
  return composeTemplate(parts, fills);
};

const cases = [
  // batchim → 을/를, 이/가, 은/는, 과/와, (으)로
  ["{a}을 했습니다.", ["청소"], "청소를 했습니다."],
  ["{a}을 했습니다.", ["설거지"], "설거지를 했습니다."],
  ["{a}을 했습니다.", ["포장"], "포장을 했습니다."],
  ["{a}을 했습니다.", ["마을 일"], "마을 일을 했습니다."],
  ["{a}이 생겼습니다.", ["문제"], "문제가 생겼습니다."],
  ["{a}이 생겼습니다.", ["실수"], "실수가 생겼습니다."],
  ["{a}이 생겼습니다.", ["불만"], "불만이 생겼습니다."],
  ["{a}가 있습니다.", ["자격증"], "자격증이 있습니다."],
  ["저는 {a}은 잘합니다.", ["요리"], "저는 요리는 잘합니다."],
  ["{a}과 함께 일했습니다.", ["동료 세 명"], "동료 세 명과 함께 일했습니다."],
  ["{a}과 함께 일했습니다.", ["친구"], "친구와 함께 일했습니다."],
  ["{a}와 부딪혔습니다.", ["사장님"], "사장님과 부딪혔습니다."],
  ["{a}으로 했습니다.", ["메모"], "메모로 했습니다."],
  ["{a}으로 했습니다.", ["수첩"], "수첩으로 했습니다."],
  ["{a}으로 했습니다.", ["연필"], "연필로 했습니다."],
  ["원래 목표는 {a}였습니다.", ["100개"], "원래 목표는 100개였습니다."],
  ["원래 목표는 {a}였습니다.", ["30명"], "원래 목표는 30명이었습니다."],
  ["그때 {a}이었습니다.", ["바쁜 때"], "그때 바쁜 때였습니다."],
  ["{a}이라서 일하고 싶습니다.", ["혼자"], "혼자라서 일하고 싶습니다."],
  ["저는 {a}이지만 자신 있습니다.", ["60대"], "저는 60대지만 자신 있습니다."],
  ["{a}을 맡았습니다.", ["10"], "10을 맡았습니다."],
  ["{a}을 맡았습니다.", ["3"], "3을 맡았습니다."],
  ["{a}을 맡았습니다.", ["2"], "2를 맡았습니다."],
  // duplicates at the seam
  ["저는 {a}을 했습니다.", ["저는 운전"], "저는 운전을 했습니다."],
  ["{a}에서 일했습니다.", ["식당에서"], "식당에서 일했습니다."],
  ["{a}을 했습니다.", ["작업을"], "작업을 했습니다."],
  ["그 밖에 {a}가 있습니다.", ["운전면허증이"], "그 밖에 운전면허증이 있습니다."],
  ["{a}이 모자랐습니다.", ["돈이"], "돈이 모자랐습니다."],
  ["{a}이 모자랐습니다.", ["시간이"], "시간이 모자랐습니다."],
  ["{a}가 도와줬습니다.", ["제가"], "제가 도와줬습니다."],
  ["{a}과 함께 했습니다.", ["친구와"], "친구와 함께 했습니다."],
  ["{a}으로 바꿨습니다.", ["새 방법으로"], "새 방법으로 바꿨습니다."],
  ["{a} 동안 일했습니다.", ["10년 동안"], "10년 동안 일했습니다."],
  ["제 장점은 {a}입니다.", ["성실함입니다"], "제 장점은 성실함입니다."],
  ["{a}에 신경을 썼습니다.", ["안전에"], "안전에 신경을 썼습니다."],
  // words that only look like they end in a particle
  ["{a}이 있었습니다.", ["고양이"], "고양이가 있었습니다."],
  ["{a}이 있었습니다.", ["아이"], "아이가 있었습니다."],
  ["{a}이 좋았습니다.", ["결과"], "결과가 좋았습니다."],
  // template from line ~453, several blanks
  [
    "저는 {가게}에서 {몇 년} 동안 {무슨 일}을 했습니다.",
    ["저는 식당에서", "5년 동안", "주방 일을"],
    "저는 식당에서 5년 동안 주방 일을 했습니다.",
  ],
  ["저는 {나이나 상황}이지만 {자신 있는 점}만큼은 자신 있습니다.", ["", "성실함"], "저는 [  ]이지만 성실함만큼은 자신 있습니다."],
];

let fail = 0;
for (const [tpl, values, want] of cases) {
  const got = fill(tpl, ...values);
  const ok = got === want;
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${JSON.stringify(values)} → ${got}${ok ? "" : `   (expected: ${want})`}`);
}
for (const [t, want] of [["사과", "none"], ["서울", "rieul"], ["밥", "other"], ["7", "rieul"], ["(김씨)", "none"], ["abc", null]]) {
  const got = finalSound(t);
  if (got !== want) fail++;
  console.log(`${got === want ? "ok  " : "FAIL"}  finalSound(${t}) = ${got}`);
}
console.log(fail ? `\n${fail} failed` : `\nall ${cases.length + 6} passed`);
process.exit(fail ? 1 : 0);
