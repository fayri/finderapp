chrome.storage.session.get("run").then(({ run }) => {
  document.getElementById("s").textContent = !run ? "No search running." :
    `${run.state === "running" ? "Searching" : "Last search: " + run.state} · ${run.sent} of ${run.total} products sent to the page.`;
});
