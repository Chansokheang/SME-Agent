// The owner's answer to the Chief: approve a click that books or pays, or say they've done their part.
// This window belongs to the extension, so the page the Chief is on can't press its buttons.

const id = new URLSearchParams(location.search).get("id");

chrome.storage.session.get("ask:" + id).then((found) => {
  const ask = found["ask:" + id];
  if (!ask) {
    document.getElementById("title").textContent = "This request is over.";
    document.querySelector(".row").hidden = true;
    return;
  }
  const approve = ask.kind === "approve";
  document.getElementById("title").textContent = approve ? "Approve this step?" : "Your turn in the Chief tab";
  document.getElementById("message").textContent = ask.message;
  document.getElementById("yes").textContent = approve ? "Approve" : "Done, hand it back";
  document.getElementById("no").textContent = approve ? "Don't do it" : "I can't do this";
  document.getElementById("hint").textContent = approve
    ? "Check the Chief tab first. Nothing happens until you approve."
    : "Do it in the Chief tab yourself (the Chief doesn't see what you type), then press Done. It waits up to 15 minutes.";
  const send = (answer) => chrome.runtime.sendMessage({ type: "answer", id, answer }).finally(() => window.close());
  document.getElementById("yes").onclick = () => send(approve ? "approved" : "done");
  document.getElementById("no").onclick = () => send("declined");
});
