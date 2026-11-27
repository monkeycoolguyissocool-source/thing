// ballistics_config.js
export const AMMO_TYPES = {
  AP: {
    id: "AP",
    name: "Armor-Piercing (AP)",
    category: "kinetic",
    velocityMult: 1.0,
    massMult: 1.15,
    penMult: 1.0,
    dragPerMeter: 0.00035,
    spallCount: 5,
    spallSpreadDeg: 22,
    blastRadius: 0,
    blastDamage: 0,
    fuseDelayMs: 0,
    color: "#ffd166"
  },
  APHE: {
    id: "APHE",
    name: "AP High-Explosive (APHE)",
    category: "kinetic_he",
    velocityMult: 0.92,
    massMult: 1.1,
    penMult: 0.9,
    dragPerMeter: 0.0004,
    spallCount: 8,
    spallSpreadDeg: 28,
    blastRadius: 28,
    blastDamage: 140,
    fuseDelayMs: 65,
    color: "#ff9f1c"
  },
  APFSDS: {
    id: "APFSDS",
    name: "Fin-Stabilized Sabot (APFSDS)",
    category: "kinetic_rod",
    velocityMult: 1.75,
    massMult: 0.72,
    penMult: 1.55,
    dragPerMeter: 0.00012,
    spallCount: 16,
    spallSpreadDeg: 18,
    blastRadius: 0,
    blastDamage: 0,
    fuseDelayMs: 0,
    color: "#72efdd"
  },
  HEAT: {
    id: "HEAT",
    name: "High-Explosive Anti-Tank (HEAT)",
    category: "chemical_jet",
    velocityMult: 0.78,
    massMult: 0.85,
    penMult: 1.35,
    dragPerMeter: 0.00005, // Chemical jet unaffected by velocity drop-off
    spallCount: 12,
    spallSpreadDeg: 24,
    blastRadius: 34,
    blastDamage: 165,
    fuseDelayMs: 0,
    color: "#ff595e"
  },
  HE: {
    id: "HE",
    name: "High-Explosive (HE)",
    category: "explosive",
    velocityMult: 0.72,
    massMult: 1.0,
    penMult: 0.35,
    dragPerMeter: 0.00045,
    spallCount: 3,
    spallSpreadDeg: 40,
    blastRadius: 52,
    blastDamage: 240,
    fuseDelayMs: 0,
    color: "#ffca3a"
  },
  HESH: {
    id: "HESH",
    name: "HE Squash Head (HESH)",
    category: "spall_he",
    velocityMult: 0.76,
    massMult: 1.05,
    penMult: 0.55,
    dragPerMeter: 0.0003,
    spallCount: 22,
    spallSpreadDeg: 48,
    blastRadius: 30,
    blastDamage: 150,
    fuseDelayMs: 12,
    color: "#c77dff"
  }
};

export const ELEMENTAL_EFFECTS = {
  NONE: { id: "NONE", label: "Standard Steel", trailColor: null, impactElement: null },
  PYRO: { id: "PYRO", label: "Incendiary / Fire", trailColor: "#ff5400", impactElement: "fire" },
  CRYO: { id: "CRYO", label: "Cryo / Frost", trailColor: "#48cae4", impactElement: "ice" },
  VOLT: { id: "VOLT", label: "Arc / Lightning", trailColor: "#fee440", impactElement: "lightning" },
  ACID: { id: "ACID", label: "Corrosive / Acid", trailColor: "#80ed99", impactElement: "acid" }
};

// Material resistance profiles including Elements.js metals such as galvanized steel
export const MATERIAL_ARMOR = {
  galvanized_steel: {
    label: "Galvanized Steel",
    baseArmorMm: 58,      // Zinc coating + steel substrate
    density: 7.85,
    brittleness: 0.2,
    spallFactor: 1.15,
    ricochetBonus: 0.08,  // Slightly slicker zinc surface at shallow angles
    degradesTo: "rust"
  },
  steel: {
    label: "Rolled Steel",
    baseArmorMm: 65,
    density: 7.85,
    brittleness: 0.18,
    spallFactor: 1.2,
    ricochetBonus: 0.05,
    degradesTo: "rust"
  },
  titanium: {
    label: "Titanium Alloy",
    baseArmorMm: 88,
    density: 4.5,
    brittleness: 0.3,
    spallFactor: 1.35,
    ricochetBonus: 0.06,
    degradesTo: "molten_titanium"
  },
  iron: {
    label: "Cast Iron",
    baseArmorMm: 46,
    density: 7.2,
    brittleness: 0.55,
    spallFactor: 1.4,
    ricochetBonus: 0.02,
    degradesTo: "rust"
  },
  lead: {
    label: "Lead Block",
    baseArmorMm: 32,
    density: 11.34,
    brittleness: 0.05,
    spallFactor: 0.7,
    ricochetBonus: -0.04,
    degradesTo: "molten_lead"
  },
  stone: {
    label: "Stone / Concrete",
    baseArmorMm: 28,
    density: 2.4,
    brittleness: 0.85,
    spallFactor: 1.5,
    ricochetBonus: 0.0,
    degradesTo: "sand"
  },
  glass: {
    label: "Glass",
    baseArmorMm: 6,
    density: 2.5,
    brittleness: 0.98,
    spallFactor: 1.6,
    ricochetBonus: 0.04,
    degradesTo: "glass_shard"
  },
  wood: {
    label: "Timber",
    baseArmorMm: 10,
    density: 0.7,
    brittleness: 0.4,
    spallFactor: 0.5,
    ricochetBonus: -0.05,
    degradesTo: "charcoal"
  }
};

export const DIRECTION_PRESETS = {
  FORWARD: 0,
  RIGHT: 90,
  BACKWARD: 180,
  LEFT: 270
};

export function createDefaultModState() {
  return {
    caliberMm: 105, // 20mm to 183mm
    settings: {
      tracers: true,
      debugLines: true,
      ricochetPhysics: true
    },
    slots: [
      { id: 1, ammo: "AP", angleDeg: 0, element: "NONE" },
      { id: 2, ammo: "HEAT", angleDeg: 270, element: "PYRO" },
      { id: 3, ammo: "HE", angleDeg: 90, element: "VOLT" }
    ]
  };
}
