# 문의 API

> 상태: 초안 v2 (2026-12-21)
> 기준: [문의 요구사항 초안 v3](inquiry-requirements.md)
> 요청과 응답, 거절의 공통 약속은 [타이머 공유 및 저장의 API](../타이머-공유-및-저장/api.md) 1장을 따른다.

## 1. `POST /api/v1/inquiry`

로그인 토큰이 있어야 한다.

| | 내용 |
|---|---|
| 보내는 것 | `{ requestId, text }` |
| 받는 것 | `{ issueUrl }` |

| 거절 (`code`) | 언제 |
|---|---|
| `invalid_input` | 내용이 비었거나 너무 길다(`field: 'text'`). 요청 ID가 UUID v4가 아니거나 다른 계정이 쓴 값이다(`field: 'requestId'`). |
| `login_expired` | 로그인하지 않았거나 로그인이 풀렸다. |
| `too_many_inquiries` | Q-6의 개수를 넘었다. |
| `inquiry_pending` | 같은 요청 ID의 문의를 아직 만드는 중이거나, 만들었는지 확인하지 못했다. |
| `inquiry_unavailable` | GitHub가 이슈를 만들지 않겠다고 답했다. 봇 토큰이 없거나 틀린 경우도 여기에 든다. |
| `too_many_requests` | 짧은 시간에 너무 많이 요청했다. |

## 2. 처리 순서

내용 검사 → 로그인과 요청 수 제한 → 개수를 확인하며 문의 기록 남기기(SQL 한 문장) → GitHub에 이슈 만들기 → 이슈 주소 적기

- 같은 요청 ID의 문의 기록이 있으면 새로 만들지 않는다. 이슈 주소가 적혀 있으면 그 주소를 주고, 없으면 `inquiry_pending`으로 거절한다.
- GitHub가 만들지 않겠다고 답하면 문의 기록을 지운다. 개수에 들어가지 않고, 같은 요청 ID로 다시 보낼 수 있다.
- GitHub의 답을 받지 못하면 이슈가 생겼는지 알 수 없어 문의 기록을 남겨 둔다. 그 요청 ID로는 `inquiry_pending`만 받는다. 내용을 고치면 새 요청 ID로 보낼 수 있다.

## 3. GitHub에 이슈 만들기

- [이슈 만들기 API](https://docs.github.com/rest/issues/issues#create-an-issue)를 봇 계정의 토큰으로 부른다.
- 다른 사람의 저장소에 이슈를 만드는 데는 fine-grained 토큰을 쓸 수 없어서 classic 토큰을 쓴다. `public_repo` 권한은 봇이 모든 공개 저장소에 이슈를 쓸 수 있게 하므로, 다른 권한이 없는 전용 계정으로 만든다.
- 배포하기 전에 토큰으로 저장소를 읽어 보고, 토큰이 틀렸거나 이슈 기능이 꺼져 있으면 멈춘다.
- 토큰에 만료일이 있으면 GitHub가 답의 `GitHub-Authentication-Token-Expiration` 헤더에 만료 시각을 알려 준다([GitHub 공지](https://github.blog/changelog/2021-07-26-expiration-options-for-personal-access-tokens/)). 값의 모양은 공식 문서에 없어 `2027-01-05 09:00:00 +0900`과 `... UTC`를 모두 읽고, 읽지 못하면 받은 값을 경고로 남긴다. 14일 안에 만료되면 이슈를 만들 때마다 Workers 로그에 경고(warn)를 남긴다. 문의는 그대로 받는다. 경고를 보면 새 토큰을 만들어 시크릿을 바꾸고 다시 배포한다.

| 배포에 필요한 값 | 무엇 | 종류 |
|---|---|---|
| `INQUIRY_BOT_TOKEN` | 봇 계정의 classic 토큰. `public_repo` 권한만 준다. 개발과 운영이 함께 쓴다. | 시크릿 |
| `INQUIRY_REPO_DEV` | 개발 사이트의 문의를 올릴 저장소. 예: `봇아이디/시험용저장소` | 변수 |
