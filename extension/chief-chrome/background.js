// Stackee Chief: the Chief's hands in the owner's own Chrome.
//
// Connects to Stackee (backend/app/owner_chrome.py) with the pairing code from Stackee Settings and does the
// Chief's steps there. What it holds to, whatever the Chief asks:
// - It works only in tabs the Chief opened (the tab group "Chief"), never the owner's other tabs.
// - It never types into password, card or one-time-code fields: the owner types those.
// - A click that sends, books, pays, orders or confirms waits for the owner's Approve in this extension's window.
// - It does nothing on Stackee's own pages: the owner's buttons there are the owner's.
// - Nothing runs while the owner has paused it (toolbar button).

const DEFAULT_SERVER = "ws://127.0.0.1:8001/api/owner-chrome/ws";
const VERSION = chrome.runtime.getManifest().version;
const ASK_WAIT = 15 * 60 * 1000;

let ws = null;
let retry = 0;
let line = Promise.resolve(); // the step before: one at a time
let asking = false; // the owner is reading what a click would do: nothing else happens on the page meanwhile
let own = ["http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:8001", "http://127.0.0.1:8001"]; // Stackee's pages (its welcome says)
const answers = new Map(); // ask id -> resolve

// ---------- connection ----------

async function prefs() {
  return chrome.storage.local.get({ token: "", server: DEFAULT_SERVER, paused: false });
}

async function setState(connected, problem) {
  await chrome.storage.session.set({ connected, problem: problem || "" });
  const { paused } = await prefs();
  await chrome.action.setBadgeText({ text: paused ? "II" : connected ? "ON" : "" });
  await chrome.action.setBadgeBackgroundColor({ color: paused ? "#64748b" : "#16a34a" });
}

async function connect() {
  const { token, server, paused } = await prefs();
  if (!token || paused) {
    if (ws) ws.close();
    await setState(false, !token ? "Not paired yet" : "Paused");
    return;
  }
  if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;
  let socket;
  try {
    socket = new WebSocket(server);
  } catch {
    await setState(false, "That Stackee address isn't valid");
    return;
  }
  ws = socket;
  socket.onopen = () => socket.send(JSON.stringify({ type: "hello", token, version: VERSION }));
  socket.onmessage = (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    if (msg.type === "welcome") {
      retry = 0;
      if (Array.isArray(msg.own)) own = [...own, ...msg.own.map(String)];
      setState(true, "");
    } else if (msg.type === "unpaired") {
      setState(false, "The pairing code isn't right. Make a new one in Stackee, Settings, Your Chrome.");
    } else if (msg.id && msg.do) {
      runStep(socket, msg);
    }
  };
  socket.onclose = (event) => {
    if (ws === socket) ws = null;
    setState(false, event.code === 4401 ? "The pairing code isn't right. Make a new one in Stackee, Settings, Your Chrome." : "Stackee isn't reachable");
    retry = Math.min(retry + 1, 6);
    setTimeout(connect, 1000 * 2 ** retry);
  };
}

setInterval(() => {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "ping" })); // also keeps this worker awake
}, 20000);
chrome.alarms.create("reconnect", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connect());
chrome.runtime.onStartup.addListener(() => connect());
chrome.runtime.onInstalled.addListener(() => connect());
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && (changes.token || changes.server || changes.paused)) {
    if (ws) ws.close();
    ws = null;
    connect();
  }
});
connect();

// ---------- steps ----------

function words(text) {
  return { content: [{ type: "text", text }] };
}

async function runStep(socket, msg) {
  const reply = (body) => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify({ id: msg.id, ...body }));
  const { paused } = await prefs();
  if (paused) return reply({ ok: false, error: "The owner paused the Chief in Chrome." });
  const step = STEPS[msg.do];
  if (!step) return reply({ ok: false, error: "Unknown step." });
  if (asking) return reply({ ok: false, error: "The owner is reading what your last click would do. Wait for that step's answer first." });
  const before = line;
  let over;
  line = new Promise((done) => (over = done));
  try {
    // A step that hasn't ended could still change the page: nothing runs beside it.
    const free = await Promise.race([before.then(() => true), new Promise((r) => setTimeout(r, 60000, false))]);
    if (!free) throw new Error("The last step is still running: the page may be showing a box only the owner can close. Tell them to look at the Chief's tab, and try again after.");
    if (asking) throw new Error("The owner is reading what your last click would do. Wait for that step's answer first.");
    reply({ ok: true, result: await step(msg.args || {}) });
  } catch (err) {
    reply({ ok: false, error: String((err && err.message) || err) });
  } finally {
    before.then(over);
  }
}

