# 내 이야기로 쓰는 이력서 (myStory)

직업훈련 수강생(주로 60~70대, 일 경험이 적은 분들)이 질문에 하나씩 답하면,
**내 말투가 살아 있는 이력서·자기소개서 초안**과 **AI(ChatGPT·Claude·Gemini)에게
다듬어 달라고 부탁하는 문장**을 만들어 주는 한 페이지짜리 웹앱입니다.

- 답에 따라 질문이 갈리고, 답이 짧거나 막연하면 꼬리질문이 이어집니다.
- 장점·단점·지원 동기는 칩으로 고르고, 질문마다 빈칸 채우기 틀이 있습니다.
- "경험 이야기": 역량 면접 질문 12가지를 쉬운 말로 바꿔, 상황 → 한 일 → 결과 순서로 묻습니다.
- "다듬기만 하기": 이미 쓴 자기소개서를 AI에게 윤문 부탁하는 문장만 복사합니다.
- 수강생이 동의하면 답이 자동으로 백업됩니다(아래 참고).

## 배포 (Vercel)

1. Vercel → **Add New → Project** → 이 저장소 선택 → **Deploy**.
   빌드 설정은 `vercel.json`에 들어 있어서 따로 바꿀 것이 없습니다.
2. 끝. `xxx.vercel.app` 주소를 수강생에게 나눠 주면 됩니다.

로컬에서 빌드: `npm install && npm run build` → `dist/index.html`

## 답변 백업 (Supabase)

- 수강생은 시작할 때 이름을 넣고 저장에 동의합니다. 동의하지 않으면 그 기기에만 저장됩니다.
- **이름은 저장되지 않습니다.** 데이터베이스 안의 비밀 키(Supabase Vault)로
  되돌릴 수 없게 암호화(HMAC-SHA256)한 값만 남습니다.
- 수강생 쪽에서는 **저장만** 할 수 있고, 아무것도 읽을 수 없습니다.
- 저장할 때마다 새 기록이 쌓이므로(덮어쓰지 않음) 중간에 지워져도 이전 기록이 남습니다.

### 선생님: 답 보는 법

Supabase 대시보드 → 프로젝트 **mystory** → **SQL Editor**에서:

```sql
-- 학생별(기기별) 가장 최근 답
select * from private.latest_stories order by saved_at desc;

-- 특정 학생의 모든 기록 (이름으로 찾기: 띄어쓰기는 무시됩니다)
select created_at, answers from private.find_story('김순자');
```

결과 표 오른쪽 위 **Export → CSV**로 내려받을 수 있습니다.

> 이름으로 찾기는 대시보드(선생님 계정)에서만 됩니다. 앱이나 공개 키로는 불가능합니다.

## 구조

| 파일 | 역할 |
| --- | --- |
| `src/ResumeCoach.tsx` | 앱 전체 (질문, 꼬리질문 규칙, 결과, 동의·백업) |
| `src/template.html` | 페이지 껍데기, 색·글꼴 토큰 (밝은/어두운 모드) |
| `docs/design-system.md` | 디자인 시스템 '한지 & 먹': 색·글자·모양 토큰과 컴포넌트 규칙 |
| `src/tailwind.css` | Tailwind 설정 (빌드 때 필요한 클래스만 뽑아 인라인) |
| `scripts/build.mjs` | `dist/index.html` 한 파일로 빌드 |
| `supabase/schema.sql` | 백업용 데이터베이스 구조 (이미 적용됨) |
