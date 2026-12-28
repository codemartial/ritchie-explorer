// The Help button shows the help text, which every page contains in a template.
(() => {
  const button = document.querySelector(".help-button"), text = document.querySelector("#help-text");
  button.addEventListener("click", () => {
    const [d, head, body, close] = ["dialog", "header", "div", "button"].map((name) => document.createElement(name));
    d.className = "help";
    d.setAttribute("aria-label", "Help");
    body.className = "help-body";
    body.tabIndex = 0;
    body.autofocus = true;
    body.append(text.content.cloneNode(true));
    close.className = "key help-close";
    close.type = "button";
    close.textContent = "Close";
    head.append(...[body.querySelector("h1")].filter(Boolean), close);
    d.append(head, body);
    // The address of a program page holds its state after the #, so a link within the text only scrolls.
    for (const a of body.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href");
      if (href.startsWith("#")) a.addEventListener("click", (e) => { e.preventDefault(); body.querySelector(`#${CSS.escape(href.slice(1))}`)?.scrollIntoView(); });
      else Object.assign(a, { target: "_blank", rel: "noopener" });
    }
    close.addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("keydown", (e) => e.stopPropagation());
    d.addEventListener("close", () => { d.remove(); button.focus({ preventScroll: true }); });
    document.body.append(d);
    d.showModal();
  });
})();
