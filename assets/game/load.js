const section = document.getElementById("skirmish");
const links = document.querySelectorAll('a[href="#skirmish"]');
const nearby = new IntersectionObserver(([entry]) => {
  if (entry.isIntersecting) load();
}, { rootMargin: "160px 0px" });

let game;
function load() {
  if (game) return game;
  nearby.disconnect();
  for (const link of links) link.removeEventListener("click", load);
  game = import("../skirmish.js").then(module => module.ready);
  game.catch(() => {
    section.querySelector("[data-info]").textContent = "The game could not load. Refresh the page to try again.";
  });
  return game;
}

if (location.hash === "#skirmish") {
  load();
} else {
  nearby.observe(section);
  for (const link of links) link.addEventListener("click", load);
}

// Agents can discover the tools without downloading a battlefield first.
const context = document.modelContext ?? navigator.modelContext;
if (context?.registerTool) {
  const { registerTools } = await import("./webmcp.js");
  registerTools(context, load);
}
