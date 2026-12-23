# Daily Portfolio

국내·Global ETF 포트폴리오의 종가를 매일 갱신하고 워드(하나형식)로 내려받는 사이트.
종목·투자포인트·워드 양식은 **각자의 브라우저에만** 저장되며 저장소에는 시세만 올라갑니다.

## 처음 설치
1. 이 폴더의 내용을 `daily_portfolio` 저장소(Public, main 브랜치)에 올린다. `.github` 폴더 포함.
2. Settings > Pages > Deploy from a branch > main / `/docs`
3. Settings > Actions > General > Workflow permissions > Read and write permissions
4. Actions > Update prices > Run workflow > market = `all`
5. 사이트 > 설정·백업: `hana_template.docx` 올리기, `portfolio_seed.json` 가져오기
   (이 두 파일은 저장소에 올리지 않는다)

## GitHub 토큰 (지금 시세 받아오기 / cron-job.org)
Fine-grained token, 대상 저장소는 daily_portfolio 하나, 권한은 Actions: Read and write.

## cron-job.org (시간대 Asia/Seoul)
URL `https://api.github.com/repos/smg1127/daily_portfolio/actions/workflows/update.yml/dispatches`, 방식 POST
헤더 `Authorization: Bearer <토큰>`, `Accept: application/vnd.github+json`

| 시각 | 본문 |
|---|---|
| 평일 15:35 | `{"ref":"main","inputs":{"market":"kr"}}` (국내 후 미국도 확인) |
| 평일 08:00 | `{"ref":"main","inputs":{"market":"all"}}` |

## 매년 할 일
`docs/app.js`의 `HOLIDAYS`에 다음 해 KRX 휴장일 추가.
