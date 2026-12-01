
const { useEffect, useMemo, useRef, useState, useSyncExternalStore } = React;

/* ──────────────────────────────────────────────────────────────
   ResumeCoach — one-question-per-screen résumé interview for older /
   first-time job seekers (used on /resume).

   • Branching: the work-history answer picks the experience path
     (worked → job questions; never worked → home/care/volunteer questions),
     and the hardship question is skipped if the learner opts out.
   • Probes: each open question carries 2–3 follow-ups, each aimed at one
     missing ingredient (concrete actions, numbers, a result / reaction).
     After every answer the coach re-reads everything said so far for that
     question and asks only the probes whose ingredient is still missing —
     a one-line answer gets dug into from several sides, a rich one moves on.
   • Writing helpers instead of one-line examples (which just invite one-line
     answers): "common reason" chips on strengths / weaknesses / motivation
     (tap 성실함 → a plain spoken sentence is inserted; tap again removes it),
     and 1–3 multi-sentence fill-in-the-blank templates per screen, each
     blank its own small input so nobody has to edit inside a long text.
   • Output: a raw draft in the learner's own words, a list of thin sections
     to go back and fill, and a copyable prompt that tells ChatGPT/Claude/Gemini to
     ask its OWN follow-ups first when the material is thin, then fix
     spelling/structure without polishing away the voice or inventing facts.
   • 다듬기만 하기: a collapsible shortcut above the interview for people who
     already wrote a cover letter — copy a polish-only prompt (optionally with
     their letter appended) and open ChatGPT / Claude / Gemini.
   • 경험 이야기: 12 competency-interview topics (STAR, plain-language) the
     learner can pick 1–2 of; see STORIES.
   • Answers persist in localStorage (best-effort) so a refresh loses nothing,
     and — with the learner's consent — are backed up to Supabase as
     insert-only snapshots keyed by an HMAC of the name (see supabase/).
   ────────────────────────────────────────────────────────────── */

type Answers = Record<string, string | string[]>;

/** Tappable "common reason" chip: label on the chip, sentence it inserts. */
type Chip = { label: string; text: string };

/** Helpers shown on any open-text screen. Templates use {hint} for blanks. */
type Helpers = {
  help?: string;
  chips?: Chip[];
  templates?: string[];
};

type Probe = Helpers & {
  title: string;
  /** Is this ingredient still missing from everything said so far? */
  need: (all: string) => boolean;
};

type Question = Helpers & {
  id: string;
  section: string;
  title: string;
  kind: "text" | "short" | "choice" | "multi";
  options?: string[];
  optional?: boolean;
  placeholder?: string;
  /** "choice" only: an optional free-text box (saved under DKEY(id)) next to the options. */
  detail?: string;
  /** "multi" only: at most this many options can be ticked. */
  max?: number;
  show?: (a: Answers) => boolean;
  probes?: Probe[];
};

const str = (v: Answers[string] | undefined) =>
  Array.isArray(v) ? v.join(", ") : (v ?? "").trim();

/** Name of the training course, used in help text. Change it per class. */
const TRAINING = "직업훈련";

/* — answer checks (deliberately forgiving; they only decide whether to ask more) — */
const len = (t: string) => t.replace(/\s/g, "").length;
/** A real quantity: digits/한글 numbers with a unit, a duration in years, or a
    year range. A bare "년" ("작년", "몇 년", "2015년") is not a number fact. */
const hasNumber = (t: string) =>
  /\d+\s?(명|분|개월|달|주일?|건|개|%|퍼센트|시간|곳|군데|번|회|가지|살|원|만\s?원|천\s?원|kg|킬로|장|권|박스|상자|대|인분|그릇|평|가구)/.test(t) ||
  /(^|[^\d])\d{1,2}\s?(년|해)/.test(t) ||
  /\d+\s?일\s?(동안|만에|간)/.test(t) ||
  /(\d{2,4})\s?년?\s?(부터|~|-|에서)\s?(\d{2,4}\s?년|지금|현재|올해)/.test(t) ||
  /(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|서른|마흔|쉰|[이삼사오육칠팔구]?십|백|천)\s?(번|명|달|해|년|개월|가지|시간|살|개|군데|곳|건|주)/.test(t) ||
  /(매일|매주|매달|하루에|일주일에|한 달에|한달에)/.test(t);
/** Concrete things the learner did — a bare "했/하고/해요" doesn't count. */
const hasAction = (t: string) =>
  /(맡|만들|챙기|챙겼|정리|가르|도와|도왔|돕|배웠|관리|준비|계산|운전|요리|청소|돌봤|돌보|상담|안내|팔았|팔고|팔아|판매|기록|적었|썼|포장|옮기|옮겼|날랐|나르|접수|응대|확인|점검|입력|작성|배달|설거지|손질|수리|고쳤|고치|바꿨|바꾸|나눠|모았|조립|검사|주문|발송|설명|연습|찾아봤|물어봤|그렸|꾸몄|키웠|가꿨)/.test(t) ||
  /[가-힣]{2,}(을|를)\s?(했|하고|해서|합니다|해요|하며|하면서)/.test(t);
const hasResult = (t: string) =>
  /(덕분|그래서|결과|칭찬|고맙|고마워|끝냈|늘었|줄었|좋아(졌|했|하셨|해 주)|인정|믿|맡기|부탁|찾아(와|오)|상을 받|상 받|상장|표창|뿌듯|다시 (부탁|찾|불러|맡))/.test(t);
const hasMoment = (t: string) => /(때|적이|적에|날|당시|처음|한번은|한 번은|작년|예전|년)/.test(t);
const isLazy = (t: string) =>
  len(t) < 15 || /^(없|몰라|모르|그냥|글쎄|딱히|별로|잘 모)/.test(t.trim());

/** Below this many characters (spaces excluded) a section counts as thin. */
const THIN = 40;

const WORKED = ["회사·가게·공장 등에서 일해 봤어요", "아르바이트나 짧은 일을 해 봤어요"];
const NEVER = "돈 받고 일해 본 적은 거의 없어요";

const STRENGTH_CHIPS: Chip[] = [
  { label: "성실함", text: "맡은 일은 빠지지 않고 성실하게 해요." },
  { label: "꼼꼼함", text: "작은 것도 꼼꼼하게 챙기는 편이에요." },
  { label: "책임감", text: "한번 맡은 일은 끝까지 책임지고 해요." },
  { label: "시간 약속", text: "시간 약속은 꼭 지켜요." },
  { label: "친절함", text: "사람들한테 친절하다는 말을 자주 들어요." },
  { label: "끈기", text: "어려워도 쉽게 포기하지 않아요." },
  { label: "부지런함", text: "아침 일찍 일어나고 부지런한 편이에요." },
  { label: "배우려는 마음", text: "모르는 건 끝까지 물어보고 배우려고 해요." },
  { label: "차분함", text: "급한 일이 생겨도 차분하게 처리하는 편이에요." },
  { label: "남을 잘 도움", text: "어려운 사람을 보면 먼저 도와주는 편이에요." },
  { label: "정리정돈", text: "물건이나 서류를 깔끔하게 정리하는 걸 잘해요." },
  { label: "손재주", text: "손으로 하는 일은 금방 익혀요." },
];

const WEAKNESS_CHIPS: Chip[] = [
  { label: "예민함", text: "작은 일에도 신경을 많이 쓰는 편이에요." },
  { label: "느림", text: "꼼꼼하게 하다 보니 속도가 좀 느려요." },
  { label: "걱정이 많음", text: "걱정이 많아서 여러 번 확인하는 편이에요." },
  { label: "낯가림", text: "처음 보는 사람한테는 말을 잘 못 꺼내요." },
  { label: "기계가 어려움", text: "처음 보는 기계나 프로그램은 겁이 나요." },
  { label: "급한 성격", text: "성격이 급해서 서두를 때가 있어요." },
  { label: "거절을 못 함", text: "부탁을 받으면 거절을 잘 못해요." },
  { label: "고집", text: "내 방식대로 하려는 고집이 좀 있어요." },
  { label: "체력", text: "오래 서 있거나 무거운 걸 드는 일은 힘들어요." },
  { label: "깜빡함", text: "요즘은 들은 걸 깜빡할 때가 있어요." },
];

const MOTIVE_CHIPS: Chip[] = [
  { label: "생활비", text: "생활비에 보탬이 되고 싶어요." },
  { label: "사람 만나기", text: "사람들을 만나고 어울리고 싶어요." },
  { label: "배운 것 써 보기", text: "훈련에서 배운 걸 실제로 써 보고 싶어요." },
  { label: "규칙적인 생활", text: "규칙적으로 생활하면서 건강도 챙기고 싶어요." },
  { label: "가족에게 힘", text: "가족에게 짐이 아니라 힘이 되고 싶어요." },
  { label: "아직 할 수 있다", text: "아직 충분히 일할 수 있다는 걸 보여 주고 싶어요." },
  { label: "남에게 도움", text: "제 경험으로 다른 사람에게 도움이 되고 싶어요." },
  { label: "내 일 갖기", text: "제 이름으로 하는 일을 갖고 싶어요." },
];

/** The learner's own words: chip sentences removed, so tapping chips alone
    doesn't count toward length / THIN or satisfy a probe. */
const CHIP_TEXTS = [...STRENGTH_CHIPS, ...WEAKNESS_CHIPS, ...MOTIVE_CHIPS].map((c) => c.text);
const ownWords = (t: string) =>
  CHIP_TEXTS.reduce((s, c) => s.split(c).join(" "), t).replace(/\s+/g, " ").trim();

/** Mark pre-made chip sentences so the AI can tell them from the learner's own words
    (chips are identical for everyone, so they must not dominate the writing). */
const markChips = (t: string) =>
  CHIP_TEXTS.reduce((s, c) => s.split(c).join(`〔고른 문장: ${c}〕`), t);

const GOAL_OPTIONS = ["사무 보조", "미술·디자인", "매장·서비스", "생산·포장", "돌봄", "아직 모르겠어요"];

/* ── "경험 이야기": competency-based (STAR) interview topics ───────
   Adapted from the standard Korean competency-interview set (문제 해결,
   협업·갈등, 실패 극복·원칙, 주도성·몰입, 가치관) into plain language
   for learners with little formal work history. Each picked topic is
   one main question + three probes in STAR order — 상황(S/T) → 내가 한 일(A)
   → 결과와 배운 점(R) — each asked only while that part is missing.
   "왜 당사인가" is left out on purpose: this is a JD-less résumé. */

type StoryStep = { title: string; help?: string; templates: string[] };
type Story = {
  key: string;
  label: string;
  title: string;
  help: string;
  templates: string[];
  s: StoryStep;
  a: StoryStep;
  r: StoryStep & { need?: (t: string) => boolean };
};

