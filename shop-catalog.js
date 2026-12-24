/* ============================================================
   Orbivyx — Shop Catalog
   Central configuration for cosmetics and OrbitPoints.
   ============================================================ */

"use strict";

const SHOP_CATALOG = [
  {
    id: "theme-sunset",
    type: "theme",
    name: "Sunset",
    rarity: "common",
    price: 60,
    colors: {
      primary: "#f97316",
      accent: "#ec4899"
    }
  },
  {
    id: "theme-ocean",
    type: "theme",
    name: "Ocean",
    rarity: "common",
    price: 60,
    colors: {
      primary: "#06b6d4",
      accent: "#3b82f6"
    }
  },
  {
    id: "theme-forest",
    type: "theme",
    name: "Forest",
    rarity: "common",
    price: 60,
    colors: {
      primary: "#22c55e",
      accent: "#14b8a6"
    }
  },
  {
    id: "theme-rosegold",
    type: "theme",
    name: "Rose Gold",
    rarity: "common",
    price: 90,
    colors: {
      primary: "#e0a899",
      accent: "#c9895a"
    }
  },
  {
    id: "theme-neon",
    type: "theme",
    name: "Neon Nights",
    rarity: "rare",
    price: 150,
    colors: {
      primary: "#a855f7",
      accent: "#22d3ee"
    }
  },
    // ================= RARE =================

  {
    id: "theme-neptune",
    type: "theme",
    name: "Neptune",
    rarity: "rare",
    price: 220,
    colors: {
      primary: "#285cdb",
      accent: "#54bcff",
      primaryLight: "#a4d5ff",
      primaryDark: "#153d87"
    }
  },
  {
    id: "theme-sakura",
    type: "theme",
    name: "Sakura",
    rarity: "rare",
    price: 250,
    colors: {
      primary: "#d87eb9",
      accent: "#ffc1db",
      primaryLight: "#ffc1db",
      primaryDark: "#934b7b"
    }
  },
  {
    id: "theme-crimson-orbit",
    type: "theme",
    name: "Crimson Orbit",
    rarity: "rare",
    price: 300,
    colors: {
      primary: "#af254e",
      accent: "#ff6483",
      primaryLight: "#ff9aaf",
      primaryDark: "#62162d"
    }
  },

  // ================= EPIC =================

  {
    id: "theme-aurora",
    type: "theme",
    name: "Aurora",
    rarity: "epic",
    price: 550,
    colors: {
      primary: "#16856f",
      accent: "#5fffb5",
      primaryLight: "#9dffd6",
      primaryDark: "#135349"
    }
  },
  {
    id: "theme-solar-flare",
    type: "theme",
    name: "Solar Flare",
    rarity: "epic",
    price: 650,
    colors: {
      primary: "#c45519",
      accent: "#ffbf5b",
      primaryLight: "#ffd79b",
      primaryDark: "#843213"
    }
  },
  {
    id: "theme-quantum",
    type: "theme",
    name: "Quantum",
    rarity: "epic",
    price: 750,
    colors: {
      primary: "#168347",
      accent: "#39ff88",
      primaryLight: "#8affb5",
      primaryDark: "#125330"
    }
  },
  {
    id: "theme-obsidian",
    type: "theme",
    name: "Obsidian",
    rarity: "epic",
    price: 850,
    colors: {
      primary: "#626b79",
      accent: "#c5cbd5",
      primaryLight: "#dce1e8",
      primaryDark: "#303640"
    }
  },

  // ================= LEGENDARY =================

  {
    id: "theme-singularity",
    type: "theme",
    name: "Singularity",
    rarity: "legendary",
    price: 1800,
    colors: {
      primary: "#a65b2b",
      accent: "#ffc178",
      primaryLight: "#f5c990",
      primaryDark: "#63301d"
    }
  },
  {
    id: "theme-genesis",
    type: "theme",
    name: "Genesis",
    rarity: "legendary",
    price: 2000,
    colors: {
      primary: "#9474e8",
      accent: "#8ceaff",
      primaryLight: "#c5b5ff",
      primaryDark: "#4b468d"
    }
  },
  {
    id: "theme-celestial-crown",
    type: "theme",
    name: "Celestial Crown",
    rarity: "legendary",
    price: 2200,
    colors: {
      primary: "#8d7440",
      accent: "#e5c67a",
      primaryLight: "#f1ddb0",
      primaryDark: "#355a47"
    }
  },
  {
    id: "theme-cyber-protocol",
    type: "theme",
    name: "Cyber Protocol",
    rarity: "legendary",
    price: 2500,
    colors: {
      primary: "#008ca3",
      accent: "#39ff88",
      primaryLight: "#67ebf6",
      primaryDark: "#075064"
    }
  },
  {
    id: "frame-gold",
    type: "frame",
    name: "Cadru auriu avatar",
    rarity: "rare",
    price: 120
  }
];

const SP_PACKAGES = [
  { id: "pack-small", sp: 100, label: "100 OP" },
  { id: "pack-medium", sp: 300, label: "300 OP" },
  { id: "pack-large", sp: 700, label: "700 OP" }
];
const PRO_PLANS = [
  {
    id: "pro-day",
    name: "Pro 1 zi",
    price: 100,
    durationDays: 1
  },
  {
    id: "pro-week",
    name: "Pro 7 zile",
    price: 600,
    durationDays: 7
  },
  {
    id: "pro-month",
    name: "Pro 30 zile",
    price: 2000,
    durationDays: 30
  }
];

const RARITIES = {
  common: {
    order: 0,
    color: "#9098a8"
  },
  rare: {
    order: 1,
    color: "#529bfa"
  },
  epic: {
    order: 2,
    color: "#b47aff"
  },
  legendary: {
    order: 3,
    color: "#e9b64d"
  }
};

module.exports = {
  SHOP_CATALOG,
  SP_PACKAGES,
  PRO_PLANS,
  RARITIES
};