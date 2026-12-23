# 홍반 모아보기

매장관리와 배달앱·발주 사장님 사이트를 탭으로 모아 보는 윈도우·맥 프로그램(시험판).

## 받기
GitHub 저장소 → Actions → `desktop` → 가장 위의 성공한 실행 → 아래 Artifacts
- 매장 포스(윈도우): `hongban-view-windows-64bit` (실행이 안 되면 `hongban-view-windows-32bit`)
- 맥북(M1 이후): `hongban-view-mac-apple`
- 맥북(인텔): `hongban-view-mac-intel`

## 윈도우에서 실행
1. 받은 zip 오른쪽 클릭 → 압축 풀기 (예: `C:\hongban-view`)
2. 폴더 안 `hongban-view.exe` 두 번 클릭
3. "Windows의 PC 보호"가 뜨면 추가 정보 → 실행
4. 바탕화면 아이콘: `hongban-view.exe` 오른쪽 클릭 → 보내기 → 바탕 화면에 바로 가기 만들기

## 맥에서 실행
1. zip을 두 번 클릭해서 풀고 `hongban-view`를 응용 프로그램 폴더로 옮기기
2. 한 번 열면 막힘 → 시스템 설정 → 개인정보 보호 및 보안 → 아래의 "그래도 열기"

## 지키는 것
아이디·비밀번호 저장, 자동 로그인·클릭, 데이터 수집을 하지 않는다. 배달 주문 접수 프로그램은 건드리지 않는다.
사이트마다 로그인 보관함(`persist:<id>`)이 따로 있다. 개발: `npm install && npm start`.
