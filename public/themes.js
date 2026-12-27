/* ============================================================
   Orbivyx — Cosmetic Theme Engine
   ============================================================ */

"use strict";

window.OrbivyxThemes = (() => {
  const root = document.documentElement;
  let activeThemeSignature = null;
  let activeItem = null;
  const economy = () => root.dataset.visualPerformance === "eco";

  const managedVariables = [
    "--primary",
    "--accent",
    "--primary-light",
    "--primary-dark"
  ];
function createCrownParticles() {
  const container = document.getElementById("swipe-area");

  if (!container) return;
  if (container.querySelector(".crown-particles")) return;

  const layer = document.createElement("div");
  layer.className = "crown-particles";
  layer.setAttribute("aria-hidden", "true");

  const isMobile = window.matchMedia("(max-width: 859px)").matches;
  const particleCount = economy() ? 12 : isMobile ? 28 : 48;

  const fragment = document.createDocumentFragment();

  for (let i = 0; i < particleCount; i++) {
    const particle = document.createElement("span");
    const isSpark = i % 5 === 0;

    particle.className = isSpark ? "crown-spark" : "crown-dust";

    if (isSpark) {
      particle.textContent = "✦";
    }

    const size = isSpark
      ? 5 + Math.random() * 8
      : 1.5 + Math.random() * 2.4;

    const duration = 6 + Math.random() * 10;

    particle.style.setProperty("--crown-x", `${Math.random() * 100}%`);
    particle.style.setProperty("--crown-y", `${Math.random() * 100}%`);
    particle.style.setProperty("--crown-size", `${size}px`);
    particle.style.setProperty("--crown-duration", `${duration}s`);
    particle.style.setProperty("--crown-delay", `${-Math.random() * duration}s`);
    particle.style.setProperty("--crown-drift-x", `${Math.random() * 30 - 15}px`);
    particle.style.setProperty("--crown-drift-y", `${-10 - Math.random() * 28}px`);

    fragment.appendChild(particle);
  }

  layer.appendChild(fragment);
  container.prepend(layer);
}  
function createCyberInterface() {
  const container = document.getElementById("swipe-area");

  if (!container) return;
  if (container.querySelector(".cyber-circuit-layer")) return;

  const ns = "http://www.w3.org/2000/svg";

  const svg = document.createElementNS(ns, "svg");

  svg.setAttribute("class", "cyber-circuit-layer");
  svg.setAttribute("viewBox", "0 0 1000 1000");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");

  const isMobile = window.matchMedia(
    "(max-width: 859px)"
  ).matches;

  const paths = [
    "M30 0 V140 L110 220 V400 L35 475 V1000",
    "M970 0 V180 L880 270 V500 L960 580 V1000",
    "M280 0 V110 L370 200 H650 L740 290 V480",
    "M0 660 H130 L210 580 H420 L490 650 V1000",
    "M1000 740 H820 L730 650 H570 L520 700",
    "M550 0 V90 L470 170 V340 L560 430",
    "M0 370 H150 L220 300 H350",
    "M1000 120 H850 L780 190 H700",
    "M190 1000 V850 L270 770 H450",
    "M850 1000 V870 L760 780 H660"
  ];

  const activePaths = economy() ? paths.slice(0, 4) : isMobile ? paths.slice(0, 6) : paths;

  activePaths.forEach((route, index) => {
    const base = document.createElementNS(ns, "path");

    base.setAttribute("d", route);
    base.setAttribute("class", "cyber-circuit-base");

    svg.appendChild(base);
    if (economy()) return;

    const pulse = document.createElementNS(ns, "path");

    pulse.setAttribute("d", route);
    pulse.setAttribute("pathLength", "100");

    pulse.setAttribute(
      "class",
      index % 3 === 0
        ? "cyber-circuit-pulse green"
        : "cyber-circuit-pulse"
    );

    const duration = 4 + Math.random() * 7;

    pulse.style.setProperty(
      "--pulse-duration",
      `${duration}s`
    );

    pulse.style.setProperty(
      "--pulse-delay",
      `${-Math.random() * duration}s`
    );

    svg.appendChild(pulse);
  });

  container.prepend(svg);

  const hero = document.querySelector(
    "#tab-home .hero-card"
  );

  if (hero && !hero.querySelector(".cyber-reactor-core")) {
    const core = document.createElement("div");

    core.className = "cyber-reactor-core";
    core.setAttribute("aria-hidden", "true");

    hero.appendChild(core);
  }
}
function createGenesisStarfield() {
  const container = document.getElementById("swipe-area");

  if (!container) return;
  if (container.querySelector(".genesis-starfield")) return;

  const layer = document.createElement("div");

  layer.className = "genesis-starfield";
  layer.setAttribute("aria-hidden", "true");

  const isMobile = window.matchMedia(
    "(max-width: 859px)"
  ).matches;

  const starCount = economy() ? 16 : isMobile ? 45 : 85;

  const fragment = document.createDocumentFragment();

  for (let i = 0; i < starCount; i++) {
    const star = document.createElement("span");

    const isBrightStar = i % 4 === 0;

    star.className = isBrightStar
      ? "genesis-star"
      : "genesis-dust";

    if (isBrightStar) {
      star.textContent = "✦";
    }

    const size = isBrightStar
      ? 5 + Math.random() * 9
      : 1 + Math.random() * 1.8;

    const duration = 4 + Math.random() * 8;

    star.style.setProperty(
      "--star-x",
      `${Math.random() * 100}%`
    );

    star.style.setProperty(
      "--star-y",
      `${Math.random() * 100}%`
    );

    star.style.setProperty(
      "--star-size",
      `${size}px`
    );

    star.style.setProperty(
      "--star-duration",
      `${duration}s`
    );

    star.style.setProperty(
      "--star-delay",
      `${-Math.random() * duration}s`
    );

    star.style.setProperty(
      "--star-drift-x",
      `${Math.random() * 50 - 25}px`
    );

    star.style.setProperty(
      "--star-drift-y",
      `${-10 - Math.random() * 35}px`
    );

    fragment.appendChild(star);
  }

  layer.appendChild(fragment);
  container.prepend(layer);
}
  function reset() {
    window.OrbivyxMythicMotion?.stop?.();
    activeThemeSignature = null;
    activeItem = null;
    document.querySelector(".cyber-circuit-layer")?.remove();
document.querySelector(".cyber-reactor-core")?.remove();
    document.querySelector(".genesis-starfield")?.remove();
    document.querySelector(".crown-particles")?.remove();
    managedVariables.forEach((variable) => {
      root.style.removeProperty(variable);
    });

    root.removeAttribute("data-cosmetic-theme");
    root.removeAttribute("data-theme-rarity");
  }

 function apply(item) {

  if (!item || item.type !== "theme") {
    reset();
    return;
  }

  const signature = JSON.stringify({
    id: item.id,
    visualPerformance: root.dataset.visualPerformance || "full",
    rarity: item.rarity || "common",
    scheme: item.rarity==="mythic" ? root.dataset.theme : null,
    colors: item.colors || {}
  });

  if (
    activeThemeSignature === signature &&
    root.dataset.cosmeticTheme === item.id
  ) {
    return;
  }

  reset();

  activeThemeSignature = signature;
  activeItem = item;

  root.dataset.cosmeticTheme = item.id;
    root.dataset.themeRarity = item.rarity || "common";
    if (item.id === "theme-genesis") {
  createGenesisStarfield();
}
if (item.id === "theme-celestial-crown") {
  createCrownParticles();
}
if (item.id === "theme-cyber-protocol") {
  createCyberInterface();
}

    if (item.colors) {
      const colors = item.rarity==="mythic"&&root.dataset.theme==="dark"?{...item.colors,...item.colors.dark}:item.colors;

      const variables = {
        "--primary": colors.primary,
        "--accent": colors.accent,
        "--primary-light": colors.primaryLight || colors.accent,
        "--primary-dark": colors.primaryDark || colors.primary
      };

      Object.entries(variables).forEach(([key, value]) => {
        if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) {
          root.style.setProperty(key, value);
        }
      });
    }
    if(item.rarity==="mythic")window.OrbivyxMythicMotion?.apply?.(item.id);
  }
  /* ============================================================
   THEME ENGINE — PAGE VISIBILITY
   ============================================================ */

function updateAnimationVisibility() {
  root.classList.toggle(
    "orbivyx-background",
    document.hidden
  );
}

document.addEventListener(
  "visibilitychange",
  updateAnimationVisibility
);

updateAnimationVisibility();
document.addEventListener("orbivyx-visual-change", () => {
  if (activeItem) apply(activeItem);
});
  return { apply, reset, refresh:()=>{if(activeItem)apply(activeItem);} };
})();

