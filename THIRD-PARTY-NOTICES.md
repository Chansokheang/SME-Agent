# Third-party notices

Stackee is released under the MIT License (see `LICENSE`). It includes or depends on the work
below, which keeps its own license.

## Included in this repository

| What | Where | Source | License |
|---|---|---|---|
| Bug-hunter skill packs | `pipeline/agents/bughunter/skills/` | [Claude-BugHunter](https://github.com/elementalsouls/Claude-BugHunter) by Sachin Sharma | MIT, see `pipeline/agents/bughunter/LICENSE` and `NOTICE.md` |
| Home page photos | `web/public/home/*.jpg` | [Unsplash](https://unsplash.com), one link per photo in `web/public/home/CREDITS.txt` | [Unsplash License](https://unsplash.com/license) |
| ERPNext compose file | `backend/app/erp_compose.yml` | Adapted from `pwd.yml` in [frappe_docker](https://github.com/frappe/frappe_docker) | MIT |

The Unsplash License lets anyone use the photos for free, but it does not allow selling them
unaltered or using them to build a competing photo service. Replace them if your use needs more.

## Installed as dependencies (not copied into this repository)

The Python packages (`backend/pyproject.toml`) and npm packages (`web/package.json`) are
installed from their registries under their own licenses: mostly MIT, BSD and Apache-2.0.
A few need a note:

- **GSAP** and **@gsap/react** use GSAP's own no-charge
  [Standard License](https://gsap.com/standard-license), not an OSI license.
- **psycopg** (LGPL-3.0) and **paramiko** (LGPL-2.1) are used as installed libraries and are not
  modified or bundled here.

Stackee also runs tools you install yourself, such as Claude Code, the Codex CLI, Docker and
Playwright's browsers. Each one has its own terms.

The ERP team starts the official [ERPNext](https://github.com/frappe/erpnext) Docker images
(`frappe/erpnext`, with MariaDB and Redis) on the owner's computer. ERPNext is GPL-3.0 and the
Frappe framework is MIT. Stackee does not copy or change their code: it runs the images
unmodified and talks to them over ERPNext's REST API.
