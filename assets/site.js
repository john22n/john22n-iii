document.getElementById("year").textContent = new Date().getFullYear();

document.addEventListener("keydown", (event) => {
  const target = event.target;
  const isEditing = target instanceof HTMLElement
    && (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));

  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
    && event.code === "KeyA" && !event.repeat && !isEditing) {
    event.preventDefault();
    window.location.assign("/admin");
  }
});

const ageName = document.getElementById("age-name");
const toast = document.getElementById("age-toast");
const ages = ["Dark Age", "Feudal Age", "Castle Age", "Imperial Age"];
let currentAge = 0;
let toastTimer;

function announce(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

// Like the game, ages only advance: scrolling back up keeps the highest age reached.
const ageObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      const age = ages.indexOf(entry.target.dataset.age);
      if (!entry.isIntersecting || age <= currentAge) return;
      currentAge = age;
      ageName.textContent = ages[age];
    });
  },
  { threshold: 0.1 },
);

document.querySelectorAll("[data-age]").forEach((section) => ageObserver.observe(section));

let typed = "";
document.addEventListener("keydown", (event) => {
  if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
  typed = (typed + event.key.toLowerCase()).slice(-6);
  if (typed !== "wololo") return;
  typed = "";
  const converted = document.body.classList.toggle("converted");
  announce(converted ? "Wololo! You have been converted." : "Wololo! Back to blue.");
});

document.querySelectorAll('a[href="/assets/john-noriega-resume.pdf"]').forEach((link) => {
  link.addEventListener("click", () => {
    fetch("/api/events/resume-click", { method: "POST", keepalive: true }).catch(() => {});
  });
});

const postList = document.getElementById("blog-posts");

function renderPosts(posts) {
  postList.replaceChildren();

  if (!posts.length) {
    const empty = document.createElement("p");
    empty.className = "blog-empty";
    empty.textContent = "No field notes yet.";
    postList.append(empty);
    return;
  }

  posts.forEach((post) => {
    const details = document.createElement("details");
    details.className = "post";

    const summary = document.createElement("summary");
    summary.className = "post-summary";

    const title = document.createElement("h3");
    title.textContent = post.title;

    const wordCount = post.content.trim().split(/\s+/).length;
    const meta = document.createElement("span");
    meta.className = "post-meta";
    meta.textContent = `${post.category} / ${Math.max(1, Math.ceil(wordCount / 200))} min read`;

    const body = document.createElement("div");
    body.className = "post-body";
    post.content.split(/\n\s*\n/).forEach((paragraphText) => {
      const paragraph = document.createElement("p");
      paragraph.textContent = paragraphText;
      body.append(paragraph);
    });

    summary.append(title, meta);
    details.append(summary, body);
    postList.append(details);
  });
}

async function loadPosts() {
  try {
    const response = await fetch("/api/posts");
    if (!response.ok) throw new Error("Could not load field notes.");
    renderPosts(await response.json());
  } catch {
    postList.innerHTML = '<p class="blog-empty">Field notes are unavailable right now.</p>';
  }
}

loadPosts();
