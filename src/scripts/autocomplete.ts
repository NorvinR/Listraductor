/**
 * Client-side behavior:
 *  - autocomplete under the search box (debounced, min 2 chars, last query wins)
 *  - part-of-speech tabs in results
 *  - pronunciation audio playback
 *  - "/" focuses search, Escape clears suggestions
 */

const form = document.getElementById("search-form") as HTMLFormElement | null;
const input = document.getElementById("search-input") as HTMLInputElement | null;
const list = document.getElementById("suggestions") as HTMLUListElement | null;

if (form && input && list) {
  let items: string[] = [];
  let active = -1;
  let controller: AbortController | null = null;
  let timer: number | undefined;

  const close = () => {
    items = [];
    active = -1;
    list.innerHTML = "";
    list.classList.add("hidden");
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  };

  const render = () => {
    list.innerHTML = "";
    items.forEach((s, i) => {
      const li = document.createElement("li");
      li.id = `suggestion-${i}`;
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", i === active ? "true" : "false");
      li.textContent = s;
      li.className =
        "cursor-pointer px-4 py-2 text-sm text-slate-800 dark:text-slate-100 " +
        (i === active ? "bg-gold/25" : "hover:bg-slate-100 dark:hover:bg-slate-800");
      li.addEventListener("mousedown", (e) => {
        e.preventDefault();
        choose(s);
      });
      list.appendChild(li);
    });
    if (items.length > 0) {
      list.classList.remove("hidden");
      input.setAttribute("aria-expanded", "true");
      if (active >= 0) input.setAttribute("aria-activedescendant", `suggestion-${active}`);
      else input.removeAttribute("aria-activedescendant");
    } else {
      close();
    }
  };

  const choose = (value: string) => {
    input.value = value;
    close();
    form.requestSubmit();
  };

  const fetchSuggestions = async (q: string) => {
    controller?.abort();
    controller = new AbortController();
    try {
      const res = await fetch(`/api/suggest?q=${encodeURIComponent(q)}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { suggestions?: string[] };
      if (input.value.trim() !== q) return; // stale response
      items = Array.isArray(data.suggestions) ? data.suggestions.slice(0, 12) : [];
      active = -1;
      render();
    } catch (err) {
      if ((err as Error).name !== "AbortError") close();
    }
  };

  input.addEventListener("input", () => {
    window.clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) {
      controller?.abort();
      close();
      return;
    }
    timer = window.setTimeout(() => void fetchSuggestions(q), 160);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && items.length > 0) {
      e.preventDefault();
      active = (active + 1) % items.length;
      render();
    } else if (e.key === "ArrowUp" && items.length > 0) {
      e.preventDefault();
      active = (active - 1 + items.length) % items.length;
      render();
    } else if (e.key === "Enter" && active >= 0 && items[active]) {
      e.preventDefault();
      choose(items[active]!);
    } else if (e.key === "Escape") {
      close();
    }
  });

  document.addEventListener("click", (e) => {
    if (!form.contains(e.target as Node)) close();
  });
}

// "/" focuses the search box; Escape clears it when it is empty and suggestions are closed.
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
  const target = e.target as HTMLElement | null;
  const tag = target?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
  if (!input) return;
  e.preventDefault();
  input.focus();
  input.select();
});

// Part-of-speech tabs.
document.addEventListener("click", (e) => {
  const btn = (e.target as Element | null)?.closest<HTMLElement>("[data-tab-target]");
  if (!btn) return;
  const root = btn.closest<HTMLElement>("[data-tabs]");
  if (!root) return;
  const targetId = btn.dataset.tabTarget;
  root.querySelectorAll<HTMLElement>("[data-tab-target]").forEach((b) => {
    b.setAttribute("aria-selected", b === btn ? "true" : "false");
  });
  root.querySelectorAll<HTMLElement>("[data-tab-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.id !== targetId);
  });
});

// Pronunciation audio.
let currentAudio: HTMLAudioElement | null = null;
document.addEventListener("click", (e) => {
  const btn = (e.target as Element | null)?.closest<HTMLElement>("[data-audio]");
  if (!btn) return;
  const url = btn.dataset.audio;
  if (!url) return;
  try {
    currentAudio?.pause();
    currentAudio = new Audio(url);
    void currentAudio.play().catch(() => {
      btn.setAttribute("title", "Audio could not be played (an internet connection is required)");
    });
  } catch {
    /* ignore */
  }
});
