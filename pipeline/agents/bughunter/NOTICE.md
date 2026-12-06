# Bug-hunter skills — attribution

The skill packs under `skills/` are vendored from **Claude-BugHunter** by Sachin Sharma
(https://github.com/elementalsouls/Claude-BugHunter), used under the MIT License (see `LICENSE`).

They are Agent Skills (`SKILL.md` = name + description frontmatter + Markdown): bug-bounty and
authorized web-application security-testing methodology, per-vuln-class detection patterns curated
from publicly disclosed HackerOne reports, validation gates, evidence hygiene and reporting templates.

Stackee writes the packs a team's bots use into the project workspace's `.claude/skills/` and gives
each bot an index of the ones it carries; the bot reads a skill in full only when its task calls for
it. Every bug-hunter team runs under one frame, stated in the skills themselves: testing is authorized
and scope-bounded, the deliverable is a reproducible finding for remediation (not a weaponized
exploit), and getting defects fixed is the point.