const STORIES: Story[] = [
  {
    key: "improve",
    label: "하던 방식을 더 좋게 바꿔 본 경험",
    title: "하던 방식이 불편해서, 내 나름대로 더 좋은 방법을 찾아낸 적이 있나요?",
    help: "가게, 집안일, 모임 어디서든 괜찮아요. 순서를 바꾸거나 정리 방법을 바꾼 것도 좋아요.",
    templates: [
      "{어디서} {무슨 일}을 할 때, 원래는 {원래 하던 방식}으로 했습니다. 그런데 {불편했던 점}이 불편해서 제가 {바꾼 방법}으로 바꿨습니다.",
    ],
    s: {
      title: "원래 방식은 무엇이 문제였나요? 그걸 어떻게 알게 됐나요?",
      templates: ["원래 방식대로 하면 {생기던 문제}가 생겼습니다. {알게 된 계기} 때 그걸 알게 됐습니다."],
    },
    a: {
      title: "바꾸려고 어떤 방법들을 생각해 봤고, 실제로 어떻게 했나요?",
      templates: [
        "처음에는 {생각해 본 방법}도 생각했지만, 결국 {고른 방법}을 골랐습니다. 먼저 {첫 번째로 한 일}을 하고, 그다음 {두 번째로 한 일}을 했습니다.",
      ],
    },
    r: {
      title: "바꾸고 나서 무엇이 얼마나 나아졌나요? 배운 점은요?",
      help: "\"30분 빨라졌다\", \"실수가 절반으로 줄었다\"처럼 숫자로 말하면 더 좋아요.",
      templates: ["바꾸고 나서 {나아진 점}이 {얼마나} 나아졌습니다. 이 일로 {배운 점}을 배웠습니다."],
    },
  },
  {
    key: "scarce",
    label: "돈·시간·사람이 모자랐는데도 해낸 경험",
    title: "돈이나 시간, 일손이 모자랐는데도 결국 해낸 일이 있나요?",
    help: "적은 생활비로 살림을 꾸린 일, 일손이 모자란 날 가게를 꾸린 일도 좋아요.",
    templates: [
      "{언제} {무슨 일}을 해야 했는데, {모자랐던 것}이 모자랐습니다. 그래도 {어떻게} 해서 끝까지 해냈습니다.",
    ],
    s: {
      title: "무엇이 얼마나 모자랐나요? 꼭 해내야 했던 일은 무엇이었나요?",
      templates: ["{모자랐던 것}이 {얼마나} 모자랐습니다. 그런데 {꼭 해야 했던 일}은 꼭 해내야 했습니다."],
    },
    a: {
      title: "모자란 걸 메우려고 어떤 꾀를 내거나 누구에게 부탁했나요?",
      templates: ["그래서 저는 {낸 꾀나 방법}을 했습니다. {누구}에게 {부탁한 것}을 부탁하기도 했습니다."],
    },
    r: {
      title: "그 덕분에 어떻게 됐나요? 숫자로 말할 수 있으면 더 좋아요.",
      templates: ["그 덕분에 {결과}. {아낀 돈이나 시간}만큼 아낄 수 있었습니다."],
    },
  },
  {
    key: "learn",
    label: "처음 해 보는 걸 빨리 배운 경험",
    title: "처음 해 보는 걸 짧은 시간에 배워서 써먹은 적이 있나요?",
    help: `이번 ${TRAINING}, 스마트폰, 새 기계, 새로 맡은 일 모두 좋아요.`,
    templates: [
      "{언제} {처음 배운 것}을 배워야 했습니다. {며칠이나 몇 주} 만에 익혀서 {어디에} 써먹었습니다.",
    ],
    s: {
      title: "왜 그걸 급하게 배워야 했나요?",
      templates: ["{배워야 했던 이유} 때문에 {언제까지} 꼭 익혀야 했습니다."],
    },
    a: {
      title: "빨리 익히려고 쓴 나만의 방법이 있었나요?",
      help: "수첩에 적기, 유튜브 보기, 물어보기, 매일 연습하기 같은 것들이요.",
      templates: ["저는 {나만의 방법}으로 배웠습니다. 매일 {얼마나} 연습했고, 모르는 건 {누구}에게 물어봤습니다."],
    },
    r: {
      title: "배운 걸 써서 무엇을 해냈나요? 그 뒤로 달라진 습관은요?",
      templates: ["배운 걸로 {해낸 일}을 해냈습니다. 그 뒤로는 새로운 걸 배울 때도 {달라진 습관}을 합니다."],
    },
  },
  {
    key: "conflict",
    label: "생각이 다른 사람과 잘 풀어낸 경험",
    title: "생각이나 일하는 방식이 달라서 부딪혔던 사람과 잘 풀어낸 적이 있나요?",
    help: "직장 동료, 다른 부서 사람, 가족, 모임 사람 누구든 괜찮아요.",
    templates: ["{어디서} {누구}와 {무슨 일} 때문에 생각이 달라서 부딪힌 적이 있습니다."],
    s: {
      title: "왜 생각이 달랐나요? 서로 원하는 게 무엇이었나요?",
      templates: ["저는 {내 생각}이라고 생각했고, 상대는 {상대 생각}이라고 생각했습니다."],
    },
    a: {
      title: "풀려고 내가 먼저 어떤 말을 꺼냈나요? 어떻게 서로 맞췄나요?",
      templates: [
        "제가 먼저 \"{먼저 꺼낸 말}\"이라고 말을 꺼냈습니다. 그리고 {서로 맞춘 방법}으로 의견을 맞췄습니다.",
      ],
    },
    r: {
      title: "그 뒤로 관계나 일은 어떻게 됐나요? 배운 점은요?",
      templates: ["그 뒤로 {달라진 점}. 이 일로 {배운 점}을 배웠습니다."],
    },
  },
  {
    key: "persuade",
    label: "반대하던 사람을 설득한 경험",
    title: "내 의견에 반대하던 사람의 마음을 돌린 적이 있나요?",
    help: "사장님, 손님, 가족, 이웃 누구든 괜찮아요.",
    templates: ["{누구}에게 {내 제안}을 했는데, 처음에는 {반대한 이유} 때문에 반대했습니다."],
    s: {
      title: "상대는 왜 반대했나요? 무엇을 걱정했나요?",
      templates: ["상대는 {걱정한 점}을 걱정했습니다."],
    },
    a: {
      title: "마음을 돌리려고 무엇을 보여 주거나 어떻게 말했나요?",
      templates: ["그래서 {보여 준 것이나 준비한 말}을 준비해서 {어떻게} 설명했습니다."],
    },
    r: {
      title: "상대의 반응은 어떻게 달라졌고, 결과는 어땠나요?",
      templates: ["결국 상대는 \"{상대가 한 말}\"이라고 했고, {결과}."],
    },
  },
  {
    key: "failure",
    label: "실수했지만 잘 수습한 경험",
    title: "실수하거나 일이 잘못됐던 적이 있나요? 그걸 어떻게 수습했나요?",
    help: "누구나 실수합니다. 그 뒤에 무엇을 했는지가 더 중요해요.",
    templates: ["{언제} {무슨 일}을 하다가 {실수나 잘못된 일}이 있었습니다."],
    s: {
      title: "원래는 무엇을 하려고 했고, 왜 잘못됐나요?",
      templates: ["원래는 {하려던 것}을 하려고 했는데, {잘못된 이유} 때문에 잘못됐습니다."],
    },
    a: {
      title: "잘못을 바로잡고, 다시 안 그러려고 무엇을 했나요?",
      templates: ["저는 먼저 {수습한 일}을 했습니다. 다시는 그러지 않으려고 {바꾼 습관이나 방법}을 하고 있습니다."],
    },
    r: {
      title: "그 일로 배운 것과, 그 뒤로 달라진 점은요?",
      templates: ["그 일로 {배운 점}을 배웠습니다. 그 뒤로는 비슷한 일이 생기면 {달라진 행동}을 합니다."],
    },
  },
  {
    key: "honest",
    label: "손해를 보더라도 바르게 한 경험",
    title: "손해를 보더라도 바르게, 원칙대로 한 적이 있나요?",
    help: "거스름돈을 더 받았을 때 돌려준 일, 남들이 대충 할 때 규칙을 지킨 일도 좋아요.",
    templates: ["{언제} {어떤 상황}이 있었습니다. 다들 {편한 방법}으로 했지만, 저는 {지킨 원칙}을 지켰습니다."],
    s: {
      title: "그때 바르게 하면 어떤 손해나 곤란함이 있었나요?",
      templates: ["원칙대로 하면 {손해나 곤란한 점}이 있었습니다."],
    },
    a: {
      title: "그래도 원칙을 지키려고 무엇을 했나요?",
      templates: ["그래도 저는 {한 일}을 했습니다. 주변에서 \"{들은 말}\"이라고 해도 {어떻게} 했습니다."],
    },
    r: {
      title: "그 선택이 나중에 어떤 결과를 가져왔나요?",
      templates: ["그 뒤로 {누가 (예: 사장님이)} 저를 더 믿게 되었고, {결과}."],
    },
  },
  {
    key: "customer",
    label: "까다로운 손님·사람을 잘 응대한 경험",
    title: "화가 났거나 까다로운 손님·사람을 상대해서 잘 풀어 준 적이 있나요?",
    help: "가게 손님, 민원, 이웃, 가족 누구든 괜찮아요.",
    templates: ["{어디서} {어떤 사람}이 {무슨 일} 때문에 크게 화가 난 적이 있습니다."],
    s: {
      title: "그 사람은 왜 화가 났나요? 그때 상황은 어땠나요?",
      templates: ["그분은 {화가 난 이유} 때문에 화가 났습니다. 그때 {주변 상황}이었습니다."],
    },
    a: {
      title: "그때 내가 판단해서 해 드린 것은 무엇이었나요?",
      templates: ["저는 먼저 {처음 한 말이나 행동}을 했고, {해 드린 것}을 해 드렸습니다."],
    },
    r: {
      title: "그분 반응은 어떻게 바뀌었나요?",
      templates: ["그분은 {바뀐 반응}. 나중에 {결과 (예: 단골이 되셨다)}."],
    },
  },
  {
    key: "lead",
    label: "내가 먼저 나서서 이끈 경험",
    title: "아무도 나서지 않을 때, 내가 먼저 나서서 일을 이끈 적이 있나요?",
    help: "모임 총무, 행사 준비, 동네 일, 직장 일 모두 좋아요.",
    templates: ["{어디서} {무슨 일}이 있었는데, 아무도 나서지 않아서 제가 먼저 {한 일}을 했습니다."],
    s: {
      title: "왜 내가 나서야겠다고 생각했나요?",
      templates: ["\"{든 생각}\"이라는 생각이 들어서 제가 나섰습니다."],
    },
    a: {
      title: "사람들에게 일을 어떻게 나눠 주고, 나는 무엇을 먼저 했나요?",
      templates: ["저는 {사람들에게 맡긴 일}을 나눠 맡기고, 저는 {내가 먼저 한 일}을 했습니다."],
    },
    r: {
      title: "그래서 어떻게 됐나요? 숫자로 말할 수 있으면 더 좋아요.",
      templates: ["그 결과 {결과}. 모두 {몇 명이 며칠 만에 등 숫자}."],
    },
  },
  {
    key: "goal",
    label: "목표보다 더 해내서 뿌듯했던 경험",
    title: "목표보다 더 많이, 더 잘 해내서 뿌듯했던 일이 있나요?",
    help: "장사 매출, 저축, 운동, 공부, 봉사 시간 등 무엇이든 좋아요.",
    templates: ["{언제} {무슨 목표}를 세웠는데, {결과}만큼 해냈습니다."],
    s: {
      title: "원래 목표는 얼마였고, 무엇이 어려웠나요?",
      templates: ["원래 목표는 {목표 숫자}였습니다. 그런데 {어려웠던 점}이 어려웠습니다."],
    },
    a: {
      title: "목표를 넘기려고 남들과 다르게 한 노력은 무엇인가요?",
      templates: ["저는 {남다르게 한 노력}을 했습니다. 매일 {얼마나} 했습니다."],
    },
    r: {
      title: "결과를 숫자로 말하면 어느 정도였나요?",
      templates: ["결과는 {숫자 (예: 목표의 두 배, 석 달 앞당김)}였습니다. 이 일로 {배운 점}을 배웠습니다."],
    },
  },
  {
    key: "flow",
    label: "시간 가는 줄 모르고 빠져들었던 일",
    title: "시간 가는 줄 모르고 푹 빠져서 했던 일이 있나요?",
    help: "일, 취미, 봉사, 요리, 텃밭 무엇이든 좋아요. 그때의 내가 가장 나다운 모습일 수 있어요.",
    templates: ["저는 {무슨 일}을 할 때 시간 가는 줄 모릅니다. {언제} {어디서} 했던 {그 일}이 특히 기억에 남습니다."],
    s: {
      title: "왜 그렇게 빠져들었을까요?",
      templates: ["{빠져든 이유} 그 일이 즐거웠습니다."],
    },
    a: {
      title: "그때 나는 어떤 식으로 했나요? 내가 특히 잘한 건 무엇이었나요?",
      templates: ["그때 저는 {한 방식}으로 했고, 특히 {잘한 점}을 잘했습니다."],
    },
    r: {
      title: "그 장점을 앞으로 일할 때 어떻게 살릴 수 있을까요?",
      templates: ["이 장점을 살려서 일할 때도 {살릴 방법}을 하고 싶습니다."],
      need: (t) => !/(일할|일터|직장|살려|살릴)/.test(t),
    },
  },
  {
    key: "values",
    label: "지금의 나를 만든 사람이나 일",
    title: "지금의 나를 만든 사람이나 일이 있나요? 그래서 생긴 나만의 신조는요?",
    help: "부모님 말씀, 은사님, 어려웠던 시절, 신앙 등 무엇이든 좋아요.",
    templates: ["제게 가장 큰 영향을 준 것은 {사람이나 일}입니다. 그 뒤로 \"{나의 신조}\"를 마음에 품고 살아왔습니다."],
    s: {
      title: "그 일 전과 후, 내 생각이 어떻게 달라졌나요?",
      templates: ["그전에는 {예전 생각}이었는데, 그 뒤로는 {바뀐 생각}이 되었습니다."],
    },
    a: {
      title: "그 신조대로 행동했던 일이 있나요?",
      templates: ["{언제} {어떤 상황}에서도 저는 그 신조대로 {한 일}을 했습니다."],
    },
    r: {
      title: "그 신조가 일할 때는 어떻게 도움이 될까요?",
      templates: ["일할 때도 이 신조 덕분에 {도움이 되는 점}."],
      need: (t) => !/(일할|일터|직장|도움)/.test(t),
    },
  },
];