function ownPage(url, pages = own) {
  try {
    return pages.includes(new URL(url).origin);
  } catch {
    return false;
  }
}

async function chiefTab() {
  const { tabId } = await chrome.storage.session.get({ tabId: null });
  if (tabId == null) throw new Error("No Chief tab is open: use chrome_open first.");
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    throw new Error("The owner closed the Chief tab: use chrome_open again.");
  }
  // A link or a redirect can land there too.
  if (ownPage(tab.url)) throw new Error("That's Stackee itself, where only the owner presses buttons. Open another page with chrome_open.");
  return tab;
}

async function intoGroup(tabId) {
  const { groupId } = await chrome.storage.session.get({ groupId: null });
  let group = null;
  if (groupId != null) {
    try {
      await chrome.tabGroups.get(groupId);
      group = await chrome.tabs.group({ tabIds: [tabId], groupId });
    } catch {
      group = null;
    }
  }
  if (group == null) {
    group = await chrome.tabs.group({ tabIds: [tabId] });
    await chrome.tabGroups.update(group, { title: "Chief", color: "orange" });
  }
  await chrome.storage.session.set({ groupId: group });
}

async function settle(tabId) {
  for (let i = 0; i < 80; i++) {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === "complete") break;
    await new Promise((r) => setTimeout(r, 250));
  }
  await new Promise((r) => setTimeout(r, 700)); // pages keep drawing a moment after "complete"
}

async function inPage(tabId, kind, args) {
  const [out] = await chrome.scripting.executeScript({ target: { tabId }, func: pageStep, args: [kind, args || {}] });
  const result = out && out.result;
  if (result && result.error) throw new Error(result.error);
  return result;
}

// A long page comes in parts: part 1 is its top, and each answer says how many there are.
const TEXT_PART = 7000;
const ELEMENTS_PART = 250;

function pagePart(page, part) {
  const parts = Math.max(1, Math.ceil(page.text.length / TEXT_PART), Math.ceil(page.elements.length / ELEMENTS_PART));
  const n = Math.min(parts, Math.max(1, Math.floor(Number(part)) || 1));
  const text = page.text.slice((n - 1) * TEXT_PART, n * TEXT_PART);
  const elements = page.elements.slice((n - 1) * ELEMENTS_PART, n * ELEMENTS_PART);
  let more = "";
  if (n < parts) more = `\n\n(Part ${n} of ${parts}: chrome_read with part ${n + 1} for the rest.)`;
  else if (parts > 1) more = `\n\n(Part ${n} of ${parts}, the last.)`;
  return `Address: ${page.url}\nTitle: ${page.title}\n\nText:\n${text || "(none in this part)"}\n\nElements:\n${elements.join("\n") || "(none)"}${more}`;
}

async function readTab(tabId, part) {
  await chiefTab(); // where the step ended up
  return words(pagePart(await inPage(tabId, "read"), part));
}

async function askOwner(kind, message, tabId) {
  const id = crypto.randomUUID();
  await chrome.storage.session.set({ ["ask:" + id]: { kind, message } });
  if (tabId != null) {
    const tab = await chrome.tabs.get(tabId);
    await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }
  const win = await chrome.windows.create({ url: `ask.html?id=${id}`, type: "popup", width: 440, height: 320, focused: true });
  const answer = await new Promise((resolve) => {
    answers.set(id, resolve);
    const gone = (windowId) => {
      if (windowId === win.id) resolve("closed");
    };
    chrome.windows.onRemoved.addListener(gone);
    setTimeout(() => resolve("timeout"), ASK_WAIT);
  });
  answers.delete(id);
  await chrome.storage.session.remove("ask:" + id);
  chrome.windows.remove(win.id).catch(() => {});
  return answer;
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "answer" && answers.has(msg.id)) answers.get(msg.id)(msg.answer);
});

