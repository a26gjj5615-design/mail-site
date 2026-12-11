# Moru Mail

Gmail 계정을 OAuth 2.0으로 연결하는 한국어 메일 클라이언트입니다. 받은편지함과 별표·보낸편지함·임시보관함·휴지통을 조회하고, 메일 검색·별표·읽음 처리·보관·휴지통 이동·전송을 지원합니다.

## 로컬 실행

1. Node.js 20 이상을 설치하고 `npm install`을 실행합니다.
2. Google Cloud Console에서 프로젝트를 만들고 **Gmail API**를 사용 설정합니다.
3. OAuth 동의 화면을 구성하고 OAuth 클라이언트 ID를 **웹 애플리케이션** 유형으로 생성합니다. 테스트 중이면 사용할 Google 계정을 테스트 사용자에 추가하세요.
4. 승인된 리디렉션 URI에 `http://localhost:3000/auth/google/callback`을 추가합니다.
5. `.env.example`을 `.env`로 복사한 뒤 Google OAuth client ID/secret을 입력하고, `SESSION_SECRET`에 32자 이상의 무작위 값을 설정합니다.
6. `npm start`를 실행하고 `http://localhost:3000`을 엽니다.

Google OAuth 동의 화면에서 Gmail 읽기/수정 및 전송 권한을 요청합니다. Gmail 관련 권한은 민감한 범위이며, 일반 사용자에게 배포하려면 Google의 앱 검증이 필요할 수 있습니다. 프로덕션에서는 HTTPS와 비밀 관리 기능이 있는 호스팅 환경변수를 사용하고 `GOOGLE_REDIRECT_URI`를 배포 주소에 맞추세요.

## 개인정보와 저장소

OAuth 토큰은 서버 세션에만 보관되며 브라우저에 전달하거나 저장소에 커밋하지 않습니다. `.env`는 Git에서 제외됩니다. 기본 세션 저장소는 서버 메모리를 사용하므로 단일 서버 프로세스 배포용입니다. 실제 서비스 운영 전에는 만료·암호화 정책이 있는 공유 세션 저장소를 구성하세요. 실제 Gmail 계정 연결을 위해 Google OAuth 환경변수를 직접 설정해야 합니다.
