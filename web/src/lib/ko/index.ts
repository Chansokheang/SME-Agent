/**
 * The Korean dictionary (lib/i18n.ts), one file per part of the app so each can be kept on its own:
 * the English words as they appear in the code -> Korean. A word with no entry shows in English.
 */
import * as board from "./board";
import * as chief from "./chief";
import * as database from "./database";
import * as makers from "./makers";
import * as owner from "./owner";
import * as settings from "./settings";
import * as setup from "./setup";
import * as shell from "./shell";
import * as stages from "./stages";
import * as team from "./team";

// setup first: a word another part also has keeps that part's Korean.
const parts = [setup, shell, chief, team, board, stages, makers, database, settings, owner];

export const KO: Record<string, string> = Object.assign({}, ...parts.map((p) => p.ko));
export const KO_PATTERNS: [RegExp, string][] = parts.flatMap((p) => p.patterns);