const STEPS = {
  async chrome_open({ url, new_tab }) {
    if (!/^https?:\/\//i.test(String(url || ""))) throw new Error("Open an http or https address.");
    let tab = null;
    if (!new_tab) tab = await chiefTab().catch(() => null);
    if (tab) {
      await chrome.tabs.update(tab.id, { url, active: true });
    } else {
      tab = await chrome.tabs.create({ url, active: true });
      await intoGroup(tab.id);
    }
    await chrome.storage.session.set({ tabId: tab.id });
    await settle(tab.id);
    return readTab(tab.id);
  },
  async chrome_read({ part }) {
    const tab = await chiefTab();
    return readTab(tab.id, part);
  },
  async chrome_click({ ref, why }) {
    const tab = await chiefTab();
    const el = await inPage(tab.id, "inspect", { ref });
    let approved = {};
    if (el.commit || el.sends) {
      const host = new URL(tab.url).hostname;
      const rest = el.written.length > 600 ? "... (read the rest on the page)" : "";
      const written = el.sends && el.written ? `\n\nThis sends:\n${el.written.slice(0, 600)}${rest}` : "";
      asking = true;
      const answer = await askOwner(
        "approve",
        `The Chief wants to click "${el.label || "a button without a name"}" on ${host}.${written}${why ? "\n\n" + String(why).slice(0, 400) : ""}`,
        tab.id,
      ).finally(() => (asking = false));
      if (answer !== "approved") return words("The owner didn't approve this click. Don't click it, and don't try again.");
      await chiefTab(); // still open, and still not Stackee's page
      approved = { label: el.label, all: el.all };
    }
    try {
      // The page is compared and clicked in one go, so nothing gets in between.
      const did = await inPage(tab.id, "click", { ref, ...approved });
      if (did && did.changed) {
        return words("Not clicked: the page changed before the click. Read it again, then click again so the owner is asked about what it says now.");
      }
    } catch (err) {
      if (!/frame|navigat|removed|closed/i.test(String(err && err.message))) throw err; // the click left the page: fine
    }
    await settle(tab.id);
    return readTab(tab.id);
  },
  async chrome_type({ ref, text, submit }) {
    const tab = await chiefTab();
    await inPage(tab.id, "type", { ref, text: String(text ?? ""), submit: Boolean(submit) });
    await settle(tab.id);
    return readTab(tab.id);
  },
  async chrome_select({ ref, option }) {
    const tab = await chiefTab();
    await inPage(tab.id, "select", { ref, option: String(option ?? "") });
    await settle(tab.id);
    return readTab(tab.id);
  },
  async chrome_scroll({ direction }) {
    const tab = await chiefTab();
    await inPage(tab.id, "scroll", { direction });
    await new Promise((r) => setTimeout(r, 500));
    return readTab(tab.id);
  },
  async chrome_back() {
    const tab = await chiefTab();
    await chrome.tabs.goBack(tab.id).catch(() => {});
    await settle(tab.id);
    return readTab(tab.id);
  },
  async chrome_screenshot() {
    const tab = await chiefTab();
    if (!tab.active) throw new Error("The Chief tab isn't the one showing in its window, so there's no picture of it.");
    const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "jpeg", quality: 60 });
    await chiefTab(); // still not Stackee's page
    return { content: [{ type: "image", data: url.split(",")[1], mimeType: "image/jpeg" }] };
  },
  async chrome_ask_owner({ message }) {
    const tab = await chiefTab().catch(() => null);
    const answer = await askOwner("take_over", String(message || "The Chief needs you in its tab."), tab ? tab.id : null);
    if (answer === "done") {
      return tab ? readTab(tab.id) : words("The owner says they're done.");
    }
    if (answer === "declined") return words("The owner says they can't do this. Don't do this step; say so in your reply.");
    return words("The owner didn't answer. Don't do this step; say in your reply what is waiting for them.");
  },
};

// ---------- in the page (runs in the Chief's tab; must stand alone) ----------