const picked = (a: Answers) => (Array.isArray(a.stories) ? a.stories : []);

const STORY_QUESTIONS: Question[] = [
  {
    id: "stories",
    section: "경험 이야기",
    title: "아래 중에서 떠오르는 경험이 있는 것을 1~2개 골라 주세요.",
    help: "딱 1개만 골라도 충분해요. 면접에서 자주 묻는 질문들입니다. 고른 것마다 그때 상황, 내가 한 일, 결과를 차례로 여쭤볼게요. 떠오르는 게 없으면 건너뛰어도 됩니다.",
    kind: "multi",
    options: STORIES.map((s) => s.label),
    max: 2,
    optional: true,
  },
  ...STORIES.map<Question>((s) => ({
    id: `story_${s.key}`,
    section: "경험 이야기",
    title: s.title,
    help: s.help,
    kind: "text",
    optional: true,
    templates: s.templates,
    show: (a) => picked(a).includes(s.label),
    probes: [
      { ...s.s, need: (t) => len(t) < 50 || !hasMoment(t) },
      { ...s.a, need: (t) => len(t) < 90 || !hasAction(t) },
      {
        ...s.r,
        need: s.r.need ?? ((t) => !hasResult(t) && !/(배웠|깨달|알게)/.test(t)),
      },
    ],
  })),
];

