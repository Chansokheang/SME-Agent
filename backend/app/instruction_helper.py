"""Turns the owner's brief idea of what a bot should do into clear extra instructions for it.

One short Claude call, with no tools, in an empty folder. It uses the bot's own Claude account
when one is set, else the active one.
"""

import os
import shutil
import subprocess
import tempfile

from . import claude_accounts, openai_accounts

PROMPT = """You write the extra instructions for one AI agent on a website-building team for small businesses.
The agent is "{name}", who {does}. The team lead and the other agents already handle everything else;
these instructions only add the owner's wishes for this agent.

The owner's idea, in their own words:
<idea>
{brief}
</idea>
{project}
Write the instructions the agent will follow:
- 4 to 8 short bullet points, each one a clear, concrete rule or preference (start each with "- ").
- Keep every wish the owner gave, and make vague ones specific and checkable.
- Add only what clearly follows from the idea; don't invent business facts (names, prices, addresses).
- Write in the same language as the owner's idea.
Answer with the bullet points only: no heading, no introduction, no closing remark."""

NO_TOOLS = "Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task,NotebookEdit,TodoWrite,PowerShell"


class HelperError(Exception):
    pass


def enhance(name: str, does: str, brief: str, project_name: str = "", account_id: str | None = None) -> str:
    from .runner import NESTED_SESSION_VARS, claude_binary

    prompt = PROMPT.format(name=name, does=does or "works on the website", brief=brief.strip(),
                           project=f'\nThe website: "{project_name}".\n' if project_name else "")
    if openai_accounts.is_openai(account_id):  # a bot on OpenAI gets its instructions written by it too
        from . import codex_runner

        try:
            return codex_runner.ask(prompt, openai_accounts.for_run(account_id)[0], timeout=120)
        except RuntimeError as exc:
            raise HelperError("OpenAI couldn't write the instructions this time. Try again.") from exc
    env = {k: v for k, v in os.environ.items() if k not in NESTED_SESSION_VARS}
    claude_accounts.run_env(env, claude_accounts.for_run(account_id))
    folder = tempfile.mkdtemp(prefix="gagesite-instructions-")
    try:
        out = subprocess.run(
            [claude_binary(), "-p", "--max-turns", "1", "--model", "sonnet", "--output-format", "text",
             "--setting-sources", "project", "--strict-mcp-config", "--disallowedTools", NO_TOOLS],
            input=prompt, cwd=folder, env=env, capture_output=True, text=True, encoding="utf-8",
            errors="replace", timeout=120,
        )
    except subprocess.TimeoutExpired:
        raise HelperError("Claude took too long. Try again in a moment.")
    except OSError:
        raise HelperError("Claude Code isn't available on this computer.")
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    text = (out.stdout or "").strip()
    if out.returncode != 0 or not text:
        detail = claude_accounts.scrub((out.stdout or "") + (out.stderr or "")).lower()
        if "limit" in detail:
            raise HelperError("This Claude account has reached its usage limit right now.")
        raise HelperError("Claude couldn't write the instructions this time. Try again.")
    return text
