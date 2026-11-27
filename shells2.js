/**
 * ============================================================================
 * SANDBOXELS MOD: BALLISTIC ARSENAL (ballistic_arsenal.js)
 * Realistic Tank Ballistics, Penetration Mechanics, Directional Firing & U-Menu
 * ============================================================================
 * Modules:
 *  1. ConfigState      - Live slot configurations, global toggles, caliber math
 *  2. MaterialArmorDB  - Runtime elements.js inspection + RHA profiles (incl. galvanized_steel)
 *  3. BallisticsEngine - Projectile spawning, sub-stepping, drag, normals, ricochet & pen
 *  4. TerminalEffects  - Spall cones, APHE fuses, HE/HEAT blasts, elemental payloads
 *  5. ArsenalElements  - Sandboxels Category, Rotatable Turret element, Firing Tool
 *  6. DebugRenderer    - renderPostPixel trajectory, normal & penetration overlays
 *  7. SettingsUI       - U-key toggled HTML/CSS interactive settings GUI
 * ============================================================================
 */

(function () {
    "use strict";

    if (window.BallisticArsenal && window.BallisticArsenal.initialized) {
        return;
    }

    /* ========================================================================
     * MODULE 1: AMMUNITION SPECS & LIVE CONFIGURATION STATE
     * ======================================================================== */
    const AMMO_SPECS = {
        AP: {
            label: "AP (Armor-Piercing)",
            color: "#ffd166",
            baseVelocity: 920,
            refMass105: 14.0,
            kPen: 0.44,
            drag: 0.0028,
            gravityFactor: 0.09,
            ricochetAngle: 65,
            spallCount: 3,
            spallSpread: 0.22,
            isChemical: false,
            hasFuse: false,
            isHesh: false,
            isSabot: false,
            blastScale: 0.0
        },
        APHE: {
            label: "APHE (AP High-Explosive)",
            color: "#ff9f1c",
            baseVelocity: 840,
            refMass105: 14.8,
            kPen: 0.39,
            drag: 0.0031,
            gravityFactor: 0.10,
            ricochetAngle: 65,
            spallCount: 4,
            spallSpread: 0.30,
            isChemical: false,
            hasFuse: true,
            fuseTicks: 3,
            isHesh: false,
            isSabot: false,
            blastScale: 0.72
        },
        APFSDS: {
            label: "APFSDS (Fin-Stabilized Sabot)",
            color: "#72efdd",
            baseVelocity: 1680,
            refMass105: 4.2,
            kPen: 1.28,
            drag: 0.0009,
            gravityFactor: 0.02,
            ricochetAngle: 78,
            spallCount: 11,
            spallSpread: 0.45,
            isChemical: false,
            hasFuse: false,
            isHesh: false,
            isSabot: true,
            blastScale: 0.0
        },
        HEAT: {
            label: "HEAT (High-Explosive Anti-Tank)",
            color: "#ff4d6d",
            baseVelocity: 760,
            refMass105: 11.5,
            kPen: 3.85,
            drag: 0.0035,
            gravityFactor: 0.12,
            ricochetAngle: 74,
            spallCount: 6,
            spallSpread: 0.18,
            isChemical: true,
            hasFuse: false,
            isHesh: false,
            isSabot: false,
            blastScale: 0.55
        },
        HE: {
            label: "HE (High-Explosive)",
            color: "#ef233c",
            baseVelocity: 680,
            refMass105: 15.5,
            kPen: 0.12,
            drag: 0.0040,
            gravityFactor: 0.15,
            ricochetAngle: 75,
            spallCount: 12,
            spallSpread: 1.40,
            isChemical: false,
            hasFuse: false,
            isHesh: false,
            isSabot: false,
            blastScale: 1.45
        },
        HESH: {
            label: "HESH (High-Explosive Squash Head)",
            color: "#c77dff",
            baseVelocity: 650,
            refMass105: 13.2,
            kPen: 0.08,
            drag: 0.0042,
            gravityFactor: 0.16,
            ricochetAngle: 82,
            spallCount: 14,
            spallSpread: 0.65,
            isChemical: false,
            hasFuse: false,
            isHesh: true,
            isSabot: false,
            blastScale: 0.85
        }
    };

    const ELEMENTAL_EFFECTS = [
        { id: "none", label: "Standard Ballistic" },
        { id: "fire", label: "Incendiary (Fire)" },
        { id: "plasma", label: "Plasma Infusion" },
        { id: "lightning", label: "Arc Shock (Lightning)" },
        { id: "acid", label: "Corrosive (Acid)" },
        { id: "molten_iron", label: "Thermite (Molten Iron)" },
        { id: "liquid_nitrogen", label: "Cryo Burst (Liq. N2)" }
    ];

    const ConfigState = {
        turretHeadingDeg: 0,
        fireCooldownTicks: 10,
        showTracers: true,
        showDebugLines: true,
        enableRicochet: true,
        enableDrag: true,
        activeSlotIndex: 0,
        slots: [
            {
                name: "Slot 1 (Left Flank)",
                enabled: true,
                ammoType: "AP",
                caliber: 75,
                directionPreset: "Left",
                angleOffset: -90,
                customElement: "none"
            },
            {
                name: "Slot 2 (Main Gun)",
                enabled: true,
                ammoType: "HEAT",
                caliber: 120,
                directionPreset: "Forward",
                angleOffset: 0,
                customElement: "plasma"
            },
            {
                name: "Slot 3 (Right Flank)",
                enabled: true,
                ammoType: "HE",
                caliber: 105,
                directionPreset: "Right",
                angleOffset: 90,
                customElement: "fire"
            },
            {
                name: "Slot 4 (Rear / Auxiliary)",
                enabled: false,
                ammoType: "APFSDS",
                caliber: 125,
                directionPreset: "Backward",
                angleOffset: 180,
                customElement: "none"
            }
        ]
    };

    /**
     * Scales projectile mass, velocity, visual radius, and 0-deg RHA penetration
     * dynamically from caliber (20-183 mm) and selected ammunition class.
     */
    function computeDerivedBallistics(slot) {
        const spec = AMMO_SPECS[slot.ammoType] || AMMO_SPECS.AP;
        const d = Math.max(20, Math.min(183, Number(slot.caliber) || 105));
        const ratio = d / 105;
        const massKg = spec.refMass105 * Math.pow(ratio, 3);
        const velocity = spec.baseVelocity * (0.92 + 0.08 * Math.sqrt(ratio));
        const visualRadius = Math.max(1, Math.round(d / 45));

        let penMm;
        if (spec.isChemical) {
            penMm = spec.kPen * d;
        } else {
            const densityTerm = Math.sqrt(massKg / (Math.pow(d, 3) * 1e-6));
            penMm = spec.kPen * d * densityTerm * Math.pow(velocity / 1000, 1.43);
        }

        return {
            spec,
            caliber: d,
            massKg,
            velocity,
            visualRadius,
            basePenMm: penMm
        };
    }

    /* ========================================================================
     * MODULE 2: MATERIAL ARMOR DATABASE (elements.js + galvanized_steel)
     * ======================================================================== */
    const MaterialArmorDB = {
        profiles: {},
        defaults: { rhaPerPx: 14, brittleness: 0.25, spallFactor: 0.5, zincCoated: false },

        overrides: {
            tungsten:         { rhaPerPx: 112, brittleness: 0.85, spallFactor: 0.85, zincCoated: false },
            diamond:          { rhaPerPx: 125, brittleness: 0.96, spallFactor: 0.95, zincCoated: false },
            invar:            { rhaPerPx: 86,  brittleness: 0.32, spallFactor: 0.80, zincCoated: false },
            steel:            { rhaPerPx: 75,  brittleness: 0.28, spallFactor: 0.90, zincCoated: false },
            galvanized_steel: { rhaPerPx: 78,  brittleness: 0.30, spallFactor: 0.92, zincCoated: true  },
            titanium:         { rhaPerPx: 68,  brittleness: 0.40, spallFactor: 0.75, zincCoated: false },

            iron:             { rhaPerPx: 54,  brittleness: 0.45, spallFactor: 0.85, zincCoated: false },
            nickel:           { rhaPerPx: 52,  brittleness: 0.30, spallFactor: 0.75, zincCoated: false },
            bronze:           { rhaPerPx: 44,  brittleness: 0.35, spallFactor: 0.70, zincCoated: false },
            brass:            { rhaPerPx: 40,  brittleness: 0.32, spallFactor: 0.65, zincCoated: false },
            copper:           { rhaPerPx: 34,  brittleness: 0.12, spallFactor: 0.45, zincCoated: false },
            aluminum:         { rhaPerPx: 26,  brittleness: 0.20, spallFactor: 0.60, zincCoated: false },
            zinc:             { rhaPerPx: 22,  brittleness: 0.48, spallFactor: 0.55, zincCoated: true  },
            silver:           { rhaPerPx: 24,  brittleness: 0.15, spallFactor: 0.40, zincCoated: false },
            gold:             { rhaPerPx: 20,  brittleness: 0.08, spallFactor: 0.25, zincCoated: false },
            tin:              { rhaPerPx: 14,  brittleness: 0.18, spallFactor: 0.30, zincCoated: false },
            lead:             { rhaPerPx: 16,  brittleness: 0.05, spallFactor: 0.20, zincCoated: false },

            concrete:         { rhaPerPx: 24,  brittleness: 0.78, spallFactor: 0.90, zincCoated: false },
            brick:            { rhaPerPx: 18,  brittleness: 0.82, spallFactor: 0.85, zincCoated: false },
            rock:             { rhaPerPx: 28,  brittleness: 0.75, spallFactor: 0.80, zincCoated: false },
            glass:            { rhaPerPx: 8,   brittleness: 0.98, spallFactor: 1.00, zincCoated: false },
            wood:             { rhaPerPx: 6,   brittleness: 0.35, spallFactor: 0.35, zincCoated: false },
            wall:             { rhaPerPx: 9999,brittleness: 0.95, spallFactor: 0.00, zincCoated: false, indestructible: true }
        },

        buildFromElements() {
            if (typeof elements !== "object" || !elements) return;
            for (const id of Object.keys(elements)) {
                const el = elements[id];
                if (!el) continue;

                const override = this.overrides[id];
                if (override) {
                    const runtimeHard = typeof el.hardness === "number" ? el.hardness : null;
                    this.profiles[id] = {
                        ...override,
                        hardness: runtimeHard !== null ? runtimeHard : (override.indestructible ? 1 : 0.65)
                    };
                    continue;
                }

                // Dynamic fallback derived from loaded elements.js attributes
                const state = el.state || "solid";
                const hardness = typeof el.hardness === "number" ? el.hardness : (state === "solid" ? 0.35 : 0.02);
                const density = typeof el.density === "number" ? el.density : (state === "solid" ? 2000 : 1000);

                let rhaPerPx = 4;
                if (state === "solid") {
                    rhaPerPx = Math.max(4, Math.round((hardness * 55) + (density / 450)));
                } else if (state === "liquid") {
                    rhaPerPx = Math.max(1.5, density / 900);
                } else {
                    rhaPerPx = 0.25;
                }

                this.profiles[id] = {
                    rhaPerPx,
                    hardness,
                    brittleness: Math.min(0.95, hardness * 0.7),
                    spallFactor: state === "solid" ? 0.55 : 0.05,
                    zincCoated: id.includes("galvanized"),
                    indestructible: Boolean(el.insulate && hardness >= 1 && id === "wall")
                };
            }
        },

        get(id) {
            return this.profiles[id] || this.defaults;
        }
    };

    /* ========================================================================
     * MODULE 3 & 4: GRID HELPERS, BALLISTICS ENGINE & TERMINAL EFFECTS
     * ======================================================================== */
    const activeProjectiles = [];
    const activeSpall = [];
    const debugEvents = [];
    let currentTick = 0;
    let lastToolFireTick = -999;

    function resolveValidElement(...candidates) {
        if (typeof elements !== "object" || !elements) return null;
        for (const id of candidates) {
            if (id && elements[id]) return id;
        }
        return null;
    }

    function safeOutOfBounds(x, y) {
        if (typeof outOfBounds === "function") return outOfBounds(x, y);
        const w = typeof width === "number" ? width : 100;
        const h = typeof height === "number" ? height : 100;
        return x < 0 || y < 0 || x >= w || y >= h;
    }

    function getPixelAt(x, y) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (safeOutOfBounds(ix, iy)) return null;
        if (typeof pixelMap !== "undefined" && pixelMap[ix]) {
            return pixelMap[ix][iy] || null;
        }
        return null;
    }

    function safeDeletePixel(x, y) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (safeOutOfBounds(ix, iy)) return;
        const p = getPixelAt(ix, iy);
        if (p && typeof deletePixel === "function") {
            deletePixel(ix, iy);
        }
    }

    function safeCreatePixel(elemId, x, y, props) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (safeOutOfBounds(ix, iy)) return null;
        if (typeof elements === "undefined" || !elements[elemId]) return null;
        if (typeof isEmpty === "function" && !isEmpty(ix, iy, false, false)) return null;
        if (typeof createPixel === "function") {
            createPixel(elemId, ix, iy);
            const created = getPixelAt(ix, iy);
            if (created && props) Object.assign(created, props);
            return created;
        }
        return null;
    }

    /**
     * Estimates outward surface normal at (ix, iy) using a 5x5 neighborhood.
     */
    function estimateSurfaceNormal(ix, iy, vx, vy) {
        let nx = 0;
        let ny = 0;
        for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -2; dy <= 2; dy++) {
                if (dx === 0 && dy === 0) continue;
                const px = ix + dx;
                const py = iy + dy;
                const p = getPixelAt(px, py);
                const prof = p ? MaterialArmorDB.get(p.element) : null;
                const isSolid = p && elements[p.element] && elements[p.element].state === "solid" && prof.rhaPerPx >= 4;
                if (!isSolid) {
                    const distSq = dx * dx + dy * dy;
                    nx += dx / distSq;
                    ny += dy / distSq;
                }
            }
        }
        const len = Math.hypot(nx, ny);
        if (len < 1e-4) {
            const vLen = Math.hypot(vx, vy) || 1;
            return { nx: -vx / vLen, ny: -vy / vLen };
        }
        return { nx: nx / len, ny: ny / len };
    }

    function applyCustomElementPayload(elemId, x, y, radius) {
        if (!elemId || elemId === "none") return;
        const validElem = resolveValidElement(
            elemId,
            elemId === "molten_iron" ? "magma" : null,
            "fire"
        );
        if (!validElem) return;

        const r = Math.max(1, Math.min(4, Math.round(radius)));
        for (let dx = -r; dx <= r; dx++) {
            for (let dy = -r; dy <= r; dy++) {
                if (dx * dx + dy * dy > r * r) continue;
                const tx = Math.round(x + dx);
                const ty = Math.round(y + dy);
                if (safeOutOfBounds(tx, ty)) continue;
                if (Math.random() < 0.55) {
                    const existing = getPixelAt(tx, ty);
                    if (!existing) {
                        safeCreatePixel(validElem, tx, ty);
                    } else if (validElem === "acid" && existing.element !== "wall") {
                        if (typeof changePixel === "function") changePixel(existing, "acid", false);
                    }
                }
            }
        }
    }

    function spawnSpallCone(x, y, dirX, dirY, count, spreadRad, speedPx, preferredElem) {
        const baseAngle = Math.atan2(dirY, dirX);
        const spallElem = resolveValidElement(preferredElem, "metal_scrap", "iron", "fire");
        for (let i = 0; i < count; i++) {
            const angle = baseAngle + (Math.random() - 0.5) * 2 * spreadRad;
            const spd = speedPx * (0.45 + Math.random() * 0.65);
            activeSpall.push({
                x: x + Math.cos(angle) * 0.6,
                y: y + Math.sin(angle) * 0.6,
                vx: Math.cos(angle) * spd,
                vy: Math.sin(angle) * spd,
                life: 6 + Math.floor(Math.random() * 8),
                elem: spallElem,
                color: spallElem === "zinc" ? "#c9e4de" : "#ffbe0b"
            });
        }
    }

    /**
     * Ablates zinc coating on galvanized_steel upon high-energy impact,
     * emitting zinc/smoke vapor and un-galvanizing adjacent pixels into steel.
     */
    function triggerGalvanizedReaction(ix, iy, highHeat) {
        if (typeof elements === "undefined" || !elements.steel) return;
        for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
                const neighbor = getPixelAt(ix + dx, iy + dy);
                if (neighbor && neighbor.element === "galvanized_steel" && Math.random() < (highHeat ? 0.65 : 0.30)) {
                    if (typeof changePixel === "function") {
                        changePixel(neighbor, "steel", false);
                    }
                    neighbor.temp = Math.max(neighbor.temp || 20, 480);
                }
            }
        }
        if (Math.random() < 0.75) {
            const sparkElem = resolveValidElement("zinc", "smoke", "fire");
            if (sparkElem) safeCreatePixel(sparkElem, ix, iy - 1, { temp: 950 });
        }
    }

    function triggerBlast(x, y, radius, customElem) {
        const ix = Math.round(x);
        const iy = Math.round(y);
        if (safeOutOfBounds(ix, iy)) return;

        const fireElem = (customElem && customElem !== "none")
            ? resolveValidElement(customElem, "fire")
            : "fire";

        if (typeof explodeAt === "function") {
            explodeAt(ix, iy, Math.max(2, Math.round(radius)), fireElem || "fire");
        }
        applyCustomElementPayload(customElem, ix, iy, Math.max(1, radius * 0.6));
    }

    /**
     * Launches projectiles for all enabled directional slots from (ox, oy).
     */
    function fireVolley(ox, oy, baseHeadingDeg) {
        const heading = typeof baseHeadingDeg === "number" ? baseHeadingDeg : ConfigState.turretHeadingDeg;

        for (let i = 0; i < ConfigState.slots.length; i++) {
            const slot = ConfigState.slots[i];
            if (!slot.enabled) continue;

            const derived = computeDerivedBallistics(slot);
            const launchDeg = heading + (Number(slot.angleOffset) || 0);
            const rad = (launchDeg * Math.PI) / 180;
            const dirX = Math.cos(rad);
            const dirY = Math.sin(rad);

            const speedCellsPerTick = Math.max(1.8, derived.velocity / 115);
            const startX = ox + dirX * 1.6;
            const startY = oy + dirY * 1.6;

            activeProjectiles.push({
                id: Math.random().toString(36).slice(2, 8),
                slotIndex: i,
                ammoType: slot.ammoType,
                spec: derived.spec,
                caliber: derived.caliber,
                massKg: derived.massKg,
                muzzleVelocityMs: derived.velocity,
                velocityMs: derived.velocity,
                penBudgetMm: derived.basePenMm,
                radius: derived.visualRadius,
                customElement: slot.customElement,
                x: startX,
                y: startY,
                vx: dirX * speedCellsPerTick,
                vy: dirY * speedCellsPerTick,
                distancePx: 0,
                fuseArmed: false,
                fuseRemaining: derived.spec.fuseTicks || 0,
                trail: [{ x: startX, y: startY }],
                alive: true,
                ricochetsLeft: 2
            });

            if (derived.spec.isSabot) {
                spawnSpallCone(startX, startY, dirX, dirY, 2, 0.35, speedCellsPerTick * 0.45, "metal_scrap");
            }

            safeCreatePixel("fire", startX, startY, { temp: 850 });
        }
    }

    function recordDebugEvent(x, y, nx, ny, label, color) {
        if (!ConfigState.showDebugLines) return;
        debugEvents.push({ x, y, nx, ny, label, color, ttl: 45 });
        if (debugEvents.length > 60) debugEvents.shift();
    }

    function handlePixelImpact(proj, pixel, ix, iy) {
        const elId = pixel.element;
        const elDef = (typeof elements !== "undefined" && elements[elId]) ? elements[elId] : null;
        if (!elDef) return false;

        if (elDef.state === "gas") return false;

        const mat = MaterialArmorDB.get(elId);
        const speed = Math.hypot(proj.vx, proj.vy) || 1;
        const dirX = proj.vx / speed;
        const dirY = proj.vy / speed;

        const { nx, ny } = estimateSurfaceNormal(ix, iy, proj.vx, proj.vy);
        const cosTheta = Math.max(0.05, Math.abs(dirX * nx + dirY * ny));
        const thetaDeg = Math.acos(Math.min(1, cosTheta)) * (180 / Math.PI);

        // 1. Ricochet Check
        const ricochetThresh = proj.spec.ricochetAngle;
        if (ConfigState.enableRicochet && !proj.spec.isHesh && proj.ricochetsLeft > 0 && thetaDeg >= ricochetThresh) {
            const ricochetProb = Math.min(0.95, 0.35 + ((thetaDeg - ricochetThresh) / 25) * 0.6);
            if (Math.random() < ricochetProb) {
                const dot = proj.vx * nx + proj.vy * ny;
                proj.vx = (proj.vx - 2 * dot * nx) * 0.72;
                proj.vy = (proj.vy - 2 * dot * ny) * 0.72;
                proj.velocityMs *= 0.72;
                proj.ricochetsLeft--;

                proj.x = ix + nx * 1.2;
                proj.y = iy + ny * 1.2;

                if (!proj.spec.isChemical) {
                    proj.penBudgetMm *= 0.58;
                }
                safeCreatePixel("fire", ix + nx, iy + ny, { temp: 700 });
                recordDebugEvent(ix, iy, nx, ny, `RICOCHET ${thetaDeg.toFixed(0)}°`, "#ffd166");
                return true;
            }
        }

        // 2. Effective Resistance vs Current Penetration
        const effArmorMm = mat.rhaPerPx / cosTheta;
        let currentPenMm = proj.penBudgetMm;
        if (!proj.spec.isChemical) {
            const velRatio = Math.max(0.15, proj.velocityMs / proj.muzzleVelocityMs);
            currentPenMm = proj.penBudgetMm * Math.pow(velRatio, 0.65);
        }

        // 3. HESH: Exterior squash detonation + rear-face spall transmission
        if (proj.spec.isHesh) {
            const blastRad = Math.max(2, (proj.caliber / 35) * proj.spec.blastScale);
            triggerBlast(ix, iy, blastRad, proj.customElement);
            const maxWaveDepth = Math.max(2, Math.round(proj.caliber / 28));
            let exitedBack = false;
            for (let step = 1; step <= maxWaveDepth; step++) {
                const sx = Math.round(ix + dirX * step);
                const sy = Math.round(iy + dirY * step);
                const sp = getPixelAt(sx, sy);
                if (!sp) {
                    spawnSpallCone(sx, sy, dirX, dirY, proj.spec.spallCount, proj.spec.spallSpread, 2.2, "metal_scrap");
                    recordDebugEvent(sx, sy, nx, ny, "HESH SPALL", "#c77dff");
                    exitedBack = true;
                    break;
                }
                if (MaterialArmorDB.get(sp.element).indestructible) break;
            }
            if (!exitedBack) {
                recordDebugEvent(ix, iy, nx, ny, "HESH SQUASH", "#c77dff");
            }
            proj.alive = false;
            return true;
        }

        // 4. HE: Immediate surface splash blast
        if (proj.ammoType === "HE") {
            const blastRad = Math.max(3, (proj.caliber / 26) * proj.spec.blastScale);
            triggerBlast(ix, iy, blastRad, proj.customElement);
            spawnSpallCone(ix, iy, -nx, -ny, proj.spec.spallCount, proj.spec.spallSpread, 2.0, "fire");
            recordDebugEvent(ix, iy, nx, ny, `HE BLAST R${blastRad.toFixed(0)}`, "#ef233c");
            proj.alive = false;
            return true;
        }

        // 5. Indestructible Barrier Check
        if (mat.indestructible) {
            recordDebugEvent(ix, iy, nx, ny, "BLOCKED (WALL)", "#adb5bd");
            proj.alive = false;
            return true;
        }

        // 6. Galvanized Steel Coating Reaction
        if (mat.zincCoated) {
            triggerGalvanizedReaction(ix, iy, proj.spec.isChemical || proj.velocityMs > 1100);
        }

        // 7. Penetration Outcome Evaluation
        if (currentPenMm > effArmorMm * 1.15) {
            // CLEAN PENETRATION
            const remaining = Math.max(0, currentPenMm - effArmorMm);
            proj.penBudgetMm = remaining;
            const retainRatio = Math.max(0.25, remaining / Math.max(1, currentPenMm));
            proj.vx *= (0.45 + 0.55 * retainRatio);
            proj.vy *= (0.45 + 0.55 * retainRatio);
            proj.velocityMs *= (0.50 + 0.50 * retainRatio);

            if (elDef.breakInto && Math.random() < 0.25 && typeof changePixel === "function") {
                changePixel(pixel, elDef.breakInto, false);
            } else {
                safeDeletePixel(ix, iy);
            }

            if (proj.radius >= 2) {
                for (let b = -1; b <= 1; b += 2) {
                    const bx = Math.round(ix - dirY * b);
                    const by = Math.round(iy + dirX * b);
                    const bp = getPixelAt(bx, by);
                    if (bp && !MaterialArmorDB.get(bp.element).indestructible && Math.random() < 0.65) {
                        safeDeletePixel(bx, by);
                    }
                }
            }

            const spallMat = elDef.breakInto || (mat.zincCoated ? "zinc" : "metal_scrap");
            spawnSpallCone(
                ix + dirX, iy + dirY, dirX, dirY,
                Math.max(1, Math.round(proj.spec.spallCount * mat.spallFactor)),
                proj.spec.spallSpread, 2.4, spallMat
            );
            applyCustomElementPayload(proj.customElement, ix + dirX, iy + dirY, 1);

            if (proj.spec.hasFuse && !proj.fuseArmed) {
                proj.fuseArmed = true;
                proj.fuseRemaining = proj.spec.fuseTicks;
            }

            if (proj.spec.isChemical) {
                proj.penBudgetMm *= 0.80;
            }

            recordDebugEvent(ix, iy, nx, ny, `PEN (${currentPenMm.toFixed(0)}>${effArmorMm.toFixed(0)})`, "#06d6a0");
            return false;
        }

        if (currentPenMm >= effArmorMm * 0.75) {
            // PARTIAL PENETRATION
            safeDeletePixel(ix, iy);
            spawnSpallCone(ix + dirX, iy + dirY, dirX, dirY, 2, 0.35, 1.4, "fire");

            if (proj.spec.hasFuse) {
                const apheRad = Math.max(2, (proj.caliber / 32) * proj.spec.blastScale);
                triggerBlast(ix, iy, apheRad, proj.customElement);
            } else if (proj.spec.isChemical) {
                triggerBlast(ix, iy, Math.max(2, proj.caliber / 45), proj.customElement);
            } else {
                const scrap = resolveValidElement("metal_scrap", "iron", "fire");
                if (scrap) safeCreatePixel(scrap, ix, iy, { temp: 1100 });
            }

            recordDebugEvent(ix, iy, nx, ny, `PARTIAL (${currentPenMm.toFixed(0)}~${effArmorMm.toFixed(0)})`, "#f77f00");
            proj.alive = false;
            return true;
        }

        // SHATTER OR STOP
        const highVelBrittle = !proj.spec.isChemical && proj.velocityMs > 850 && mat.brittleness >= 0.45;
        if (highVelBrittle) {
            spawnSpallCone(ix + nx, iy + ny, nx, ny, 5, 0.85, 1.8, "metal_scrap");
            safeCreatePixel("fire", ix + nx, iy + ny, { temp: 900 });
            recordDebugEvent(ix, iy, nx, ny, `SHATTER (${currentPenMm.toFixed(0)}<${effArmorMm.toFixed(0)})`, "#e63946");
        } else {
            if (proj.spec.isChemical) {
                triggerBlast(ix, iy, Math.max(2, proj.caliber / 48), proj.customElement);
            } else {
                pixel.temp = Math.min(2500, (pixel.temp || 20) + 320);
                safeCreatePixel("fire", ix + nx, iy + ny, { temp: 650 });
            }
            recordDebugEvent(ix, iy, nx, ny, `STOPPED (${currentPenMm.toFixed(0)}<${effArmorMm.toFixed(0)})`, "#8d99ae");
        }

        proj.alive = false;
        return true;
    }

    function stepBallisticsSimulation() {
        currentTick++;

        for (let i = activeProjectiles.length - 1; i >= 0; i--) {
            const p = activeProjectiles[i];
            if (!p.alive) {
                activeProjectiles.splice(i, 1);
                continue;
            }

            if (ConfigState.enableDrag && !p.spec.isChemical) {
                const dragMult = Math.max(0.92, 1 - p.spec.drag * 12);
                p.vx *= dragMult;
                p.vy *= dragMult;
                p.velocityMs *= dragMult;
            }
            p.vy += p.spec.gravityFactor;

            const stepDist = Math.hypot(p.vx, p.vy);
            const subSteps = Math.max(1, Math.ceil(stepDist * 1.5));
            const dx = p.vx / subSteps;
            const dy = p.vy / subSteps;

            for (let s = 0; s < subSteps; s++) {
                p.x += dx;
                p.y += dy;
                p.distancePx += Math.hypot(dx, dy);

                if (safeOutOfBounds(Math.round(p.x), Math.round(p.y))) {
                    p.alive = false;
                    break;
                }

                if (p.fuseArmed) {
                    p.fuseRemaining--;
                    if (p.fuseRemaining <= 0) {
                        const apheRad = Math.max(3, (p.caliber / 28) * p.spec.blastScale);
                        triggerBlast(p.x, p.y, apheRad, p.customElement);
                        recordDebugEvent(p.x, p.y, 0, -1, "APHE DETONATE", "#ff9f1c");
                        p.alive = false;
                        break;
                    }
                }

                const hitPixel = getPixelAt(p.x, p.y);
                if (hitPixel) {
                    const halted = handlePixelImpact(p, hitPixel, Math.round(p.x), Math.round(p.y));
                    if (halted || !p.alive) break;
                }

                if (p.customElement !== "none" && Math.random() < 0.25) {
                    const trailElem = resolveValidElement(
                        p.customElement,
                        p.customElement === "molten_iron" ? "magma" : null
                    );
                    if (trailElem) safeCreatePixel(trailElem, p.x - dx * 2, p.y - dy * 2);
                }
            }

            if (p.trail.length > 14) p.trail.shift();
            p.trail.push({ x: p.x, y: p.y });

            if (!p.alive || p.velocityMs < 40) {
                activeProjectiles.splice(i, 1);
            }
        }

        for (let i = activeSpall.length - 1; i >= 0; i--) {
            const sp = activeSpall[i];
            sp.life--;
            sp.vy += 0.08;
            sp.x += sp.vx;
            sp.y += sp.vy;

            const ix = Math.round(sp.x);
            const iy = Math.round(sp.y);
            if (safeOutOfBounds(ix, iy) || sp.life <= 0) {
                activeSpall.splice(i, 1);
                continue;
            }

            const target = getPixelAt(ix, iy);
            if (target) {
                const tMat = MaterialArmorDB.get(target.element);
                if (!tMat.indestructible && tMat.rhaPerPx < 25) {
                    safeDeletePixel(ix, iy);
                    sp.vx *= 0.55;
                    sp.vy *= 0.55;
                } else {
                    target.temp = Math.min(2000, (target.temp || 20) + 180);
                    if (sp.elem) safeCreatePixel(sp.elem, ix - Math.sign(sp.vx), iy - Math.sign(sp.vy), { temp: 800 });
                    activeSpall.splice(i, 1);
                }
            }
        }

        for (let i = debugEvents.length - 1; i >= 0; i--) {
            debugEvents[i].ttl--;
            if (debugEvents[i].ttl <= 0) debugEvents.splice(i, 1);
        }
    }

    /* ========================================================================
     * MODULE 5: SANDBOXELS ELEMENTS & TOOLS (Turret + Firing Tool)
     * ======================================================================== */
    function registerSandboxelsContent() {
        if (typeof categories === "object") {
            categories.ballistics = {
                name: "Ballistics",
                color: "#ff9f1c"
            };
        }

        if (typeof elements === "object") {
            elements.ballistic_turret = {
                color: ["#495057", "#6c757d", "#343a40"],
                behavior: typeof behaviors !== "undefined" ? behaviors.WALL : undefined,
                category: "ballistics",
                state: "solid",
                density: 7850,
                hardness: 0.85,
                desc: "Ballistic Turret: Fires all enabled directional ammo slots. Press U to configure.",
                tick: function (pixel) {
                    if (typeof pixel.fireTimer !== "number") pixel.fireTimer = 0;
                    pixel.fireTimer++;
                    if (pixel.fireTimer >= Math.max(8, ConfigState.fireCooldownTicks * 2)) {
                        pixel.fireTimer = 0;
                        fireVolley(pixel.x, pixel.y, ConfigState.turretHeadingDeg);
                    }
                }
            };
        }

        if (typeof tools === "object") {
            tools.ballistic_fire = {
                name: "Fire Ballistics",
                color: "#ff4d6d",
                category: "ballistics",
                cooldown: 10,
                canPlace: false,
                desc: "Fires all enabled directional ammunition slots from cursor. Press U for settings.",
                tool: function (pixel) {
                    if (currentTick - lastToolFireTick < ConfigState.fireCooldownTicks) return false;
                    lastToolFireTick = currentTick;
                    fireVolley(pixel.x, pixel.y, ConfigState.turretHeadingDeg);
                    return false;
                }
            };
        }
    }

    /**
     * Allows Fire Ballistics tool to launch from empty air on left-click as well
     * as on occupied pixels.
     */
    function attachCanvasEmptyAirFire() {
        const canvas = document.getElementById("game") || document.querySelector("canvas");
        if (!canvas) return;

        canvas.addEventListener("mousedown", (e) => {
            if (e.button !== 0) return;
            if (typeof currentElement === "undefined" || currentElement !== "ballistic_fire") return;
            if (currentTick - lastToolFireTick < ConfigState.fireCooldownTicks) return;

            const rect = canvas.getBoundingClientRect();
            const scale = (typeof pixelSize === "number" && pixelSize > 0) ? pixelSize : 5;
            const gx = Math.floor(((e.clientX - rect.left) * (canvas.width / rect.width)) / scale);
            const gy = Math.floor(((e.clientY - rect.top) * (canvas.height / rect.height)) / scale);
            if (!safeOutOfBounds(gx, gy)) {
                lastToolFireTick = currentTick;
                fireVolley(gx, gy, ConfigState.turretHeadingDeg);
            }
        });
    }

    /* ========================================================================
     * MODULE 6: CANVAS POST-PIXEL RENDERER (Tracers & Penetration Debug)
     * ======================================================================== */
    function renderOverlay(ctx) {
        if (!ctx) return;
        const scale = (typeof pixelSize === "number" && pixelSize > 0) ? pixelSize : 5;

        ctx.save();

        for (const p of activeProjectiles) {
            if (ConfigState.showTracers && p.trail.length > 1) {
                ctx.beginPath();
                ctx.strokeStyle = p.spec.color;
                ctx.lineWidth = Math.max(1.5, p.radius * (scale * 0.45));
                ctx.moveTo((p.trail[0].x + 0.5) * scale, (p.trail[0].y + 0.5) * scale);
                for (let j = 1; j < p.trail.length; j++) {
                    ctx.lineTo((p.trail[j].x + 0.5) * scale, (p.trail[j].y + 0.5) * scale);
                }
                ctx.stroke();
            }

            ctx.fillStyle = "#ffffff";
            ctx.beginPath();
            ctx.arc((p.x + 0.5) * scale, (p.y + 0.5) * scale, Math.max(1.8, p.radius * scale * 0.4), 0, Math.PI * 2);
            ctx.fill();
        }

        for (const sp of activeSpall) {
            ctx.fillStyle = sp.color;
            ctx.fillRect(sp.x * scale, sp.y * scale, Math.max(2, scale * 0.6), Math.max(2, scale * 0.6));
        }

        if (ConfigState.showDebugLines) {
            ctx.font = "bold 11px monospace";
            for (const ev of debugEvents) {
                const alpha = Math.min(1, ev.ttl / 20);
                const cx = (ev.x + 0.5) * scale;
                const cy = (ev.y + 0.5) * scale;

                ctx.strokeStyle = `rgba(114, 239, 221, ${alpha})`;
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(cx, cy);
                ctx.lineTo(cx + ev.nx * scale * 5, cy + ev.ny * scale * 5);
                ctx.stroke();

                ctx.fillStyle = ev.color;
                ctx.globalAlpha = alpha;
                ctx.fillText(ev.label, cx + 6, cy - 4);
                ctx.globalAlpha = 1;
            }
        }

        ctx.restore();
    }

    /* ========================================================================
     * MODULE 7: IN-GAME SETTINGS GUI (TOGGLED VIA "U" KEY)
     * ======================================================================== */
    const SettingsUI = {
        panel: null,
        visible: false,

        init() {
            if (this.panel) return;
            this.injectStyles();
            this.buildDOM();
            this.bindKeyToggle();
            this.syncView();
        },

        injectStyles() {
            const style = document.createElement("style");
            style.textContent = `
                #ba-settings-overlay {
                    position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%);
                    width: min(720px, 94vw); max-height: 88vh; overflow-y: auto;
                    background: #141820; color: #e9ecef; border: 2px solid #ff9f1c;
                    border-radius: 10px; box-shadow: 0 18px 50px rgba(0,0,0,0.75);
                    font-family: system-ui, -apple-system, sans-serif; font-size: 13px;
                    z-index: 99999; padding: 16px 20px; display: none;
                }
                #ba-settings-overlay.ba-open { display: block; }
                .ba-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #2b3342; padding-bottom: 10px; margin-bottom: 12px; }
                .ba-header h2 { margin: 0; font-size: 17px; color: #ff9f1c; letter-spacing: 0.4px; }
                .ba-close-btn { background: #2b3342; color: #fff; border: none; border-radius: 5px; padding: 5px 10px; cursor: pointer; font-weight: 600; }
                .ba-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 14px; }
                .ba-tab { background: #1e2430; color: #adb5bd; border: 1px solid #343d4e; padding: 6px 11px; border-radius: 6px; cursor: pointer; font-weight: 600; }
                .ba-tab.active { background: #ff9f1c; color: #111; border-color: #ff9f1c; }
                .ba-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
                .ba-card { background: #1b202b; border: 1px solid #2b3342; border-radius: 8px; padding: 12px; }
                .ba-field { margin-bottom: 10px; }
                .ba-field label { display: block; font-size: 12px; color: #adb5bd; margin-bottom: 4px; font-weight: 600; }
                .ba-field select, .ba-field input[type="number"] {
                    width: 100%; box-sizing: border-box; background: #0f131a; color: #fff;
                    border: 1px solid #3b4559; border-radius: 5px; padding: 6px 8px; font-size: 13px;
                }
                .ba-range-row { display: flex; align-items: center; gap: 8px; }
                .ba-range-row input[type="range"] { flex: 1; accent-color: #ff9f1c; }
                .ba-range-row input[type="number"] { width: 74px; }
                .ba-dir-btns { display: flex; gap: 5px; flex-wrap: wrap; margin-bottom: 6px; }
                .ba-dir-btn { background: #262d3b; color: #dee2e6; border: 1px solid #3b4559; border-radius: 4px; padding: 4px 8px; cursor: pointer; font-size: 12px; }
                .ba-dir-btn.active { background: #72efdd; color: #111; border-color: #72efdd; font-weight: 700; }
                .ba-stats { background: #0f131a; border-left: 3px solid #72efdd; padding: 8px 10px; border-radius: 4px; font-family: monospace; font-size: 12px; line-height: 1.5; }
                .ba-toggles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 12px; }
                .ba-toggle-item { display: flex; align-items: center; gap: 8px; background: #1b202b; padding: 8px 10px; border-radius: 6px; border: 1px solid #2b3342; cursor: pointer; }
                .ba-footer { margin-top: 12px; font-size: 11px; color: #8d99ae; display: flex; justify-content: space-between; }
            `;
            document.head.appendChild(style);
        },

        buildDOM() {
            const div = document.createElement("div");
            div.id = "ba-settings-overlay";
            div.innerHTML = `
                <div class="ba-header">
                    <h2>Ballistic Arsenal Configuration (Press U to Toggle)</h2>
                    <button class="ba-close-btn" id="ba-close-btn">Close [U]</button>
                </div>
                <div class="ba-tabs" id="ba-slot-tabs"></div>
                <div class="ba-grid">
                    <div class="ba-card">
                        <div class="ba-field">
                            <label><input type="checkbox" id="ba-slot-enabled"> Enable Firing Slot</label>
                        </div>
                        <div class="ba-field">
                            <label for="ba-ammo-select">Ammunition Type</label>
                            <select id="ba-ammo-select"></select>
                        </div>
                        <div class="ba-field">
                            <label for="ba-caliber-range">Caliber (20 mm – 183 mm)</label>
                            <div class="ba-range-row">
                                <input type="range" id="ba-caliber-range" min="20" max="183" step="1">
                                <input type="number" id="ba-caliber-num" min="20" max="183" step="1">
                            </div>
                        </div>
                        <div class="ba-field">
                            <label for="ba-elem-select">Custom Elemental Effect / Payload</label>
                            <select id="ba-elem-select"></select>
                        </div>
                    </div>
                    <div class="ba-card">
                        <div class="ba-field">
                            <label>Firing Direction (Relative to Turret Aim)</label>
                            <div class="ba-dir-btns" id="ba-dir-presets">
                                <button class="ba-dir-btn" data-dir="Forward" data-deg="0">Forward (0°)</button>
                                <button class="ba-dir-btn" data-dir="Right" data-deg="90">Right (+90°)</button>
                                <button class="ba-dir-btn" data-dir="Backward" data-deg="180">Back (180°)</button>
                                <button class="ba-dir-btn" data-dir="Left" data-deg="-90">Left (-90°)</button>
                            </div>
                            <div class="ba-range-row">
                                <input type="range" id="ba-angle-range" min="-180" max="180" step="1">
                                <input type="number" id="ba-angle-num" min="-180" max="180" step="1">
                            </div>
                        </div>
                        <div class="ba-field">
                            <label for="ba-heading-range">Turret Base Heading (Degrees)</label>
                            <div class="ba-range-row">
                                <input type="range" id="ba-heading-range" min="0" max="359" step="1">
                                <input type="number" id="ba-heading-num" min="0" max="359" step="1">
                            </div>
                        </div>
                        <div class="ba-stats" id="ba-live-stats"></div>
                    </div>
                </div>
                <div class="ba-toggles">
                    <label class="ba-toggle-item"><input type="checkbox" id="ba-opt-tracers"> Tracer Visibility</label>
                    <label class="ba-toggle-item"><input type="checkbox" id="ba-opt-debug"> Penetration Debug Lines</label>
                    <label class="ba-toggle-item"><input type="checkbox" id="ba-opt-ricochet"> Ricochet Physics</label>
                    <label class="ba-toggle-item"><input type="checkbox" id="ba-opt-drag"> Aerodynamic Drag & Drop-off</label>
                </div>
                <div class="ba-footer">
                    <span>Select "Fire Ballistics" tool or place "ballistic_turret" under Ballistics category.</span>
                    <span>Changes apply immediately.</span>
                </div>
            `;
            document.body.appendChild(div);
            this.panel = div;

            div.addEventListener("keydown", (e) => {
                if (e.key.toLowerCase() !== "u" && e.key !== "Escape") {
                    e.stopPropagation();
                }
            });

            const ammoSel = div.querySelector("#ba-ammo-select");
            for (const [key, spec] of Object.entries(AMMO_SPECS)) {
                const opt = document.createElement("option");
                opt.value = key;
                opt.textContent = spec.label;
                ammoSel.appendChild(opt);
            }

            const elemSel = div.querySelector("#ba-elem-select");
            for (const item of ELEMENTAL_EFFECTS) {
                const opt = document.createElement("option");
                opt.value = item.id;
                opt.textContent = item.label;
                elemSel.appendChild(opt);
            }

            div.querySelector("#ba-close-btn").onclick = () => this.toggle(false);

            const slotEnabled = div.querySelector("#ba-slot-enabled");
            slotEnabled.onchange = () => {
                this.currentSlot().enabled = slotEnabled.checked;
                this.renderTabs();
            };

            ammoSel.onchange = () => {
                this.currentSlot().ammoType = ammoSel.value;
                this.syncStats();
            };

            elemSel.onchange = () => {
                this.currentSlot().customElement = elemSel.value;
            };

            const calRange = div.querySelector("#ba-caliber-range");
            const calNum = div.querySelector("#ba-caliber-num");
            const updateCal = (val) => {
                const clamped = Math.max(20, Math.min(183, Number(val) || 20));
                this.currentSlot().caliber = clamped;
                calRange.value = clamped;
                calNum.value = clamped;
                this.syncStats();
            };
            calRange.oninput = () => updateCal(calRange.value);
            calNum.oninput = () => updateCal(calNum.value);

            const angRange = div.querySelector("#ba-angle-range");
            const angNum = div.querySelector("#ba-angle-num");
            const updateAngle = (val, presetName) => {
                const clamped = Math.max(-180, Math.min(180, Number(val) || 0));
                this.currentSlot().angleOffset = clamped;
                this.currentSlot().directionPreset = presetName || "Custom";
                angRange.value = clamped;
                angNum.value = clamped;
                this.syncDirectionButtons();
            };
            angRange.oninput = () => updateAngle(angRange.value);
            angNum.oninput = () => updateAngle(angNum.value);

            div.querySelectorAll(".ba-dir-btn").forEach((btn) => {
                btn.onclick = () => updateAngle(btn.dataset.deg, btn.dataset.dir);
            });

            const headRange = div.querySelector("#ba-heading-range");
            const headNum = div.querySelector("#ba-heading-num");
            const updateHeading = (val) => {
                const clamped = ((Number(val) || 0) % 360 + 360) % 360;
                ConfigState.turretHeadingDeg = clamped;
                headRange.value = clamped;
                headNum.value = clamped;
            };
            headRange.oninput = () => updateHeading(headRange.value);
            headNum.oninput = () => updateHeading(headNum.value);

            const bindGlobalToggle = (id, prop) => {
                const el = div.querySelector(id);
                el.onchange = () => { ConfigState[prop] = el.checked; };
            };
            bindGlobalToggle("#ba-opt-tracers", "showTracers");
            bindGlobalToggle("#ba-opt-debug", "showDebugLines");
            bindGlobalToggle("#ba-opt-ricochet", "enableRicochet");
            bindGlobalToggle("#ba-opt-drag", "enableDrag");
        },

        currentSlot() {
            return ConfigState.slots[ConfigState.activeSlotIndex];
        },

        renderTabs() {
            const tabsEl = this.panel.querySelector("#ba-slot-tabs");
            tabsEl.innerHTML = "";
            ConfigState.slots.forEach((slot, idx) => {
                const btn = document.createElement("button");
                btn.className = "ba-tab" + (idx === ConfigState.activeSlotIndex ? " active" : "");
                btn.textContent = `${slot.name} ${slot.enabled ? "[ON]" : "[OFF]"}`;
                btn.onclick = () => {
                    ConfigState.activeSlotIndex = idx;
                    this.syncView();
                };
                tabsEl.appendChild(btn);
            });
        },

        syncDirectionButtons() {
            const slot = this.currentSlot();
            this.panel.querySelectorAll(".ba-dir-btn").forEach((btn) => {
                btn.classList.toggle("active", Number(btn.dataset.deg) === Number(slot.angleOffset));
            });
        },

        syncStats() {
            const d = computeDerivedBallistics(this.currentSlot());
            this.panel.querySelector("#ba-live-stats").innerHTML =
                `Mass: <b>${d.massKg.toFixed(2)} kg</b> | Radius: <b>${d.visualRadius} px</b><br>` +
                `Muzzle Vel: <b>${d.velocity.toFixed(0)} m/s</b><br>` +
                `Est. Pen (0°): <b>${d.basePenMm.toFixed(0)} mm RHA</b>`;
        },

        syncView() {
            const slot = this.currentSlot();
            this.renderTabs();
            this.panel.querySelector("#ba-slot-enabled").checked = slot.enabled;
            this.panel.querySelector("#ba-ammo-select").value = slot.ammoType;
            this.panel.querySelector("#ba-caliber-range").value = slot.caliber;
            this.panel.querySelector("#ba-caliber-num").value = slot.caliber;
            this.panel.querySelector("#ba-elem-select").value = slot.customElement;
            this.panel.querySelector("#ba-angle-range").value = slot.angleOffset;
            this.panel.querySelector("#ba-angle-num").value = slot.angleOffset;
            this.panel.querySelector("#ba-heading-range").value = ConfigState.turretHeadingDeg;
            this.panel.querySelector("#ba-heading-num").value = ConfigState.turretHeadingDeg;
            this.panel.querySelector("#ba-opt-tracers").checked = ConfigState.showTracers;
            this.panel.querySelector("#ba-opt-debug").checked = ConfigState.showDebugLines;
            this.panel.querySelector("#ba-opt-ricochet").checked = ConfigState.enableRicochet;
            this.panel.querySelector("#ba-opt-drag").checked = ConfigState.enableDrag;
            this.syncDirectionButtons();
            this.syncStats();
        },

        toggle(forceState) {
            this.visible = typeof forceState === "boolean" ? forceState : !this.visible;
            this.panel.classList.toggle("ba-open", this.visible);
            if (this.visible) this.syncView();
        },

        bindKeyToggle() {
            window.addEventListener("keydown", (e) => {
                const tag = document.activeElement ? document.activeElement.tagName : "";
                if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
                    if (e.key === "Escape") this.toggle(false);
                    return;
                }
                if (e.key.toLowerCase() === "u") {
                    e.preventDefault();
                    this.toggle();
                } else if (e.key === "Escape" && this.visible) {
                    this.toggle(false);
                }
            });
        }
    };

    /* ========================================================================
     * MODULE 8: BOOTSTRAP & LIFECYCLE HOOKS
     * ======================================================================== */
    registerSandboxelsContent();

    if (typeof runAfterLoad === "function") {
        runAfterLoad(() => {
            MaterialArmorDB.buildFromElements();
            SettingsUI.init();
            attachCanvasEmptyAirFire();
        });
    } else {
        window.addEventListener("load", () => {
            MaterialArmorDB.buildFromElements();
            SettingsUI.init();
            attachCanvasEmptyAirFire();
        });
    }

    if (typeof runEveryTick === "function") {
        runEveryTick(() => {
            stepBallisticsSimulation();
        });
    }

    if (typeof renderPostPixel === "function") {
        renderPostPixel((ctx) => {
            renderOverlay(ctx);
        });
    }

    window.BallisticArsenal = {
        initialized: true,
        ConfigState,
        MaterialArmorDB,
        fireVolley,
        toggleMenu: () => SettingsUI.toggle()
    };
})();