const QUESTIONS: Question[] = [
  {
    id: "age",
    section: "기본 정보",
    title: "나이대가 어떻게 되세요?",
    help: "말투와 표현을 나이에 맞게 고르는 데만 씁니다.",
    kind: "choice",
    options: ["20대", "30대", "40대", "50대", "60대", "70대 이상"],
  },
  {
    id: "goal",
    section: "기본 정보",
    title: "해 보고 싶은 일에 가까운 걸 골라 주세요. 몰라도 괜찮아요.",
    help: "하나만 고르면 됩니다. 딱 맞는 게 없으면 \"아직 모르겠어요\"를 고르거나 아래에 직접 적어도 돼요.",
    kind: "choice",
    options: GOAL_OPTIONS,
    detail: "예: 컴퓨터로 하는 사무 보조 일",
  },
  {
    id: "workType",
    section: "경험",
    title: "지금까지 일해 본 경험이 있으세요?",
    kind: "choice",
    options: [...WORKED, NEVER],
  },
  {
    id: "job",
    section: "경험",
    title: "가장 오래 했던 일을 이야기해 주세요.",
    help: "어디서, 몇 년 동안, 어떤 일을 했는지 적어 주세요. 여러 개면 줄을 바꿔서 적어도 됩니다.",
    kind: "text",
    templates: [
      "저는 {가게·회사 이름이나 종류}에서 {몇 년} 동안 {무슨 일}을 했습니다. 그곳에서 주로 {맡은 일}을 맡았습니다.",
      "제가 가장 오래 한 일은 {일 이름}입니다. {언제부터 언제까지} 일했고, {몇 명}과 함께 {무슨 일}을 했습니다.",
    ],
    show: (a) => WORKED.includes(str(a.workType)),
    probes: [
      {
        title: "출근하던 날을 떠올려 보세요. 하루 동안 주로 무슨 일을 했나요?",
        help: "아침에 가서 처음 한 일, 가장 많이 한 일, 퇴근 전에 한 일을 차례로 적어 보세요.",
        templates: [
          "출근하면 먼저 {아침에 한 일}을 했습니다. 낮에는 주로 {가장 많이 한 일}을 했고, 퇴근 전에는 {마무리로 한 일}을 했습니다.",
          "제 일 중에서 가장 중요한 것은 {중요한 일}이었습니다. 이 일을 할 때는 {조심한 점}에 특히 신경을 썼습니다.",
        ],
        need: (t) => len(t) < THIN || !hasAction(t),
      },
      {
        title: "숫자로 말해 볼까요?",
        help: "몇 년 일했는지, 하루에 손님이나 물건을 얼마나 다뤘는지, 몇 명과 함께 일했는지 대충이라도 괜찮아요.",
        templates: [
          "모두 {몇 년} 동안 일했고, 하루에 {손님·물건·서류} {몇 명·몇 개} 정도를 맡았습니다.",
          "{몇 명}이 함께 일했고, 저는 그중에서 {내 역할}을 맡았습니다.",
        ],
        need: (t) => !hasNumber(t),
      },
      {
        title: "그 일에서 칭찬받았거나 \"이건 내가 잘했다\" 싶었던 일이 있으세요?",
        help: "사장님·손님·동료가 했던 말, 맡게 된 일, 실수를 줄인 일 무엇이든 좋아요.",
        templates: [
          "{누가 (예: 사장님이)} 저에게 \"{들었던 말}\"이라고 말해 준 적이 있습니다. {어떤 일}을 잘 해냈기 때문입니다.",
          "제가 {맡은 일}을 맡고 나서 {좋아진 점}이 좋아졌습니다. 그래서 {그 뒤에 맡게 된 일}도 맡게 되었습니다.",
        ],
        need: (t) => !hasResult(t),
      },
    ],
  },
  {
    id: "life",
    section: "경험",
    title: "일 대신 꾸준히 해 온 것이 있으세요?",
    help: "집안 살림, 가족 돌보기, 봉사, 교회나 동네 모임, 취미, 공부 모두 경험입니다.",
    kind: "text",
    templates: [
      "저는 {몇 년} 동안 {살림·가족 돌봄·봉사 등}을 해 왔습니다. 그동안 {내가 챙긴 일}을 제가 맡아서 했습니다.",
      "돈 받는 일은 하지 않았지만 {꾸준히 한 일}을 {몇 년}째 하고 있습니다. {매일·일주일에 몇 번} {어디서} 했습니다.",
    ],
    show: (a) => str(a.workType) === NEVER,
    probes: [
      {
        title: "그 일을 하면서 구체적으로 무엇을 챙기고 맡았나요?",
        help: "돈 관리, 일정 챙기기, 사람 돌보기, 준비하고 정리하기처럼 내가 책임졌던 것을 적어 주세요.",
        templates: [
          "제가 챙긴 일은 {첫 번째 일}, {두 번째 일}, {세 번째 일}입니다. 특히 {가장 신경 쓴 일}은 빠뜨린 적이 거의 없습니다.",
          "제가 없으면 {곤란해지는 일}이 잘 안 돌아갔습니다. 그래서 {내가 쓴 방법}으로 꼼꼼히 챙겼습니다.",
        ],
        need: (t) => len(t) < THIN || !hasAction(t),
      },
      {
        title: "숫자로 말해 볼까요?",
        help: "몇 년 동안, 몇 명을, 한 달에 얼마로, 일주일에 몇 번 했는지 대충이라도 괜찮아요.",
        templates: [
          "{몇 년} 동안 {몇 명}을 챙겼고, 한 달에 {금액이나 횟수} 정도를 관리했습니다.",
          "{일주일에 몇 번} {무슨 일}을 했고, 지금까지 {몇 년}째 이어 오고 있습니다.",
        ],
        need: (t) => !hasNumber(t),
      },
      {
        title: "그 경험 덕분에 생긴 능력이 일터에서는 어떻게 쓰일까요?",
        help: "예를 들어 가계부 → 숫자 꼼꼼히 보기, 가족 돌봄 → 사람 챙기기, 봉사 → 여럿이 함께 일하기.",
        templates: [
          "{그 경험} 덕분에 {생긴 능력}이 생겼습니다. 일터에서도 {어떤 일}을 할 때 도움이 될 것 같습니다.",
        ],
        need: (t) => !/(일할|일터|회사|직장|도움|쓸 수|덕분)/.test(t),
      },
    ],
  },
  {
    id: "edu",
    section: "배운 것",
    title: "배운 것이나 자격증이 있으면 적어 주세요.",
    help: `지금 듣고 있는 ${TRAINING}도 꼭 적어 주세요. 학교, 학원, 자격증, 혼자 배운 것 모두 좋아요.`,
    kind: "text",
    placeholder: `예: 2026년 ${TRAINING} 수강 중, 운전면허 1종 보통`,
    templates: [
      "지금 {훈련 이름}을 듣고 있습니다. 여기서 {배운 것}을 배웠습니다. 그 밖에 {자격증이나 학교}가 있습니다.",
    ],
    probes: [
      {
        title: "이번 훈련에서 실제로 해 본 것을 적어 주세요.",
        help: "처음 해 본 것도 좋아요. 무엇을 만들었거나 써 봤는지가 이력서에서 힘이 됩니다.",
        templates: [
          "훈련에서 처음으로 {해 본 것}을 해 봤습니다. {만든 것}을 직접 만들어 봤습니다.",
          "처음에는 {어려웠던 점}이 어려웠지만, {며칠·몇 번} 연습해서 지금은 {할 수 있게 된 것}을 할 수 있습니다.",
        ],
        need: (t) => !/(만들|해 봤|해봤|써 봤|써봤|배웠|작성|연습)/.test(t),
      },
    ],
  },
  {
    id: "digital",
    section: "배운 것",
    title: "컴퓨터나 스마트폰으로 할 수 있는 것을 모두 골라 주세요.",
    kind: "multi",
    options: [
      "카카오톡·문자 보내기",
      "인터넷 검색",
      "유튜브 보기·찾기",
      "사진 찍어 보내기",
      "한글·워드 문서 작성",
      "엑셀 표 만들기",
      "이메일 보내기",
      "ChatGPT 같은 AI 써 보기",
      "키오스크·무인 주문",
      "인터넷 뱅킹·온라인 쇼핑",
    ],
    optional: true,
  },
  {
    id: "strength",
    section: "나에 대해",
    title: "나의 장점은 무엇인가요?",
    help: "주변 사람들이 자주 하는 칭찬을 떠올려 보세요. 아래에서 골라도 되고, 직접 써도 됩니다.",
    kind: "text",
    chips: STRENGTH_CHIPS,
    templates: [
      "주변 사람들은 저에게 \"{자주 듣는 칭찬}\"이라고 말합니다. 저도 제가 {내 장점} 편이라고 생각합니다.",
      "제 장점은 {장점}입니다. {누가 (예: 이웃들이)} 저한테 {어떤 일}을 자주 맡기는 것도 그 때문인 것 같습니다.",
    ],
    probes: [
      {
        title: "그 장점이 드러났던 일을 딱 하나만 떠올려 보세요. 언제, 무슨 일이었나요?",
        help: "\"작년 김장 때\", \"동창회 준비할 때\"처럼 그때를 먼저 적고, 내가 한 일을 이어서 적어 주세요.",
        templates: [
          "{언제} {어떤 일}이 있었습니다. 그때 저는 {내가 한 일}을 했습니다.",
          "한번은 {어떤 상황}에서 다들 {어려워한 점}을 어려워했는데, 제가 {내가 한 일}을 해서 해결했습니다.",
        ],
        need: (t) => len(t) < THIN || !hasMoment(t) || !hasAction(t),
      },
      {
        title: "그래서 어떻게 됐나요? 주변 반응은 어땠나요?",
        help: "결과나 사람들이 했던 말을 적으면 이야기가 완성됩니다.",
        templates: [
          "그 덕분에 {결과}가 되었고, {누가 (예: 가족들이)} \"{들은 말}\"이라고 말해 주었습니다.",
        ],
        need: (t) => !hasResult(t),
      },
    ],
  },
  {
    id: "weakness",
    section: "나에 대해",
    title: "고치고 싶은 내 습관이나 부족한 점은 무엇인가요?",
    help: "솔직하게 골라도 괜찮아요. 어떻게 보완하는지가 더 중요합니다.",
    kind: "text",
    chips: WEAKNESS_CHIPS,
    templates: [
      "저는 {부족한 점}이 부족한 편입니다. 특히 {어떤 때}에 그렇습니다.",
      "{단점}이 제 단점입니다. 하지만 그만큼 {단점의 좋은 면}이라는 좋은 점도 있습니다.",
    ],
    probes: [
      {
        title: "그 점 때문에 곤란했던 적이 있나요?",
        help: "짧게라도 그때 상황을 적으면 \"나를 잘 아는 사람\"으로 보입니다.",
        templates: [
          "한번은 {어떤 상황}에서 {단점} 때문에 {곤란했던 일}이 있었습니다.",
        ],
        need: (t) => len(t) < THIN,
      },
      {
        title: "그 점을 보완하려고 요즘 하고 있는 일이 있으세요?",
        templates: [
          "그래서 요즘은 {고치려고 하는 방법}을 하고 있습니다. 덕분에 {나아진 점}이 조금 나아졌습니다.",
          "이번 훈련에서 {배우는 것}을 배우면서 {단점}을 고치려고 노력하고 있습니다.",
        ],
        need: (t) => !/(그래서|요즘|하려고|노력|연습|적어|메모|물어|다시|훈련|배우)/.test(t),
      },
    ],
  },
  ...STORY_QUESTIONS,
  {
    id: "hardshipChoice",
    section: "어려움을 이겨낸 경험",
    title: "살면서 힘들었던 일과 그걸 견뎌 낸 이야기를 넣을까요?",
    help: "장애나 건강 이야기는 본인이 원할 때만 넣습니다. 넣지 않아도 전혀 불리하지 않아요.",
    kind: "choice",
    options: [
      "장애나 건강 이야기를 넣고 싶어요",
      "다른 힘들었던 일을 넣고 싶어요",
      "이 질문은 건너뛸게요",
    ],
  },
  {
    id: "hardship",
    section: "어려움을 이겨낸 경험",
    title: "가장 힘들었던 때는 언제였나요?",
    help: "무슨 일이 있었는지 짧게 적어 주세요. 다음 질문에서 어떻게 버텼는지 여쭤볼게요.",
    kind: "text",
    templates: [
      "제가 가장 힘들었던 때는 {언제}입니다. {무슨 일}이 있어서 {얼마 동안} {어떻게} 지냈습니다.",
    ],
    show: (a) => !!str(a.hardshipChoice) && !str(a.hardshipChoice).includes("건너뛸"),
    probes: [
      {
        title: "그때 다시 일어서려고 내가 한 일은 무엇이었나요?",
        help: "작은 것도 괜찮아요. 운동, 병원, 공부, 사람 만나기, 하루 일과 지키기 같은 것들이요.",
        templates: [
          "그때 저는 {처음 한 일}부터 시작했습니다. {매일·일주일에 몇 번} {꾸준히 한 일}을 하면서 조금씩 나아졌습니다.",
          "{도와준 사람이나 곳}의 도움을 받아 {한 일}을 했습니다.",
        ],
        need: (t) => len(t) < THIN || !hasAction(t),
      },
      {
        title: "그 경험 덕분에 지금 일할 때 도움이 되는 점이 있다면요?",
        templates: [
          "그 일을 겪고 나서 {달라진 점}. 일할 때도 {어떤 일}에 도움이 될 것 같습니다.",
        ],
        need: (t) => !/(덕분|지금은|이제는|그 뒤로|그 후로)/.test(t),
      },
    ],
  },
  {
    id: "motive",
    section: "지원 동기",
    title: "왜 다시(또는 처음으로) 일을 하고 싶으세요?",
    help: "\"돈이 필요해서\"도 솔직하고 좋은 출발입니다. 해당하는 걸 여러 개 골라도 돼요.",
    kind: "text",
    chips: MOTIVE_CHIPS,
    templates: [
      "제가 일을 하고 싶은 이유는 {첫 번째 이유}입니다. 그리고 {두 번째 이유}도 있습니다.",
      "{요즘 내 상황}이라서 다시 일을 하고 싶어졌습니다. 일을 하면 {기대되는 것}을 할 수 있을 것 같습니다.",
    ],
    probes: [
      {
        title: "왜 하필 \"지금\" 일하고 싶어지셨어요? 계기가 있었나요?",
        templates: [
          "{계기가 된 일}이 계기가 되었습니다. 그때 \"{든 생각}\"이라는 생각이 들었습니다.",
        ],
        need: (t) => len(t) < THIN,
      },
      {
        title: "이번 훈련에서 배운 것 중에 일하면서 꼭 써 보고 싶은 게 있으세요?",
        templates: ["훈련에서 배운 {배운 것}을 일하면서 {어떤 일}에 써 보고 싶습니다."],
        need: (t) => !/(컴퓨터|AI|인공지능|엑셀|훈련|배운|문서|스마트폰|미술|그림|디자인|체육|운동)/.test(t),
      },
      {
        title: "일하게 되면 어떤 직원이 되고 싶으세요?",
        help: "동료나 사장님이 나를 어떻게 기억해 주면 좋겠는지 떠올려 보세요.",
        templates: [
          "저는 {어떤 직원}이 되고 싶습니다. 같이 일하는 사람들이 저를 \"{듣고 싶은 말}\"이라고 기억해 주면 좋겠습니다.",
        ],
        need: (t) => !/(되고 싶|하겠|약속|지키|직원|동료)/.test(t),
      },
      {
        title: "일을 시작하면 처음 1년 동안 이루고 싶은 목표가 있으세요?",
        help: "\"일 빨리 익히기\", \"지각 한 번도 안 하기\"처럼 작아도 좋아요. 그다음에 해 보고 싶은 것도 적어 보세요.",
        templates: [
          "처음 1년 동안은 {1년 목표}을 꼭 해내고 싶습니다. 그다음에는 {더 해 보고 싶은 것}까지 해 보고 싶습니다.",
        ],
        need: (t) => !/(1년|일 년|목표|앞으로|나중에)/.test(t),
      },
    ],
  },
  {
    id: "condition",
    section: "희망 조건",
    title: "원하는 근무 조건을 적어 주세요.",
    help: "근무 시간, 지역, 하루 몇 시간, 앉아서 하는 일 등 무엇이든 좋아요.",
    kind: "short",
    optional: true,
    placeholder: "예: 오전 시간, 집 근처, 하루 4시간",
  },
  {
    id: "oneLine",
    section: "마무리",
    title: "이력서를 읽을 사람에게 꼭 하고 싶은 말 한마디는요?",
    kind: "text",
    optional: true,
    templates: [
      "저는 {나이나 상황}이지만 {자신 있는 점}만큼은 자신 있습니다. {약속하고 싶은 것}을 꼭 지키겠습니다.",
    ],
  },
];

const BY_ID = Object.fromEntries(QUESTIONS.map((q) => [q.id, q]));
const PKEY = (id: string, p: number) => (p === 0 ? id : `${id}__p${p}`);
/** Optional free text beside a choice question (e.g. goal → "goal__detail"). */
const DKEY = (id: string) => `${id}__detail`;
const STORAGE_KEY = "my-story-resume-v1";

/** p = 0 is the main question; p = n is probes[n - 1]. */
type Step = { id: string; p: number };
const DONE = "__done";

const visible = (q: Question, a: Answers) => !q.show || q.show(a);

/** The main answer: the picked option / text, plus any free-text detail. */
const mainText = (q: Question, a: Answers) =>
  [str(a[q.id]), q.detail ? str(a[DKEY(q.id)]) : ""].filter(Boolean).join(", ");

/** Everything the learner has said for a question so far (main + probes),
    or with `upto`, only the main answer and the probes before probes[upto]. */
