/* ============================================================
   Orbivyx — Shop Catalog
   Central configuration for cosmetics and OrbitPoints.
   ============================================================ */

"use strict";

const SHOP_CATALOG = [
  {id:"theme-pass-aurora",type:"theme",name:"Aurora Lab",rarity:"mythic",price:0,passIncluded:true,edition:{ro:"Cer polar · cristal viu",en:"Polar sky · living crystal"},colors:{primary:"#3d59b3",accent:"#087f75",primaryLight:"#8ca7ee",primaryDark:"#29448e",dark:{primary:"#a2baff",accent:"#80e5d0",primaryLight:"#c2d2ff",primaryDark:"#415ab2"}}},
  {id:"theme-pass-solstice",type:"theme",name:"Solstice",rarity:"mythic",price:0,passIncluded:true,edition:{ro:"Instrument solar · aur imperial",en:"Solar instrument · imperial gold"},colors:{primary:"#955027",accent:"#92563b",primaryLight:"#d4a36a",primaryDark:"#733922",dark:{primary:"#edbb82",accent:"#ffcf93",primaryLight:"#ffdfae",primaryDark:"#a55b36"}}},
  {id:"theme-pass-lucid",type:"theme",name:"Lucid Violet",rarity:"mythic",price:0,passIncluded:true,edition:{ro:"Prisme · geometrie iridescentă",en:"Prisms · iridescent geometry"},colors:{primary:"#6742b5",accent:"#a04a76",primaryLight:"#b39be9",primaryDark:"#513094",dark:{primary:"#c5abff",accent:"#f0b5d8",primaryLight:"#e3d4ff",primaryDark:"#7147b5"}}},
  {id:"theme-pass-aqua",type:"theme",name:"Deep Current",rarity:"mythic",price:0,passIncluded:true,edition:{ro:"Sonar · hărți abisale",en:"Sonar · abyssal charts"},colors:{primary:"#126b79",accent:"#127566",primaryLight:"#7bc5c6",primaryDark:"#105765",dark:{primary:"#85e2d9",accent:"#9df0c9",primaryLight:"#c4fff3",primaryDark:"#187b82"}}},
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
  {id:"op-500",sp:500,label:"500 OP",priceBani:499,currency:"RON",tier:"starter"},
  {id:"op-1500",sp:1500,label:"1.500 OP",priceBani:999,currency:"RON",tier:"popular"},
  {id:"op-3500",sp:3500,label:"3.500 OP",priceBani:1999,currency:"RON",tier:"boost"},
  {id:"op-8000",sp:8000,label:"8.000 OP",priceBani:3999,currency:"RON",tier:"value"}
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
  },
  mythic: {order:4,color:"#e45372"}
};

module.exports = {
  SHOP_CATALOG,
  SP_PACKAGES,
  PRO_PLANS,
  RARITIES
};