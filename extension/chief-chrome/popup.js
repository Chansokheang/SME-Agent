const DEFAULT_SERVER = "ws://127.0.0.1:8001/api/owner-chrome/ws";
const $ = (id) => document.getElementById(id);

async function show() {
  const local = await chrome.storage.local.get({ token: "", server: DEFAULT_SERVER, paused: false });
  const session = await chrome.storage.session.get({ connected: false, problem: "" });
  $("status").textContent = local.paused
    ? "Paused: the Chief can't use this Chrome."
    : session.connected
      ? "Connected: the Chief can use this Chrome."
      : session.problem || "Not connected";
  $("status").className = "status " + (session.connected && !local.paused ? "on" : "off");
  $("pairing").hidden = Boolean(local.token) && session.connected;
  $("pause").textContent = local.paused ? "Resume" : "Pause";
  $("pause").hidden = !local.token;
  $("forget").hidden = !local.token;
  $("server").value = local.server;
}

$("save").onclick = async () => {
  const code = $("code").value.trim();
  if (!code) return;
  await chrome.storage.local.set({ token: code, paused: false });
  $("code").value = "";
  setTimeout(show, 1500);
};
$("pause").onclick = async () => {
  const { paused } = await chrome.storage.local.get({ paused: false });
  await chrome.storage.local.set({ paused: !paused });
  setTimeout(show, 300);
};
$("forget").onclick = async () => {
  await chrome.storage.local.remove("token");
  setTimeout(show, 300);
};
$("saveServer").onclick = async () => {
  const value = $("server").value.trim() || DEFAULT_SERVER;
  await chrome.storage.local.set({ server: value });
  setTimeout(show, 1500);
};
chrome.storage.onChanged.addListener(() => show());
show();