function combined(q: Question, a: Answers, upto = q.probes?.length ?? 0) {
  const parts = [mainText(q, a)];
  q.probes?.slice(0, upto).forEach((_, i) => parts.push(str(a[PKEY(q.id, i + 1)])));
  // Learners often omit the full stop: keep each part a sentence of its own.
  return parts
    .filter(Boolean)
    .map((t, i, all) => (i < all.length - 1 && !/[.!?…~)"”'’。]$/.test(t.trim()) ? `${t.trim()}.` : t))
    .join(" ");
}

function nextStep(cur: Step, a: Answers): Step {
  const q = BY_ID[cur.id];
  // Only dig deeper if they actually started answering (skip ≠ probe).
  if (q.probes && str(a[q.id])) {
    for (let i = cur.p; i < q.probes.length; i++) {
      // Judge each probe only on what was said before it (in the learner's own
      // words), so an answer given to a later probe — e.g. after going back —
      // never makes an earlier probe disappear.
      if (q.probes[i].need(ownWords(combined(q, a, i)))) return { id: q.id, p: i + 1 };
    }
  }
  for (let i = QUESTIONS.indexOf(q) + 1; i < QUESTIONS.length; i++) {
    if (visible(QUESTIONS[i], a)) return { id: QUESTIONS[i].id, p: 0 };
  }
  return { id: DONE, p: 0 };
}

/* ── output builders ─────────────────────────────────────────── */

const SECTIONS: { id: string; label: string }[] = [
  { id: "job", label: "경력 및 경험" },
  { id: "life", label: "경력 및 경험" },
  { id: "edu", label: "배운 것" },
  { id: "strength", label: "나의 장점" },
  { id: "weakness", label: "보완하고 있는 점" },
  { id: "hardship", label: "어려움을 이겨낸 경험" },
  { id: "motive", label: "지원 동기" },
];

function thinSections(a: Answers) {
  const all = [
    ...SECTIONS,
    ...STORIES.map((st) => ({ id: `story_${st.key}`, label: st.label })),
  ];
  return all.filter(({ id }) => {
    const q = BY_ID[id];
    return visible(q, a) && len(ownWords(combined(q, a))) < THIN;
  });
}

function buildDraft(a: Answers) {
  const L: string[] = [];
  const line = (label: string, v: string) => v && L.push(`${label}: ${v}`);
  const body = (id: string) => (visible(BY_ID[id], a) ? combined(BY_ID[id], a) : "");
  L.push("[이력서 초안 — 아직 다듬지 않은, 내 말 그대로]", "");
  L.push("■ 기본 정보");
  line("나이대", str(a.age));
  line("희망 분야", mainText(BY_ID.goal, a));
  line("희망 근무 조건", str(a.condition));
  L.push("", "■ 경력 및 경험");
  line("구분", str(a.workType));
  const exp = body("job") || body("life");
  if (exp) L.push(exp);
  L.push("", "■ 교육 및 자격", body("edu") || "-");
  L.push("", "■ 컴퓨터·스마트폰 활용", str(a.digital) || "-");
  L.push("", "■ 자기소개");
  let n = 0;
  const para = (title: string, text: string) => text && L.push("", `${++n}. ${title}`, text);
  para("나의 장점", body("strength"));
  para("보완하고 있는 점", body("weakness"));
  STORIES.forEach((st) => para(st.label, body(`story_${st.key}`)));
  para("어려움을 이겨낸 경험", body("hardship"));
  para("지원 동기와 앞으로의 목표", body("motive"));
  para("하고 싶은 말", str(a.oneLine));
  return L.join("\n");
}

function buildPrompt(a: Answers) {
  const age = str(a.age) || "알 수 없음";
  const disability = str(a.hardshipChoice).includes("장애");
  const storyLabels = STORIES.filter(
    (st) => visible(BY_ID[`story_${st.key}`], a) && str(a[`story_${st.key}`]),
  ).map((st) => st.label);
  const hasHardship = visible(BY_ID.hardship, a) && !!str(a.hardship);
  const qa: string[] = [];
  for (const q of QUESTIONS) {
    if (!visible(q, a)) continue;
    const v = mainText(q, a);
    if (v) qa.push(`Q. ${q.title}\nA. ${markChips(v)}`);
    q.probes?.forEach((pr, i) => {
      const m = str(a[PKEY(q.id, i + 1)]);
      if (m) qa.push(`Q. ${pr.title}\nA. ${markChips(m)}`);
    });
  }
  return `당신은 이력서 쓰기를 도와주는 직업훈련 선생님입니다. 아래는 ${age} 구직자가 질문에 직접 답한 내용입니다. 이 답변으로 범용 이력서와 자기소개서를 써 주세요. (특정 회사 공고에 맞춘 것이 아니라 어디에나 낼 수 있는 기본 이력서입니다.)

[질문은 꼭 필요할 때만]
저는 이미 긴 질문에 답했습니다. 쓸 수 있는 내용은 묻지 말고 바로 써 주세요.
- 답이 충분히 구체적인 항목(장면, 한 일, 숫자나 결과 중 둘 이상)은 절대 다시 묻지 마세요.
- 질문은 ① 일한 곳·기간이 없을 때 ② 장점의 근거가 되는 장면이 전혀 없을 때 ③ 경험 이야기에 제가 한 일이 전혀 없을 때, 이 세 가지에 한해서만 하세요. 항목마다 질문 하나, 전체 최대 5개를 번호를 붙여 한 번에 보여 주세요. 쉬운 말로, "언제, 무엇을, 어떻게 됐는지"를 물어보세요.
- "보완하고 있는 점", "지원 동기"는 선택지 문장만 있어도 묻지 말고 있는 그대로 쓰세요.
- 제가 "그냥 써 줘"라고 하거나 답하지 않은 항목은 지어내지 말고 그 부분만 빼거나 [  ] 빈칸으로 두고 쓰세요.
- 쓴 뒤에는 새 질문을 하지 말고, [  ] 빈칸으로 남긴 곳의 목록만 알려 주세요.

[구체적인 사례로 쓰기]
- 근거가 충분한 답변(장면, 한 일, 숫자, 결과)은 일반적인 설명으로 뭉개지 말고, 자기소개서 본문에 구체적인 사례로 앞세워 주세요. 예: "저는 성실합니다"가 아니라 "카페에서 10년 동안 일하면서 지각한 적이 없습니다"처럼, 근거 장면이 문장의 중심이 되게 하세요.
- 각 항목의 주장(장점, 지원 동기 등)은 그 항목에 제가 쓴 사례로만 뒷받침하세요. 다른 항목의 사례를 빌려 와서 주장을 뒷받침하지 마세요. 사례는 그 사례가 말하는 사실만 쓰고, "그래서 ~한 사람입니다"처럼 해석을 붙이지 마세요.
- 근거 장면이 없는 선택지 문장(〔고른 문장〕)은 본문에 쓰지 말고, 그 항목은 있는 사실만으로 쓰세요.
- 있는 사실만으로 항목마다 최소 2문장은 쓰세요. 6시간 추가 근무처럼 쓸 수 있는 내용을 빈칸으로 넘기지 마세요.
- 빈칸 [  ]은 항목당 하나까지만, 문장 중간이 아니라 항목 끝에만 두세요. 한 줄 소개에는 빈칸을 두지 말고 있는 사실만으로 한 문장을 쓰세요.

[이 사람의 개성을 살리는 법]
이 글을 읽는 사람이 "다른 사람 글이랑 바꿔 써도 모르겠다"고 느끼면 실패입니다.
- 이 사람만의 구체적인 말(고른 단어, 말버릇, 비유, 장소, 물건, 사람 이름, 상황 묘사)은 고치지 말고 그대로 문장에 넣어 주세요. 한 문단에 최소 하나는 본인 말을 그대로 살려 주세요.
- 〔고른 문장: …〕으로 표시된 부분은 선택지에서 고른, 다른 사람과 같은 문장입니다. 이것만 중심으로 쓰지 말고, 본인이 직접 쓴 말과 장면을 중심으로 쓰세요. 선택지 문장은 본인 장면과 이어질 때만 가볍게 쓰세요.
- "성실", "책임감", "꼼꼼" 같은 흔한 말은 본인이 쓴 근거 장면(무엇을, 몇 번, 누가 뭐라고 했는지)이 있을 때만 쓰고, 근거와 함께 쓰세요. 근거가 없으면 빼 주세요.
- 모든 문단이 같은 틀(같은 첫 문장 형식, 같은 길이, 같은 끝맺음)이 되지 않게 하세요. 답을 길고 자세히 쓴 항목은 길게, 짧게 쓴 항목은 짧게 쓰세요. 본인이 쓴 문장 순서와 흐름을 가능한 한 따라가세요.
- 한 줄 소개는 일반적인 구호가 아니라, 이 사람 답변에만 있는 장면이나 말 한 가지로 만들어 주세요.

[쓸 때 꼭 지킬 것]
1. 답변에 없는 경력, 숫자, 자격증, 성과를 절대 지어내지 마세요. 모자란 정보는 [  ] 빈칸으로 남겨 주세요.
2. 본인의 말투와 단어를 최대한 살려 주세요. 맞춤법, 띄어쓰기, 어색한 조사만 고친다는 마음으로 다듬어 주세요. 말투(~했어요 / ~했습니다)도 본인 답변의 말투를 따르세요.
3. ${age}인 사람이 실제로 쓸 법한 담백한 문장으로 써 주세요. 광고 문구처럼 세련되거나 AI가 쓴 티가 나는 표현은 쓰지 마세요. 예: "열정", "시너지", "역량을 극대화", "도전 정신을 바탕으로", "~에 기여하고자 합니다", "끊임없이 성장하는" 같은 말은 빼 주세요.
4. 답변 속 숫자(기간, 사람 수, 횟수, 금액)는 빠짐없이 살려 주세요.
5. 일한 경험이 적다면 집안 살림, 돌봄, 봉사, 공부 경험을 일할 때 쓸 수 있는 능력으로 연결해 주세요. 부풀리지는 마세요.
6. ${disability ? "장애·건강 이야기는 본인이 넣기를 원했습니다. 동정을 구하는 말투가 아니라, 어떻게 적응하고 해냈는지 중심으로 담담하게 써 주세요." : "장애나 건강 이야기는 본인이 원하지 않았으니 넣지 마세요."}

[면접에서 곤란하지 않게 — 새 내용·과장 금지]
이 글로 면접을 봅니다. 면접관이 "이 부분 더 말씀해 주세요"라고 물었을 때 본인이 답할 수 없는 내용이 있으면 안 됩니다.
- 매끄럽게 다듬는 것은 맞춤법, 띄어쓰기, 조사, 문장 이음, 순서 정리까지만 하세요. 답변에 없는 사실, 이유, 동기, 감정, 배운 점, "그래서 ~하게 되었다" 같은 인과, 교훈을 새로 만들어 넣지 마세요.
- 정도를 높이는 말("최선을 다해", "큰 성과", "항상", "누구보다", "완벽하게")을 본인이 쓰지 않았으면 쓰지 마세요. 본인이 쓴 정도 표현보다 강하게 바꾸지 마세요.
- 본인이 한 일과 팀이나 다른 사람이 한 일을 구분하세요. 본인이 "같이 했다"고 쓴 것을 "제가 했다"로 바꾸지 마세요.
- 숫자, 기간, 직책, 장소를 바꾸거나 추정해서 채우지 마세요.
- 다 쓴 뒤에 속으로 점검하세요: 문장마다 근거가 된 제 답변이 있는지 확인하고, 근거가 없는 문장은 빼거나 [  ]로 바꾸세요. 점검 과정은 보여 주지 않아도 됩니다.

[만들어 줄 것]
① 이력서 요약 — 한 줄 소개 / 희망 분야 / 경력 및 경험(기간, 한 일) / 교육·자격 / 컴퓨터 활용 능력 / 희망 근무 조건
② 자기소개서 — "장점", "보완하고 있는 점", ${storyLabels.map((l) => `"${l}"`).join(", ")}${storyLabels.length ? ", " : ""}${hasHardship ? "\"어려움을 이겨낸 경험\", " : ""}"지원 동기와 앞으로의 목표" 항목별로, 답변 분량에 맞춰 3~6문장${storyLabels.length ? "\n   경험 항목은 본인이 말한 순서대로 '상황 → 내가 한 일 → 결과와 배운 점'이 드러나게 써 주세요." : ""}
③ 끝에는 [  ] 빈칸으로 남긴 곳의 목록만 한 줄씩 적어 주세요. (질문은 하지 마세요.)

[제 답변]
${qa.join("\n\n")}`;
}

/* ── component ───────────────────────────────────────────────── */

const field =
  "w-full rounded-2xl border-2 border-border bg-surface px-4 py-3 text-[19px] leading-relaxed text-foreground placeholder:text-cocoa-light focus:border-accent focus:outline-none";
const primaryBtn =
  "inline-flex min-h-[56px] items-center justify-center rounded-full bg-foreground px-8 text-[18px] font-semibold text-cream transition-transform hover:-translate-y-0.5 active:scale-[0.98] disabled:opacity-40 disabled:hover:translate-y-0";
const secondaryBtn =
  "inline-flex min-h-[52px] items-center justify-center rounded-full border-2 border-border bg-surface px-6 text-[17px] font-semibold text-foreground transition-colors hover:border-accent";

type Saved = { answers: Answers; history: Step[] };

function loadSaved(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (saved?.answers && Array.isArray(saved.history) && saved.history.length)
      return { ...saved, answers: upgradeAnswers(saved.answers) };
  } catch {}
  return null;
}

/** Older snapshots stored `goal` as free text: keep it as the "직접 쓰기" text. */
function upgradeAnswers(a: Answers): Answers {
  const g = a.goal;
  if (typeof g !== "string" || !g.trim() || GOAL_OPTIONS.includes(g) || str(a[DKEY("goal")])) return a;
  const { goal: _old, ...rest } = a;
  return { ...rest, [DKEY("goal")]: g };
}

const noop = () => () => {};

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

const AI_LINKS = [
  { name: "ChatGPT", href: "https://chatgpt.com/" },
  { name: "Claude", href: "https://claude.ai/new" },
  { name: "Gemini", href: "https://gemini.google.com/app" },
];

function AiLinks() {
  return (
    <>
      {AI_LINKS.map((l) => (
        <a key={l.name} className={secondaryBtn} href={l.href} target="_blank" rel="noopener noreferrer">
          {l.name} 열기 ↗
        </a>
      ))}
    </>
  );
}

/* ── shortcut for people who already wrote a cover letter ─────── */

const POLISH_PROMPT = `당신은 이력서·자기소개서 쓰기를 도와주는 직업훈련 선생님입니다. 아래는 제가 직접 쓴 자기소개서입니다. 내용은 그대로 두고 글만 다듬어 주세요.

[꼭 지킬 것]
1. 제가 쓰지 않은 경력, 숫자, 자격증, 성과를 절대 지어내지 마세요.
2. 제 말투와 단어를 최대한 살려 주세요. 맞춤법, 띄어쓰기, 어색한 문장, 문장 순서만 고친다는 마음으로 다듬어 주세요.
3. 제 나이와 상황에 맞는 담백하고 소박한 문장으로 써 주세요. 광고 문구처럼 세련되거나 AI가 쓴 티가 나는 표현은 쓰지 마세요. 예: "열정", "시너지", "역량을 극대화", "도전 정신을 바탕으로", "~에 기여하고자 합니다", "끊임없이 성장하는" 같은 말은 빼 주세요.
4. 각 문단은 두괄식으로, 첫 문장에 하고 싶은 말을 먼저 쓰고 뒤에 근거가 되는 경험을 붙여 주세요.
5. 글 속의 숫자(기간, 사람 수, 횟수, 금액)는 빠짐없이 살리고, 경험 이야기는 '그때 상황 → 내가 한 일 → 결과와 배운 점' 순서가 되도록 정리해 주세요.
6. 장애나 건강 이야기는 제가 쓴 만큼만 두고, 동정을 구하는 말투가 되지 않게 담담하게 다듬어 주세요.
7. 분량은 원래 글과 비슷하게 맞춰 주세요.

[만들어 줄 것]
① 다듬은 자기소개서 전체
② 무엇을 왜 고쳤는지 쉬운 말로 3~5줄
③ 더 구체적으로 쓰면 좋아질 부분을 저에게 묻는 쉬운 질문 3개 (예: "그때 몇 명이었나요?")

[제가 쓴 자기소개서]
`;

function PolishOnly() {
  const [letter, setLetter] = useState("");
  const [copied, setCopied] = useState(false);
  const withLetter = letter.trim().length > 0;

  async function copy() {
    await copyText(POLISH_PROMPT + (withLetter ? letter.trim() : "(여기에 자기소개서를 붙여 넣어 주세요)"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <details className="mb-10 rounded-3xl border-2 border-border bg-surface p-5 sm:p-6">
      <summary className="flex min-h-[48px] cursor-pointer items-center text-[18px] font-bold text-foreground">
        ✍️ 자기소개서를 이미 써 두셨나요? 다듬기만 하기 →
      </summary>
      <div className="mt-4 space-y-4">
        <p className="text-[17px] leading-relaxed text-cocoa">
          질문에 답하지 않고, 이미 쓴 글을 AI에게 다듬어 달라고 부탁하는 방법입니다. 내 말투는
          살리고 맞춤법·띄어쓰기·순서만 고쳐 달라고 부탁합니다.
        </p>
        <div>
          <label htmlFor="polish-letter" className="text-[17px] font-semibold text-foreground">
            자기소개서를 여기에 붙여 넣으세요 <span className="font-normal text-cocoa-light">(선택)</span>
          </label>
          <p className="mt-1 text-[15px] text-cocoa-light">
            여기에 넣으면 부탁 문장과 함께 한 번에 복사됩니다. 비워 두면 부탁 문장만 복사되니, AI
            화면에서 자기소개서를 이어서 붙여 넣으세요.
          </p>
          <textarea
            id="polish-letter"
            className={`${field} mt-2 min-h-[160px]`}
            value={letter}
            placeholder="입력칸을 꾹 눌러 붙여넣기"
            onChange={(e) => setLetter(e.target.value)}
          />
        </div>
        <ol className="list-decimal space-y-1 pl-6 text-[17px] leading-relaxed text-cocoa">
          <li>
            <b>“다듬기 부탁 복사하기”</b>를 누릅니다.
          </li>
          <li>ChatGPT, Claude, Gemini 중 편한 것을 엽니다.</li>
          <li>
            입력창을 꾹 눌러 <b>붙여넣기</b> 한 뒤 보냅니다.
          </li>
        </ol>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <button type="button" className={primaryBtn} onClick={copy}>
            {copied ? "복사했어요 ✓" : withLetter ? "다듬기 부탁 + 내 글 복사하기" : "다듬기 부탁 복사하기"}
          </button>
          <AiLinks />
        </div>
      </div>
    </details>
  );
}

/* Client-only shell: the server renders nothing, so the coach can read
   localStorage in its state initializers without a hydration mismatch. */
function ResumeCoach() {
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  const [consent, setConsentState] = useState<Consent | null>(() => loadConsent());
  if (!isClient) return <p className="text-[18px] text-cocoa-light">불러오는 중…</p>;

  const setConsent = (c: Consent | null) => {
    try {
      if (c) localStorage.setItem(CONSENT_KEY, JSON.stringify(c));
      else localStorage.removeItem(CONSENT_KEY);
    } catch {}
    setConsentState(c);
  };

  if (!consent) return <ConsentScreen onDone={setConsent} />;
  return (
    <>
      <PolishOnly />
      <Coach consent={consent} />
      <p className="mt-12 border-t-2 border-border pt-4 text-[15px] text-cocoa-light">
        {consent.mode === "save"
          ? "답이 자동으로 저장되고 있어요. 이름은 암호화되어 있습니다."
          : "답은 이 기기에만 저장되고 있어요."}{" "}
        <button
          type="button"
          onClick={() => setConsent(null)}
          className="inline-flex min-h-[44px] items-center underline underline-offset-4"
        >
          저장 설정 바꾸기
        </button>
      </p>
    </>
  );
}

function Coach({ consent }: { consent: Consent }) {
  const [answers, setAnswers] = useState<Answers>(() => loadSaved()?.answers ?? {});
  const [history, setHistory] = useState<Step[]>(
    () => loadSaved()?.history ?? [{ id: QUESTIONS[0].id, p: 0 }],
  );
  const [openTpl, setOpenTpl] = useState<number | null>(null);
  const [copied, setCopied] = useState<"" | "draft" | "prompt">("");
  const [askReset, setAskReset] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ answers, history }));
    } catch {}
  }, [answers, history]);

  // Server backup (consented only): debounced, so typing doesn't flood it.
  const [sync, setSync] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const skipFirstSync = useRef(true);
  useEffect(() => {
    if (consent.mode !== "save") return;
    if (skipFirstSync.current) {
      skipFirstSync.current = false;
      return;
    }
    const t = setTimeout(() => {
      setSync("saving");
      saveSnapshot(consent, answers, history).then((ok) => setSync(ok ? "saved" : "error"));
    }, 2500);
    return () => clearTimeout(t);
  }, [answers, history, consent]);

  // Move focus to the new question so screen readers / keyboards follow along.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [history.length]);

  const step = history[history.length - 1];
  const done = step.id === DONE;
  const q = done ? null : BY_ID[step.id];
  const key = q ? PKEY(q.id, step.p) : "";
  const value = answers[key];
  // Raw (untrimmed) text for inputs — trimming here would eat every space typed.
  const raw = typeof value === "string" ? value : "";

  const visibleQs = useMemo(() => QUESTIONS.filter((x) => visible(x, answers)), [answers]);
  const position = q ? visibleQs.findIndex((x) => x.id === q.id) + 1 : visibleQs.length;

  const set = (v: string | string[]) => setAnswers((a) => ({ ...a, [key]: v }));
  const dkey = q?.detail && step.p === 0 ? DKEY(q.id) : "";
  const detailRaw = dkey && typeof answers[dkey] === "string" ? (answers[dkey] as string) : "";

  const answered = str(value).length > 0 || detailRaw.trim().length > 0;
  const canNext = !q || q.optional || step.p > 0 || answered;

  function push(s: Step) {
    setOpenTpl(null);
    setHistory((h) => [...h, s]);
  }

  function goNext() {
    if (q) push(nextStep(step, answers));
  }

  function goBack() {
    setOpenTpl(null);
    setHistory((h) => (h.length > 1 ? h.slice(0, -1) : h));
  }

  function restart() {
    setAskReset(true);
  }

  function doReset() {
    setAskReset(false);
    setAnswers({});
    setHistory([{ id: QUESTIONS[0].id, p: 0 }]);
  }

  function appendText(t: string) {
    const sep = raw && !/\s$/.test(raw) ? " " : "";
    const next = raw + sep + t;
    set(next);
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.length, next.length);
      }
    });
  }

  function toggleChip(c: Chip) {
    if (raw.includes(c.text)) {
      set(raw.replace(c.text, "").replace(/[ \t]{2,}/g, " ").trim());
    } else {
      appendText(c.text);
    }
  }

  async function copy(text: string, which: "draft" | "prompt") {
    await copyText(text);
    setCopied(which);
    setTimeout(() => setCopied(""), 2500);
  }

  if (askReset) {
    return (
      <section aria-labelledby="reset-title" className="rounded-3xl border-2 border-accent bg-surface p-6">
        <h2 id="reset-title" className="font-page text-[26px] font-bold text-foreground">처음부터 다시 할까요?</h2>
        <p className="mt-3 text-[18px] leading-relaxed text-cocoa">
          이 화면의 답이 모두 지워집니다. 이미 저장된 기록은 선생님 쪽에 그대로 남아 있습니다.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button type="button" className={primaryBtn} onClick={doReset}>네, 지우고 다시 할게요</button>
          <button type="button" className={secondaryBtn} onClick={() => setAskReset(false)}>아니요, 계속 쓸게요</button>
        </div>
      </section>
    );
  }

  if (done) {
    const draft = buildDraft(answers);
    const prompt = buildPrompt(answers);
    const thin = thinSections(answers);
    return (
      <section aria-labelledby="done-title" className="space-y-10">
        <div>
          <h2
            id="done-title"
            ref={headingRef}
            tabIndex={-1}
            className="font-page text-[30px] font-bold leading-tight text-foreground focus:outline-none"
          >
            수고하셨어요! 이력서 재료가 다 모였습니다.
          </h2>
          <p className="mt-3 text-[18px] leading-relaxed text-cocoa">
            아래 <b>①번 초안</b>은 내가 한 말을 그대로 모은 것입니다. <b>②번 문장</b>을
            복사해서 ChatGPT·Claude·Gemini 중 하나에 붙여 넣으면, 부족한 부분은 AI가 몇 가지 더 물어본 뒤
            내 말투는 살리고 맞춤법과 순서만 다듬은 이력서를 만들어 줍니다.
          </p>
        </div>

        {thin.length > 0 && (
          <div className="rounded-3xl border-2 border-border bg-surface p-5 sm:p-7">
            <h3 className="text-[20px] font-bold text-foreground">
              조금 더 채우면 좋은 부분이 있어요
            </h3>
            <p className="mt-2 text-[17px] leading-relaxed text-cocoa">
              아래 항목은 내용이 짧아서 이력서에 쓸 이야기가 부족할 수 있어요. 눌러서 보충해
              보세요. 그대로 넘어가도 괜찮습니다.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              {thin.map(({ id, label }) => (
                <button key={id} type="button" className={secondaryBtn} onClick={() => push({ id, p: 0 })}>
                  {label} 보충하기 →
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className="text-[20px] font-bold text-foreground">① 내 말 그대로 모은 초안</h3>
          <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-2xl border-2 border-border bg-surface p-5 font-sans text-[17px] leading-relaxed text-foreground">
            {draft}
          </pre>
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" className={secondaryBtn} onClick={() => copy(draft, "draft")}>
              {copied === "draft" ? "복사했어요 ✓" : "초안 복사하기"}
            </button>
          </div>
        </div>

        <div className="rounded-3xl border-2 border-accent bg-surface p-5 sm:p-7">
          <h3 className="text-[20px] font-bold text-foreground">② AI에게 다듬어 달라고 부탁하기</h3>
          <ol className="mt-3 list-decimal space-y-1 pl-6 text-[18px] leading-relaxed text-cocoa">
            <li>
              아래 <b>“부탁 문장 복사하기”</b>를 누릅니다.
            </li>
            <li>ChatGPT, Claude, Gemini 중 편한 것을 엽니다.</li>
            <li>
              입력창을 꾹 눌러 <b>붙여넣기</b> 한 뒤 보냅니다.
            </li>
            <li>AI가 질문하면 편하게 대답해 주세요. 그만하고 싶으면 “그냥 써 줘”라고 하면 됩니다.</li>
          </ol>
          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <button type="button" className={primaryBtn} onClick={() => copy(prompt, "prompt")}>
              {copied === "prompt" ? "복사했어요 ✓" : "부탁 문장 복사하기"}
            </button>
            <AiLinks />
          </div>
          <details className="mt-5">
            <summary className="inline-flex min-h-[44px] cursor-pointer items-center text-[17px] font-semibold text-accent-text">
              부탁 문장 미리 보기
            </summary>
            <pre className="mt-2 max-h-[360px] overflow-auto whitespace-pre-wrap rounded-2xl border border-border bg-background p-4 font-sans text-[15px] leading-relaxed text-cocoa">
              {prompt}
            </pre>
          </details>
        </div>

        <div className="flex flex-wrap gap-3">
          <button type="button" className={secondaryBtn} onClick={goBack}>
            ← 마지막 답 고치기
          </button>
          <button type="button" className={secondaryBtn} onClick={restart}>
            처음부터 다시
          </button>
        </div>
      </section>
    );
  }

  if (!q) return null;
  const probe = step.p > 0 ? q.probes![step.p - 1] : null;
  const title = probe ? probe.title : q.title;
  const help = probe ? probe.help : q.help;
  const chips = probe ? probe.chips : q.chips;
  const templates = probe ? probe.templates : q.templates;
  const isLong = !!probe || q.kind === "text";
  const isShortInput = !probe && q.kind === "short";
  const lazyMain = probe && isLazy(str(answers[q.id]));

  return (
    <section aria-labelledby="q-title">
      {/* progress */}
      <div className="mb-6">
        <div className="flex items-baseline justify-between gap-3 text-[15px] text-cocoa-light">
          <span className="font-semibold text-accent-text">{q.section}</span>
          <span className="flex items-baseline gap-3">
            <SyncBadge mode={consent.mode} state={sync} />
            <span>
              {position} / {visibleQs.length}
            </span>
          </span>
        </div>
        <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-surface" aria-hidden>
          <div
            className="h-full rounded-full bg-accent transition-[width] duration-300"
            style={{ width: `${(position / visibleQs.length) * 100}%` }}
          />
        </div>
      </div>

      {probe && (
        <div className="mb-4 rounded-2xl bg-surface px-4 py-3 text-[16px] leading-relaxed text-cocoa">
          <p className="font-semibold text-accent-text">
            {lazyMain
              ? "짧게 답해 주셨네요. 하나씩 여쭤볼게요, 떠오르는 대로 적어 주세요."
              : "좋아요! 이력서에 쓸 수 있게 조금만 더 들어 볼게요."}
          </p>
          <p className="mt-1 line-clamp-2 text-cocoa-light">지금까지: “{combined(q, answers)}”</p>
        </div>
      )}
      <h2
        id="q-title"
        ref={headingRef}
        tabIndex={-1}
        className="font-page text-[26px] sm:text-[30px] font-bold leading-snug text-foreground focus:outline-none"
      >
        {title}
      </h2>
      {help && <p className="mt-3 text-[18px] leading-relaxed text-cocoa">{help}</p>}

      <div className="mt-6">
        {isLong && (
          <>
            {chips && chips.length > 0 && (
              <div className="mb-5">
                <p className="mb-2 text-[16px] font-semibold text-foreground">
                  해당하는 것을 눌러 보세요 (여러 개 가능)
                </p>
                <div className="flex flex-wrap gap-2">
                  {chips.map((c) => {
                    const on = raw.includes(c.text);
                    return (
                      <button
                        key={c.label}
                        type="button"
                        aria-pressed={on}
                        onClick={() => toggleChip(c)}
                        className={`inline-flex min-h-[48px] items-center rounded-full border-2 px-4 text-[17px] transition-colors ${
                          on
                            ? "border-accent bg-accent/15 font-semibold text-foreground"
                            : "border-border bg-background text-foreground hover:border-accent"
                        }`}
                      >
                        {on ? "✓ " : ""}
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {templates && templates.length > 0 && (
              <div className="mb-5">
                <p className="mb-2 text-[16px] font-semibold text-foreground">
                  ✏️ 빈칸만 채워서 쓰기 — 마음에 드는 틀을 눌러 보세요
                </p>
                <div className="flex flex-col gap-3">
                  {templates.map((tpl, i) =>
                    openTpl === i ? (
                      <TemplateFill
                        key={`${key}-${i}`}
                        tpl={tpl}
                        onCancel={() => setOpenTpl(null)}
                        onInsert={(text) => {
                          appendText(text);
                          setOpenTpl(null);
                        }}
                      />
                    ) : (
                      <button
                        key={`${key}-${i}`}
                        type="button"
                        onClick={() => setOpenTpl(i)}
                        className="rounded-2xl border-2 border-dashed border-border bg-background px-4 py-3 text-left text-[17px] leading-relaxed text-cocoa transition-colors hover:border-accent"
                      >
                        <TemplatePreview tpl={tpl} />
                      </button>
                    ),
                  )}
                </div>
              </div>
            )}
            <textarea
              ref={textRef}
              aria-labelledby="q-title"
              className={`${field} min-h-[180px]`}
              value={raw}
              placeholder={q.placeholder && !probe ? q.placeholder : "편하게 말하듯이 적어 주세요."}
              onChange={(e) => set(e.target.value)}
            />
            <MicHint />
          </>
        )}
        {isShortInput && (
          <>
            <input
              aria-labelledby="q-title"
              className={`${field} min-h-[56px]`}
              value={raw}
              placeholder={q.placeholder}
              onChange={(e) => set(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && canNext) goNext();
              }}
            />
            <MicHint />
          </>
        )}
        {!isLong && !isShortInput && (
          <div
            role={q.kind === "choice" ? "radiogroup" : "group"}
            aria-labelledby="q-title"
            className="flex flex-col gap-3"
          >
            {q.options!.map((opt) => {
              const selected =
                q.kind === "multi" ? Array.isArray(value) && value.includes(opt) : value === opt;
              const full =
                q.kind === "multi" && !!q.max && !selected && Array.isArray(value) && value.length >= q.max;
              return (
                <button
                  key={opt}
                  type="button"
                  role={q.kind === "choice" ? "radio" : "checkbox"}
                  aria-checked={selected}
                  disabled={full}
                  onClick={() => {
                    if (q.kind === "multi") {
                      const cur = Array.isArray(value) ? value : [];
                      set(selected ? cur.filter((x) => x !== opt) : [...cur, opt]);
                    } else {
                      // With a free-text box, tapping the picked option again un-picks it.
                      set(selected && q.detail ? "" : opt);
                    }
                  }}
                  className={`flex min-h-[56px] items-center gap-3 rounded-2xl border-2 px-5 text-left text-[18px] transition-colors disabled:opacity-40 ${
                    selected
                      ? "border-accent bg-surface font-semibold text-foreground"
                      : "border-border bg-background text-cocoa hover:border-accent disabled:hover:border-border"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`flex h-6 w-6 shrink-0 items-center justify-center border-2 text-[14px] ${
                      q.kind === "multi" ? "rounded-md" : "rounded-full"
                    } ${selected ? "border-accent bg-accent text-cream" : "border-border"}`}
                  >
                    {selected ? "✓" : ""}
                  </span>
                  {opt}
                </button>
              );
            })}
            {q.kind === "multi" && q.max && Array.isArray(value) && value.length >= q.max && (
              <p className="text-[16px] text-cocoa-light" role="status">
                {q.max}개까지 고를 수 있어요. 바꾸고 싶으면 고른 것을 한 번 더 눌러 빼 주세요.
              </p>
            )}
          </div>
        )}
        {dkey && (
          <div className="mt-5">
            <label htmlFor="q-detail" className="text-[17px] font-semibold text-foreground">
              직접 쓰기 <span className="font-normal text-cocoa-light">(선택)</span>
            </label>
            <input
              id="q-detail"
              className={`${field} mt-2 min-h-[56px]`}
              value={detailRaw}
              placeholder={q.detail}
              onChange={(e) => setAnswers((a) => ({ ...a, [dkey]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && canNext) goNext();
              }}
            />
            <MicHint />
          </div>
        )}
      </div>

      <div className="mt-10 flex flex-wrap items-center gap-3">
        <button type="button" className={primaryBtn} disabled={!canNext} onClick={goNext}>
          {answered || !(q.optional || probe) ? "다음 →" : "건너뛰기 →"}
        </button>
        {history.length > 1 && (
          <button type="button" className={secondaryBtn} onClick={goBack}>
            ← 이전
          </button>
        )}
      </div>
      {history.length > 1 && (
        <button
          type="button"
          onClick={restart}
          className="mt-8 inline-flex min-h-[44px] items-center text-[15px] text-cocoa-light underline underline-offset-4"
        >
          처음부터 다시 하기
        </button>
      )}
    </section>
  );
}

function MicHint() {
  return (
    <p className="mt-2 text-[15px] leading-relaxed text-cocoa-light">
      🎤 타자가 어려우면 스마트폰 키보드의 마이크 버튼을 눌러 말로 입력해도 됩니다. 교실처럼 주변에서 말소리가
      들리면 다른 사람 말도 같이 적힐 수 있으니, 다 말한 뒤 한 번 읽어 봐 주세요.
    </p>
  );
}

/* ── fill-in-the-blank templates ─────────────────────────────── */

const splitTpl = (tpl: string) => tpl.split(/\{([^}]+)\}/);

/* particles:start — pure helpers (no React); scripts/particle-check.mjs runs them. */

/** Final sound of the text's last syllable/digit: no batchim, ㄹ, other batchim, or unknown. */
function finalSound(text: string): "none" | "rieul" | "other" | null {
  const c = text.replace(/[\s)\]}"'”’.,!?…~·-]+$/, "").slice(-1);
  if (!c) return null;
  const code = c.charCodeAt(0) - 0xac00;
  if (code >= 0 && code < 11172) {
    const jong = code % 28;
    return jong === 0 ? "none" : jong === 8 ? "rieul" : "other";
  }
  if (c === "%") return "none"; // 퍼센트
  // Read as Korean: 일·칠·팔 end in ㄹ; 이·사·오·구 have none; 삼·육·영(and 십·백·천·만 for trailing 0) other.
  if (/\d/.test(c)) return "178".includes(c) ? "rieul" : "2459".includes(c) ? "none" : "other";
  return null;
}

/** Particle pairs [after a batchim, after a vowel], longest first. `word` = must
    stand alone (next char is not Hangul), so "이번" isn't read as particle "이". */
const PARTICLES: { c: string; v: string; word?: boolean }[] = [
  { c: "이에요", v: "예요" },
  { c: "이지만", v: "지만" },
  { c: "이라", v: "라" },
  { c: "이었", v: "였" },
  { c: "으로", v: "로" },
  { c: "을", v: "를", word: true },
  { c: "은", v: "는", word: true },
  { c: "이", v: "가", word: true },
  { c: "과", v: "와", word: true },
];

/** Words that merely end like a particle ("고양이", "휴가", "결과"). */
const NOT_PARTICLE = [
  "고양이", "원숭이", "거북이", "놀이", "벌이", "맞벌이", "먹이", "길이", "높이", "깊이", "넓이",
  "휴가", "작가", "화가", "평가", "요가", "대가", "결과", "효과", "성과", "학과",
];

const pickForm = (p: { c: string; v: string }, fin: ReturnType<typeof finalSound>) =>
  fin === null ? null : fin === "none" || (fin === "rieul" && p.c === "으로") ? p.v : p.c;

/** Join one filled blank to the frame text right after it: fix the particle to
    match the blank's last syllable, and drop a particle / word said twice. */
function joinSeam(fill: string, right: string): [string, string] {
  for (const p of PARTICLES) {
    const hit = [p.c, p.v].find(
      (f) => right.startsWith(f) && !(p.word && /^[가-힣]/.test(right.slice(f.length))),
    );
    if (!hit) continue;
    const rest = right.slice(hit.length);
    // The learner already typed the particle ("작업을" + "을", "증이" + "가").
    for (const f of [p.c, p.v]) {
      const stem = fill.slice(0, -f.length);
      const lastWord = fill.split(/\s+/).pop() ?? "";
      if (
        stem &&
        fill.endsWith(f) &&
        pickForm(p, finalSound(stem)) === f &&
        !NOT_PARTICLE.includes(lastWord) &&
        (p.c !== "으로" || f === "으로" || finalSound(stem) === "rieul")
      )
        return [fill, rest];
    }
    return [fill, (pickForm(p, finalSound(fill)) ?? hit) + rest];
  }
  if (/^\s/.test(right)) {
    // "{몇 년} 동안" + "10년 동안" → one "동안".
    const next = right.trim().split(/\s+/)[0]?.replace(/[.,!?]+$/, "");
    const words = fill.split(/\s+/);
    if (next && words.length > 1 && words[words.length - 1] === next) {
      while (words.length > 1 && words[words.length - 1] === next) words.pop();
      return [words.join(" "), right];
    }
  } else {
    // "{어디서}에서" + "식당에서", "{장점}입니다" + "성실함입니다".
    const next = right.match(/^[가-힣]+/)?.[0];
    if (next && (next.length >= 2 || next === "에") && fill.length > next.length && fill.endsWith(next))
      return [fill.slice(0, -next.length), right];
  }
  return [fill, right];
}

/** Build the sentence from splitTpl() parts (odd = blanks) and the typed fills. */
function composeTemplate(parts: string[], fills: Record<number, string>, empty = "[  ]") {
  const out = parts.slice();
  for (let i = 1; i < out.length; i += 2) {
    let fill = (fills[i] ?? "").trim().replace(/\s+/g, " ");
    if (!fill) {
      out[i] = empty;
      continue;
    }
    // "저는 {…}" + "저는 운전을…" → one "저는".
    const left = out[i - 1];
    if (/\s$/.test(left)) {
      const prev = left.trim().split(/\s+/).pop();
      const words = fill.split(" ");
      while (prev && words.length > 1 && words[0] === prev) words.shift();
      fill = words.join(" ");
    }
    [out[i], out[i + 1]] = joinSeam(fill, out[i + 1] ?? "");
  }
  return out.join("");
}

/* particles:end */

/** Collapsed card: the frame with each blank shown as an underlined hint. */
function TemplatePreview({ tpl }: { tpl: string }) {
  return (
    <>
      {splitTpl(tpl).map((part, i) =>
        i % 2 ? (
          <span key={i} className="mx-0.5 border-b-2 border-accent px-1 text-cocoa-light">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}

/** Open card: every blank becomes its own input; unfilled blanks become [ ]. */
function TemplateFill({
  tpl,
  onInsert,
  onCancel,
}: {
  tpl: string;
  onInsert: (text: string) => void;
  onCancel: () => void;
}) {
  const parts = splitTpl(tpl);
  const [fills, setFills] = useState<Record<number, string>>({});
  const filled = Object.values(fills).some((v) => v.trim());

  const compose = () => composeTemplate(parts, fills);

  return (
    <div className="rounded-2xl border-2 border-accent bg-surface p-4">
      <p className="mb-2 text-[15px] text-cocoa-light">
        밑줄 칸을 눌러 채워 주세요. 칸 아래 작은 글씨는 무엇을 쓸지 알려 주는 안내라서 그대로 쓰지 않아도 돼요.
        모르는 칸은 비워 둬도 돼요.
      </p>
      <div className="text-[18px] leading-[2.4] text-foreground">
        {parts.map((part, i) =>
          i % 2 ? (
            // The hint sits under the box, not inside it, so it isn't copied word for word.
            <span key={i} className="mx-1 inline-flex max-w-full flex-col align-top leading-normal">
              <input
                aria-label={part}
                value={fills[i] ?? ""}
                onChange={(e) => setFills((f) => ({ ...f, [i]: e.target.value }))}
                autoFocus={i === 1}
                className="inline-block max-w-full rounded-lg border-b-2 border-accent bg-background px-2 py-1 text-[18px] leading-normal text-foreground focus:outline-none"
                style={{ width: `${Math.min(Math.max(part.length, 4) + 2, 22)}em` }}
              />
              <span aria-hidden className="mt-0.5 px-1 text-[13px] leading-tight text-cocoa-light">
                ↑ {part}
              </span>
            </span>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          disabled={!filled}
          onClick={() => onInsert(compose())}
          className="inline-flex min-h-[52px] items-center justify-center rounded-full bg-foreground px-6 text-[17px] font-semibold text-cream disabled:opacity-40"
        >
          답변에 넣기 ↓
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[52px] items-center justify-center rounded-full border-2 border-border bg-background px-5 text-[17px] text-foreground"
        >
          닫기
        </button>
      </div>
    </div>
  );
}

/* ── consent + backup ─────────────────────────────────────────────
   Students can only APPEND snapshots through one RPC; they can never
   read anything back. The name is HMAC-hashed inside the database with
   a vault secret, so stored rows don't reveal who wrote them. */

const SUPABASE_URL = "https://atcxvysrcpmdvqhprehp.supabase.co";
const SUPABASE_KEY = "sb_publishable_0HH1BKBJ2qFAIy3LV62mzQ_6gFPyyjt"; // publishable: write-only RPC
const CONSENT_KEY = "my-story-consent-v1";

type Consent = { mode: "save" | "local"; name?: string; device: string };

function loadConsent(): Consent | null {
  try {
    const c = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? "null");
    if (c && (c.mode === "local" || (c.mode === "save" && c.name)) && c.device) return c;
  } catch {}
  return null;
}

function newDeviceId() {
  try {
    if (crypto.randomUUID) return crypto.randomUUID();
  } catch {}
  // Fallback for older browsers: RFC4122 v4 from getRandomValues.
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function saveSnapshot(c: Consent, answers: Answers, history: Step[]) {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/save_story`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
      },
      body: JSON.stringify({ p_name: c.name, p_device: c.device, p_answers: answers, p_history: history }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function SyncBadge({ mode, state }: { mode: Consent["mode"]; state: "idle" | "saving" | "saved" | "error" }) {
  if (mode !== "save") return null;
  const text =
    state === "saving" ? "저장 중…" : state === "saved" ? "✓ 저장됨" : state === "error" ? "⚠ 저장 안 됨" : "";
  return (
    <span role="status" aria-live="polite" className={state === "error" ? "font-semibold text-foreground" : ""}>
      {text}
    </span>
  );
}

function ConsentScreen({ onDone }: { onDone: (c: Consent) => void }) {
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const nameOk = name.replace(/\s/g, "").length >= 2;

  return (
    <section aria-labelledby="consent-title" className="space-y-6">
      <h2 id="consent-title" className="font-page text-[28px] font-bold leading-snug text-foreground">
        시작하기 전에 꼭 읽어 주세요
      </h2>
      <div className="rounded-3xl border-2 border-border bg-surface p-5 text-[18px] leading-relaxed text-cocoa sm:p-6">
        <p className="font-semibold text-foreground">이 앱은 여러분이 쓴 답을 자동으로 저장합니다.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-6">
          <li>
            <b className="text-foreground">답이 지워지지 않게</b> — 쓰는 도중에 화면이 꺼지거나 실수로 지워져도 답이
            남아 있도록 자동으로 저장합니다.
          </li>
          <li>
            <b className="text-foreground">이 앱을 더 좋게 만들기 위해</b> — 선생님이 여러분의 답을 보고 이
            자기소개서 도우미를 더 정교하게 다듬는 데 씁니다.
          </li>
          <li>
            <b className="text-foreground">이름은 암호화합니다</b> — 이름은 원래대로 되돌릴 수 없는 방식으로
            암호화해서 저장합니다. 저장된 기록만 보고는 누구의 것인지 알아볼 수 없습니다.
          </li>
        </ol>
        <p className="mt-4 text-[16px] text-cocoa-light">
          장애나 건강 이야기를 적으면 그 내용도 함께 저장됩니다. 원하지 않으면 그 질문은 건너뛰세요. 동의하지 않아도
          앱은 똑같이 쓸 수 있고, 그때는 이 기기에만 저장됩니다.
        </p>
      </div>

      <div>
        <label htmlFor="consent-name" className="text-[18px] font-semibold text-foreground">
          이름
        </label>
        <p className="mt-1 text-[15px] text-cocoa-light">이력서에는 들어가지 않고, 암호화해서 기록을 구분하는 데만 씁니다.</p>
        <input
          id="consent-name"
          className={`${field} mt-2 min-h-[56px]`}
          value={name}
          placeholder="예: 김순자"
          autoComplete="name"
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <label className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-border bg-background px-4 text-[18px] text-foreground">
        <input
          type="checkbox"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
          className="h-6 w-6 shrink-0 accent-[rgb(var(--accent))]"
        />
        위 내용을 읽었고, 답을 저장하는 데 동의합니다.
      </label>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          className={primaryBtn}
          disabled={!agree || !nameOk}
          onClick={() => onDone({ mode: "save", name: name.trim(), device: newDeviceId() })}
        >
          동의하고 시작하기
        </button>
        <button
          type="button"
          className={secondaryBtn}
          onClick={() => onDone({ mode: "local", device: newDeviceId() })}
        >
          동의하지 않고 이 기기에서만 쓰기
        </button>
      </div>
    </section>
  );
}
