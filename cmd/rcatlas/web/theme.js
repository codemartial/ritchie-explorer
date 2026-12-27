// The theme of a page and the storage of its settings. Atlas.theme(changed) calls
// changed with the theme that the reader selects, and without one when the system changes it.
(() => {
  const Atlas = (window.Atlas = window.Atlas || {});
  const store = Atlas.store = {
    get: (key) => { try { return localStorage.getItem(`rcatlas.${key}`); } catch { return null; } },
    set: (key, value) => { try { localStorage.setItem(`rcatlas.${key}`, value); } catch { /* the page works without storage */ } },
  };
  const themes = ["system", "light", "dark"], key = document.querySelector(".theme-key"), listeners = [];
  let theme = themes.includes(store.get("theme")) ? store.get("theme") : "system";
  const apply = () => {
    if (theme === "system") delete document.body.dataset.theme;
    else document.body.dataset.theme = theme;
    key.title = `Theme: ${theme}`;
    key.setAttribute("aria-label", `Theme: ${theme}`);
  };
  key.addEventListener("click", () => {
    theme = themes[(themes.indexOf(theme) + 1) % themes.length];
    store.set("theme", theme);
    apply();
    listeners.forEach((changed) => changed(theme));
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => listeners.forEach((changed) => changed()));
  Atlas.theme = (changed) => { listeners.push(changed); };
  apply();
})();