function pageStep(kind, args) {
  const COMMIT = /\b(book|booking|reserve|pay|purchase|buy|place order|order now|check ?out|confirm|complete|subscribe|submit order)\b|결제|예약|구매|주문|확정|신청/i;
  const SECRET = /pass ?word|passcode|card ?number|credit ?card|debit|\bcard\b|cvc|cvv|security code|expir|\botp\b|one.time|verification code|인증 ?번호|비밀 ?번호|카드/i;
  // Sending a message: the button's words, or (an icon) what the page calls it. The same rules as the bots' own
  // browser (backend/app/bot_browser.py, sending).
  const SEND = /\b(send|resend|tweet|publish|invite)\b|보내기|보내요|전송|발송|초대하기/i;
  const SEND_IF_WRITTEN = /^(post|reply|reply all|comment|submit|share|add comment|답장|답글|답글 달기|댓글|공유|등록|게시|제출|완료)$/i;
  const SEND_HINT = /send|submit|paper-?plane/i;
  const FINDS = /search|find|filter|검색|찾기/i;
  const textIn = (el) => (el.isContentEditable ? el.innerText : el.value) || "";
  const hintsOf = (el) => [el.getAttribute("aria-label"), el.getAttribute("placeholder"), el.title, el.name, el.id, el.getAttribute("role")].join(" ");
  const messageBox = (el) => {
    if (!el || FINDS.test(hintsOf(el)) || /combobox|searchbox/.test(el.getAttribute("role") || "") || el.name === "q" || el.type === "search") return false;
    if (el.isContentEditable || el.tagName === "TEXTAREA") return true;
    return el.tagName === "INPUT" && /message|chat|reply|comment|메시지|채팅|답글|댓글/i.test(hintsOf(el));
  };
  const written = () =>
    [...document.querySelectorAll('textarea,input,[contenteditable=""],[contenteditable="true"]')]
      .filter((el) => messageBox(el) && textIn(el).trim() && visible(el))
      .map((el) => textIn(el).trim())
      .join("\n");
  // Everything filled in on the page, to see that it's still what the owner read.
  const filledIn = () =>
    [location.href.split("#")[0], ...[...document.querySelectorAll('textarea,input,select,[contenteditable=""],[contenteditable="true"]')]
      .filter((el) => el.type !== "password" && visible(el))
      .map((el) => (/checkbox|radio/.test(el.type) ? String(el.checked) : textIn(el)))].join("\u0001");
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  const labelOf = (el) => {
    const tag = el.tagName;
    const type = (el.getAttribute("type") || "").toLowerCase();
    // A field is named by its label, never by what's typed in it (that may be a password or a card number).
    const field = (tag === "INPUT" && !["button", "submit", "reset"].includes(type)) || tag === "TEXTAREA";
    const labelled = field && el.labels && el.labels.length ? el.labels[0].innerText : "";
    const name = field
      ? el.getAttribute("aria-label") || labelled || el.getAttribute("placeholder") || el.title || el.getAttribute("name") || ""
      : el.getAttribute("aria-label") || el.innerText || (tag === "INPUT" ? el.value : "") || el.title || el.getAttribute("alt") || "";
    return name.replace(/\s+/g, " ").trim().slice(0, 80);
  };
  const secretField = (el) => {
    const hint = [el.type, el.name, el.id, el.getAttribute("autocomplete"), el.getAttribute("aria-label"), el.getAttribute("placeholder")].join(" ");
    return el.type === "password" || /cc-|one-time-code/.test(el.getAttribute("autocomplete") || "") || SECRET.test(hint);
  };
  const find = () => {
    const el = document.querySelector(`[data-stackee-ref="${Number(args.ref)}"]`);
    if (!el) throw new Error(`Element [${args.ref}] isn't on the page any more: chrome_read again.`);
    return el;
  };
  try {
    if (kind === "read") {
      document.querySelectorAll("[data-stackee-ref]").forEach((e) => e.removeAttribute("data-stackee-ref"));
      const sel =
        'a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=checkbox],[role=radio],[role=option],[role=menuitem],[role=combobox],[contenteditable="true"]';
      const items = [];
      let n = 0;
      for (const el of document.querySelectorAll(sel)) {
        if (n >= 1500) break;
        if (!visible(el)) continue;
        n += 1;
        el.setAttribute("data-stackee-ref", String(n));
        const tag = el.tagName.toLowerCase();
        const type = (el.getAttribute("type") || "").toLowerCase();
        const role =
          el.getAttribute("role") ||
          (tag === "a" ? "link" : tag === "select" ? "drop-down" : tag === "textarea" ? "text box" : tag === "input" ? (type === "checkbox" || type === "radio" ? type : ["button", "submit"].includes(type) ? "button" : "text box") : tag);
        let extra = "";
        if ((tag === "input" || tag === "textarea") && !["checkbox", "radio", "button", "submit"].includes(type)) {
          if (secretField(el)) extra = " (the owner types this)";
          else if (el.value) extra = ` value="${String(el.value).slice(0, 40)}"`;
        }
        if (tag === "select") extra = ` chosen="${(el.options[el.selectedIndex] || {}).text || ""}"`;
        if (type === "checkbox" || type === "radio") extra = el.checked ? " (checked)" : "";
        items.push(`[${n}] ${role} "${labelOf(el)}"${extra}`);
      }
      const text = ((document.body && document.body.innerText) || "").replace(/\n{3,}/g, "\n\n");
      return { url: location.href, title: document.title, text, elements: items };
    }
    // What pressing it does: its name, whether it sends or commits to something, and what's filled in now.
    const pressing = (el) => {
      const label = labelOf(el);
      const form = el.closest("form");
      const pressed = el.closest("button,a,[role=button],[role=menuitem]") || el;
      const named = label || labelOf(pressed);
      const words = written();
      const marks = [pressed, ...pressed.querySelectorAll("*")].map((e) => [e.id, e.getAttribute("class"), e.getAttribute("name"), e.getAttribute("data-testid"), e.getAttribute("data-icon")].join(" ")).join(" ");
      const field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !["button", "submit", "image"].includes(el.type) || el.isContentEditable;
      const sends = !field && ((named.length <= 60 && SEND.test(named)) || (Boolean(words) && (SEND_IF_WRITTEN.test(named) || (!named && SEND_HINT.test(marks)))));
      const submits = el.type === "submit" || (el.tagName === "BUTTON" && form && (el.type || "submit") === "submit");
      return { label: named, sends, written: words, all: filledIn(), commit: COMMIT.test(label) || (submits && form && [...form.elements].some((f) => f.tagName === "INPUT" && secretField(f) && f.type !== "password")) };
    };
    if (kind === "inspect") return pressing(find());
    if (kind === "click") {
      const el = find();
      const now = pressing(el);
      if (args.all === undefined ? now.sends || now.commit : now.all !== args.all || now.label !== args.label) return { changed: true };
      el.scrollIntoView({ block: "center" });
      el.click();
      return { ok: true };
    }
    if (kind === "type") {
      const el = find();
      if (secretField(el)) throw new Error("This is a password, card or code field: the owner types it. Use chrome_ask_owner.");
      el.scrollIntoView({ block: "center" });
      el.focus();
      if (el.isContentEditable) {
        document.execCommand("selectAll", false);
        document.execCommand("insertText", false, args.text);
      } else {
        if (typeof el.select === "function") el.select();
        if (!document.execCommand("insertText", false, args.text) || el.value !== args.text) {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, args.text);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (args.submit) {
        const form = el.form;
        const button = form && form.querySelector('button[type=submit],input[type=submit],button:not([type])');
        if (messageBox(el)) {
          throw new Error("Typed, but Enter wasn't pressed: here it sends the message. Click the page's Send button instead, so the owner approves it; with no such button, use chrome_ask_owner so the owner presses Enter.");
        }
        if (button && (COMMIT.test(labelOf(button)) || SEND.test(labelOf(button)) || (written() && SEND_IF_WRITTEN.test(labelOf(button))))) {
          throw new Error(`Submitting this form presses "${labelOf(button)}": click that button instead, so the owner approves it.`);
        }
        for (const type of ["keydown", "keypress", "keyup"]) {
          el.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true }));
        }
        if (form && typeof form.requestSubmit === "function") form.requestSubmit();
      }
      return { ok: true };
    }
    if (kind === "select") {
      const el = find();
      if (el.tagName !== "SELECT") throw new Error(`[${args.ref}] isn't a drop-down: click it, then click the option.`);
      const want = String(args.option).trim().toLowerCase();
      const i = [...el.options].findIndex((o) => o.text.trim().toLowerCase() === want || o.value.toLowerCase() === want);
      if (i < 0) throw new Error(`No option "${args.option}" in [${args.ref}].`);
      el.selectedIndex = i;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return { ok: true };
    }
    if (kind === "scroll") {
      window.scrollBy({ top: (args.direction === "up" ? -1 : 1) * window.innerHeight * 0.8 });
      return { ok: true };
    }
    throw new Error("Unknown step.");
  } catch (err) {
    return { error: String((err && err.message) || err) };
  }
}

if (typeof module !== "undefined") module.exports = { pageStep, pagePart, ownPage }; // for the tests (node)
