/** Korean for what reaches the owner (the Chief's brief, components/v2/BriefCard.tsx) and the "What needs
 *  your OK" settings (components/settings/OwnerRulesPanel.tsx, backend owner_rules.py). */
export const ko: Record<string, string> = {
  // The brief card
  "Needs you now": "지금 확인이 필요해요",
  "Your daily brief": "오늘의 브리핑",
  "{n} waiting": "대기 {n}",
  "{n} stopped": "멈춤 {n}",
  "{n} finished": "완료 {n}",
  "Waiting on you": "사장님을 기다리는 일",
  Stopped: "멈춘 일",
  Finished: "끝난 일",
  "Nothing is waiting on you, and nothing new happened.": "기다리는 일도, 새로 생긴 일도 없어요.",
  "And {n} more": "그 밖에 {n}개 더",
  "asks you": "의 질문",
  "has work ready for your review": "의 작업을 검토해 주세요",
  "waits for your OK in its browser": "가 브라우저에서 승인을 기다려요",
  "handed you its browser": "가 브라우저를 넘겼어요",
  "finished {n}": "{n}개 완료",
  "Your website is online": "웹사이트가 온라인에 올라갔어요",
  stopped: "멈췄어요",
  "and {n} more questions": "질문 {n}개 더",
  "The lead asks whether to turn on web search": "리드가 웹 검색을 켤지 물어요",
  "The lead asks whether to stop the current work first": "리드가 지금 하는 일을 먼저 멈출지 물어요",
  "The lead asks whether to start the work in line": "리드가 대기 중인 일을 시작할지 물어요",

  // Settings: What needs your OK
  "What needs your OK": "승인이 필요한 일",
  "What your bots do on their own, what they ask you first, and what they never do, even if asked.":
    "봇이 스스로 하는 일, 먼저 물어보는 일, 요청해도 절대 하지 않는 일이에요.",
  "Couldn't load the rules": "규칙을 불러오지 못했어요",
  "Bots do this on their own": "봇이 스스로 하는 일",
  "Bots ask you first": "봇이 먼저 물어보는 일",
  "Bots never do this, even if asked": "요청해도 봇이 절대 하지 않는 일",
  "Kept by Stackee": "Stackee가 지켜요",
  "Bots are told": "봇에게 지시됨",
  "\"Kept by Stackee\" means a bot can't get around it. \"Bots are told\" means every bot is told and its work is checked where it can be, but a bot could still get it wrong: tell its lead if one does.":
    "\"Stackee가 지켜요\"는 봇이 피해 갈 수 없다는 뜻이에요. \"봇에게 지시됨\"은 모든 봇이 지시를 받고 가능한 곳에서는 작업도 확인하지만, 봇이 실수할 수는 있다는 뜻이에요. 그런 일이 있으면 그 팀의 리드에게 알려 주세요.",
  "How the Chief tells you": "치프가 알려 드리는 방법",
  "A daily brief": "매일 브리핑",
  "What's waiting on you, what finished and what stopped, in the Chief's chat. No news, no brief.":
    "기다리는 일, 끝난 일, 멈춘 일을 치프 채팅으로 알려 드려요. 새 소식이 없으면 보내지 않아요.",
  "Time of the daily brief": "매일 브리핑 시간",
  "Tell me at once when a team is stuck on me": "팀이 저 때문에 멈추면 바로 알려 주기",
  "A question or a review that holds a team up (after a few minutes, when you're not on that project), and a bot waiting for you in its browser.":
    "팀을 멈추게 하는 질문이나 검토(그 프로젝트를 보고 있지 않을 때, 몇 분 뒤), 그리고 브라우저에서 사장님을 기다리는 봇이에요.",
  "Send me the brief now": "지금 브리핑 받기",
  "Every team's results, as they happen": "모든 팀의 결과를 바로 알려 주기",
  "Each task a bot finishes or stops on, in its own words, and the lead's answers, on a card in that project's colour.":
    "봇이 끝내거나 멈춘 작업을 봇의 말 그대로, 그리고 리드의 답변을 그 프로젝트 색의 카드로 보여 줘요.",
  "Team update": "팀 소식",
  "Team update · {n} results": "팀 소식 · 결과 {n}개",
  "Open project": "프로젝트 열기",
  "The lead answered you": "리드가 답했어요",
  "{name} finished": "{name} 완료",
  "{name} stopped": "{name} 멈춤",
  "Full answer": "답변 전체",
  "Sent to the Chief's chat": "치프 채팅으로 보냈어요",

  // The rules (backend owner_rules.py)
  "Plan your request and hand each part to the right bot": "요청을 계획하고 각 부분을 알맞은 봇에게 맡겨요",
  "The lead splits what you ask into tasks, runs them in order or side by side, and answers you when they're done.":
    "리드가 요청을 작업으로 나누고, 차례로 또는 동시에 진행한 뒤, 끝나면 답해 드려요.",
  "Approve a bot's finished work, when you set that bot to approve automatically": "자동 승인으로 설정한 봇의 작업은 스스로 승인해요",
  "Each bot's approval switch is on the team view. Off: its work waits for you.": "봇마다 승인 스위치가 팀 화면에 있어요. 꺼져 있으면 작업이 사장님을 기다려요.",
  "Settle a bot's small questions, when the bot approves automatically or you tell the lead to decide":
    "봇이 자동 승인이거나 리드에게 결정을 맡기면, 작은 질문은 스스로 정해요",
  "Wording, layout and other small choices. Business facts, permissions and how the system is built still come to you.":
    "문구, 배치 같은 작은 선택이에요. 사업 정보, 권한, 시스템을 만드는 방식은 여전히 사장님께 물어요.",
  "Search the web and read pages, for bots with web search on": "웹 검색이 켜진 봇은 웹을 검색하고 페이지를 읽어요",
  "A switch per bot on the team view.": "팀 화면에 봇마다 스위치가 있어요.",
  "Look at websites and check your preview in their own browser": "자기 브라우저로 웹사이트를 보고 미리보기를 확인해요",
  "A switch per bot. You can watch the browser live in the team chat.": "봇마다 스위치가 있어요. 팀 채팅에서 브라우저를 실시간으로 볼 수 있어요.",
  "Fix what the self-test finds, and test again": "자체 테스트에서 찾은 문제를 고치고 다시 테스트해요",
  "The Build team runs a real browser through every page before it calls the website ready.":
    "빌드 팀은 웹사이트가 준비됐다고 하기 전에 실제 브라우저로 모든 페이지를 확인해요.",
  "Put the website's changes online, only when Ship Bot approves automatically": "Ship Bot이 자동 승인일 때만 변경 사항을 온라인에 올려요",
  "Otherwise going online waits for you (see below).": "그 밖에는 온라인에 올리기 전에 사장님을 기다려요(아래 참고).",
  "Approving each bot's work": "각 봇의 작업 승인",
  "Unless you set that bot to approve automatically.": "그 봇을 자동 승인으로 설정하지 않았다면요.",
  "Putting your website online": "웹사이트를 온라인에 올리기",
  "Ship Bot waits for your Allow, unless you set it to approve automatically.": "자동 승인으로 설정하지 않았다면 Ship Bot이 허용을 기다려요.",
  "Whether other programs reach the system through a separate API, and whether it takes payments":
    "다른 프로그램이 별도 API로 시스템에 접근할지, 결제를 받을지",
  "Asked even when a bot has a recommendation. Stackee sends these questions back to you if the lead or a bot tries to settle them.":
    "봇에게 추천안이 있어도 물어요. 리드나 봇이 스스로 정하려 하면 Stackee가 질문을 사장님께 돌려보내요.",
  "Whether people sign in, and who": "로그인할지, 누가 로그인하는지",
  "Asked up front with the plan, with the bot's recommendation.": "계획 단계에서 봇의 추천과 함께 먼저 물어요.",
  "Installing or upgrading packages, deleting data, changing the database's structure, force-pushing":
    "패키지 설치·업그레이드, 데이터 삭제, 데이터베이스 구조 변경, 강제 푸시",
  "When a bot asks about one of these, Stackee always passes the question to you.": "봇이 이런 일을 물으면 Stackee가 항상 사장님께 질문을 넘겨요.",
  "Business facts only you know: prices, opening hours, your policies": "사장님만 아는 사업 정보: 가격, 영업시간, 정책",
  "Bots ask instead of making them up.": "봇이 지어내지 않고 물어봐요.",
  "Signing in, CAPTCHAs, codes sent to your phone, payment details": "로그인, CAPTCHA, 휴대폰 인증 코드, 결제 정보",
  "The bot hands its browser to you and says what to do. The Chief tells you at once, wherever you are.":
    "봇이 브라우저를 넘기고 할 일을 알려 드려요. 어디에 계시든 치프가 바로 알려 드려요.",
  "Anything on a real website that can't be undone": "실제 웹사이트에서 되돌릴 수 없는 일",
  "Sending a form, posting, buying, deleting, accepting terms: the bot stops and waits for your OK in its browser.":
    "양식 제출, 게시, 구매, 삭제, 약관 동의: 봇이 멈추고 브라우저에서 승인을 기다려요.",
  "Merging a pull request": "풀 리퀘스트 병합",
  "Bots open it and fix it; only you merge it, from the team chat.": "봇은 열고 고치기만 하고, 병합은 팀 채팅에서 사장님만 할 수 있어요.",
  "What the Chief does for you": "치프가 대신 하는 일",
  "Making, renaming or removing a project, passing a message to a team, switching accounts: each waits on a card until you press it.":
    "프로젝트 만들기, 이름 바꾸기, 삭제, 팀에 메시지 전달, 계정 전환: 모두 사장님이 카드를 누를 때까지 기다려요.",
  "Turning on web search for a bot that has it off": "꺼져 있는 봇의 웹 검색 켜기",
  "The lead asks; it doesn't turn it on itself.": "리드가 물어보고, 스스로 켜지 않아요.",
  "Type or guess your passwords": "비밀번호를 입력하거나 추측하기",
  "Sign-ins are always handed to you.": "로그인은 항상 사장님께 넘겨요.",
  "See your secret keys": "비밀 키 보기",
  "Keys are kept encrypted. Bots and chats never get the values, and a message that looks like it contains a key isn't sent.":
    "키는 암호화해서 보관해요. 봇과 채팅은 값을 받지 않고, 키가 들어 있는 것 같은 메시지는 보내지 않아요.",
  "Read your secret files on their Linux computer": "봇의 리눅스 컴퓨터에서 비밀 파일 읽기",
  ".env files, SSH keys and credential files are hidden from the computer bots work on.": ".env 파일, SSH 키, 인증 파일은 봇이 일하는 컴퓨터에서 숨겨져요.",
  "Open the files you uploaded as raw data": "올리신 파일을 원본 데이터로 열기",
  "Bots see a masked profile of your data, never the uploads themselves.": "봇은 가려진 데이터 요약만 보고, 올리신 파일 자체는 보지 않아요.",
  "Run code inside a web page, or send files from your computer to a website": "웹 페이지 안에서 코드를 실행하거나 컴퓨터의 파일을 웹사이트로 보내기",
  "Those browser tools are taken away from every bot.": "모든 봇에게서 그런 브라우저 도구를 빼 두었어요.",
  "Change code with their Change code switch off": "코드 변경 스위치가 꺼진 상태에서 코드 바꾸기",
  "Bots you made can't edit the code at all while it's off.": "꺼져 있는 동안 직접 만든 봇은 코드를 전혀 고칠 수 없어요.",
  "Merge their own pull requests": "자기 풀 리퀘스트 병합하기",
  "No bot has a way to merge.": "병합할 수 있는 봇은 없어요.",
  "Copy another website's text, logo or photos": "다른 웹사이트의 글, 로고, 사진 베끼기",
  "They take ideas from several sites, never a copy.": "여러 사이트에서 아이디어만 얻고, 베끼지 않아요.",
  "Put sample data or test accounts into your live database": "실제 데이터베이스에 샘플 데이터나 테스트 계정 넣기",
  "Only your own account goes online.": "사장님 계정만 온라인에 올라가요.",
};

export const patterns: [RegExp, string][] = [];
