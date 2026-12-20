<p align="center">
  <img src="docs/moru.svg" width="100%" alt="moru · 중부대학교 공지 챗봇">
</p>

<h1 align="center">기숙사 신청, 언제까지야?</h1>

<p align="center">
  모루는 중부대학교 공지에서 <strong>내가 신청할 수 있는 기간과 담당 부서 전화번호</strong>를 찾아요.<br>
  ‘기숙사’라고 물어봐도 학교가 ‘학생생활관’으로 올린 공지를 찾을 수 있어요.
</p>

<p align="center">
  <a href="https://moru-jbu.azurewebsites.net/"><strong>챗봇 열기</strong></a> ·
  <a href="https://moru-onboarding.vercel.app/">서비스 소개</a> ·
  <a href="https://github.com/J4EH00N/moru-jbu-onboarding">온보딩 코드</a> ·
  <a href="#실행하기">실행 방법</a>
</p>

---

## 모루가 하는 일

1. **“충청 기숙사 신청 언제야?”** 로그인 없이도 캠퍼스를 지정해 공지를 찾고 학교 원문을 열 수 있어요.
2. **“그럼 복학생은?”** 방금 본 공지에서 복학생 신청 기간을 찾아요. “문의처는?”이라고 물으면 전화할 수 있는 번호를 보여 줘요.
3. **“변경되면 알려줘”** 학교 계정으로 로그인한 뒤 한 번 누르면 공지가 저장돼요. 모루가 공지에서 내 재학 상태에 맞는 마감일을 찾아 **내 알림**에 표시해요. 날짜가 불분명하면 공지 변경 소식만 알려줘요.

첫 로그인 때 고양창의캠퍼스와 충청국제캠퍼스 중 한 곳을 선택해요. 질문에 다른 캠퍼스를 적으면 그쪽 공지를 찾아요.

**학교 계정 없이 체험하기**

**로그인 → 심사용으로 체험하기**를 선택하고 ‘기숙사’를 눌러 보세요. 공지에서 **변경되면 알려줘**를 누르면 공지를 저장하고 알림을 미리 볼 수 있어요. 체험 중에는 실제 알림이 오지 않으며, 새로고침하거나 체험을 끝내면 저장한 공지와 대화 기록이 사라져요.

## 만든 팀

<p align="center">
  중부대학교 교내 해커톤 · <strong>이 마을에서는 모두가 해커톤을 함</strong><br><br>
  <a href="https://github.com/J4EH00N"><img src="https://github.com/J4EH00N.png?size=160" width="72" height="72" alt="J4EH00N"><br>심재훈</a>
</p>

---

## 실행하기

Node.js 24와 npm을 사용합니다. 비회원 검색에는 API 키가 필요 없습니다.

```sh
git clone https://github.com/J4EH00N/moru-jbu.git
cd moru-jbu
npm ci
npm run crawl
npm run dev
```

처음 공지를 수집할 때는 10분 이상 걸릴 수 있습니다. 수집을 건너뛰고 `npm run dev`만 실행하면 연락처부터 확인할 수 있습니다. 공지와 검색 벡터는 `server/chat/corpus.json`에 저장합니다. 벡터만 다시 만들 때는 `npm run embed`를 실행하세요.

## 배포 환경

‘모루 소개’는 개발 서버에서 `http://127.0.0.1:5173/`, 운영 빌드에서 [소개 페이지](https://moru-onboarding.vercel.app/)로 연결됩니다. 다른 주소를 쓰려면 빌드 전에 `VITE_ONBOARDING_URL`을 설정하세요. 운영 빌드는 로컬 주소나 HTTPS가 아닌 주소를 무시합니다.

Azure 서버는 학사, 장학, 비교과, 일반공지에서 수집한 자료를 검색하고 원문에서 답을 추출합니다. Supabase가 30분마다 갱신을 요청합니다. 이미지 공지는 제목으로 검색할 수 있고, 이미지 안에 적힌 일정은 원문에서 확인해야 합니다.

- [계정 설정, 배포, 피드백과 선택 사항인 로컬 AI](docs/operations.md)
- [공지 수집 검증 결과와 한계](docs/notice-review.md)

## 코드 구조

| 경로 | 역할 |
| --- | --- |
| [src/chat](src/chat) | 대화 화면과 답변 복사, 공통 타입 |
| [search](src/chat/search) | 질문 길이 검사, 주제 분류, 공지 순위 계산 |
| [account](src/chat/account) | 학교 로그인, 프로필, 공지 구독과 내 알림 |
| [history](src/chat/history), [feedback](src/chat/feedback) | 대화 기록과 답변 평가 |
| [campus](src/chat/campus) | 학교 바로가기와 배너 |
| [src/chat/data](src/chat/data) | 부서 연락처와 주제별 근거 |
| [server](server) | 질문 처리, 공지 갱신, 알림과 대화 기록 |
| [scripts](scripts) | 학교 게시판 수집과 문서 벡터 계산 |
| [tests](tests) | 검색·수집·API 단위 테스트와 모바일·데스크톱 화면 검사 |

정적 빌드만 배포하면 API가 동작하지 않습니다. 로컬에서 빌드 결과와 API를 함께 확인하려면 `npm run build` 후 `npm run preview`를 실행하세요.

## 검증

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

로컬 Supabase를 실행한 뒤 `npm run test:alerts`로 두 계정의 구독 분리, 후속 공지, 마감일 갱신, 중복 방지와 읽음 처리를 검사할 수 있습니다. 검사가 만든 임시 계정과 공지 이력은 종료 시 삭제합니다.

`npm run test:feedback`은 로컬 Supabase에서 피드백 접근 권한, 중복 처리, 평가 변경과 취소, 검토와 반영을 검사합니다. 테스트를 마치면 트랜잭션을 되돌립니다.

학교 자료가 없으면 원문과 연락처를 대조하는 검사를 건너뜁니다. 실제 모델 검사도 모델을 불러올 수 있을 때만 실행합니다. 화면 검사는 예시 공지와 키워드 검색을 사용하므로 학교 홈페이지나 모델 다운로드에 의존하지 않습니다.

## 참고한 프로젝트

- [NUSMods](https://github.com/nusmodifications/nusmods)처럼 웹 화면과 학교 자료 수집 작업을 구분했습니다.
- [Penn Mobile](https://github.com/pennlabs/penn-mobile)처럼 서버 코드와 화면 코드를 분리하고 GitHub Actions에서 변경 사항을 검사합니다.
- [서울시립대 시누공](https://github.com/ALOC-dev/4th-project-uosAsk-Server)의 공지 수집과 채팅 요청 처리 구조를 참고했습니다.
