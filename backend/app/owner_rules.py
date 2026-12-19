"""What the bots do on their own, what they ask the owner first, and what they never do: the list Settings
shows ("What needs your OK").

Each rule says how it's kept:
- "code": Stackee itself does it (a switch, a permission the bot doesn't have, a card that waits for the
  owner's press, a check that sends a question back to the owner). A bot can't get around it.
- "instructions": every bot is told, and the work is checked where it can be, but a bot could still get it
  wrong. Tell the lead if one does.
Keep this list true: when a rule changes in the code, change it here too (the tests name each place).
"""

from fastapi import APIRouter

router = APIRouter()

CODE, TOLD = "code", "instructions"


def _rule(text: str, detail: str, enforced: str) -> dict:
    return {"text": text, "detail": detail, "enforced": enforced}


OWN = [
    _rule("Plan your request and hand each part to the right bot",
          "The lead splits what you ask into tasks, runs them in order or side by side, and answers you when "
          "they're done.", CODE),
    _rule("Approve a bot's finished work, when you set that bot to approve automatically",
          "Each bot's approval switch is on the team view. Off: its work waits for you.", CODE),
    _rule("Settle a bot's small questions, when the bot approves automatically or you tell the lead to decide",
          "Wording, layout and other small choices. Business facts, permissions and how the system is built "
          "still come to you.", CODE),
    _rule("Search the web and read pages, for bots with web search on",
          "A switch per bot on the team view.", CODE),
    _rule("Look at websites and check your preview in their own browser",
          "A switch per bot. You can watch the browser live in the team chat.", CODE),
    _rule("Fix what the self-test finds, and test again",
          "The Build team runs a real browser through every page before it calls the website ready.", CODE),
    _rule("Put the website's changes online, only when Ship Bot approves automatically",
          "Otherwise going online waits for you (see below).", CODE),
]

ASK = [
    _rule("Sending any email or message for you",
          "Email, Gmail, KakaoTalk, Telegram, Slack and every other service you connect, also from a routine. Stackee "
          "shows you the exact message and sends it only after you approve. Invitations and shared files too, and when a bot presses Send on a website.", CODE),
    _rule("Approving each bot's work", "Unless you set that bot to approve automatically.", CODE),
    _rule("Putting your website online",
          "Ship Bot waits for your Allow, unless you set it to approve automatically.", CODE),
    _rule("Whether other programs reach the system through a separate API, and whether it takes payments",
          "Asked even when a bot has a recommendation. Stackee sends these questions back to you if the lead or a "
          "bot tries to settle them.", CODE),
    _rule("Whether people sign in, and who",
          "Asked up front with the plan, with the bot's recommendation.", TOLD),
    _rule("Installing or upgrading packages, deleting data, changing the database's structure, force-pushing",
          "When a bot asks about one of these, Stackee always passes the question to you.", CODE),
    _rule("Business facts only you know: prices, opening hours, your policies",
          "Bots ask instead of making them up.", TOLD),
    _rule("Signing in, CAPTCHAs, codes sent to your phone, payment details",
          "The bot hands its browser to you and says what to do. The Chief tells you at once, wherever you are.", TOLD),
    _rule("Anything on a real website that can't be undone",
          "Sending a form, posting, buying, deleting, accepting terms: the bot stops and waits for your OK in "
          "its browser.", TOLD),
    _rule("Merging a pull request", "Bots open it and fix it; only you merge it, from the team chat.", CODE),
    _rule("What the Chief does for you",
          "Making, renaming or removing a project, passing a message to a team, switching accounts: each waits "
          "on a card until you press it.", CODE),
    _rule("Turning on web search for a bot that has it off", "The lead asks; it doesn't turn it on itself.", CODE),
]

NEVER = [
    _rule("Type or guess your passwords", "Sign-ins are always handed to you.", TOLD),
    _rule("See your secret keys",
          "Keys are kept encrypted. Bots and chats never get the values, and a message that looks like it "
          "contains a key isn't sent.", CODE),
    _rule("Read your secret files on their Linux computer",
          ".env files, SSH keys and credential files are hidden from the computer bots work on.", CODE),
    _rule("Open the files you uploaded as raw data",
          "Bots see a masked profile of your data, never the uploads themselves.", CODE),
    _rule("Run code inside a web page, or send files from your computer to a website",
          "Those browser tools are taken away from every bot.", CODE),
    _rule("Change code with their Change code switch off",
          "Bots you made can't edit the code at all while it's off.", CODE),
    _rule("Merge their own pull requests", "No bot has a way to merge.", CODE),
    _rule("Copy another website's text, logo or photos", "They take ideas from several sites, never a copy.", TOLD),
    _rule("Put sample data or test accounts into your live database",
          "Only your own account goes online.", TOLD),
]


@router.get("/api/rules")
def rules() -> dict:
    return {"own": OWN, "ask": ASK, "never": NEVER}
