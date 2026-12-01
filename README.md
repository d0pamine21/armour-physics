# Armour Physics

A browser-based terminal-ballistics sandbox. Every object (shells, plates, explosive fillers) is converted into particles and simulated together: bonds that yield, heat and break, contact between all particles, detonation fronts and expanding explosive gas.

## Run it

Live version: https://d0pamine21.github.io/armour-physics/

To run locally, open `index.html` in Chrome/Edge/Safari, or serve the folder:

```bash
python3 .claude/serve.py
```

then visit http://localhost:8765. (three.js loads from cdnjs, so you need an internet connection.)

## Workspaces

- **Layout**: a 3D scene with Blender-style controls. Place armour and projectiles, then press **Space** to simulate.
- **Shell Designer**: a 2D half-section editor for building shells. Drag parts from the palette (cylinder, tube, cone, ogive, filling, AP cap, windshield, shaped-charge liner, fins, void), then drag the handles to resize. Mass, HE fraction, calibre, L/D and kinetic energy update live. Start from a preset (AP, APC, APCBC, APHE, HE, HEAT, APDS, APFSDS) or from your own saved shells (**★ Save to library**).

## Controls (Blender keymap)

| Input | Action |
|---|---|
| MMB drag / Alt+LMB | Orbit (trackpad: two-finger scroll) |
| Shift+MMB / Shift+Alt+LMB | Pan |
| Wheel / pinch / Ctrl+MMB | Zoom |
| 1 / 3 / 7 (numpad or number row), Ctrl for opposite side | Front / right / top view |
| 5 | Perspective / orthographic |
| Home, `.` | Frame all / frame selected |
| LMB, Shift+LMB, A, Alt+A | Select, extend, select all / none |
| G / R / S, then X/Y/Z (Shift+axis = plane), type a number, Ctrl to snap | Move / rotate / scale |
| Shift+A, Shift+D, X / Delete, H / Alt+H | Add, duplicate, delete, hide / unhide |
| Tab | Edit mode: click box faces to set face-layer materials (G moves a face); click shell parts to edit them |
| N / T | Sidebar / toolbar |
| Space, Shift+←, ← → | Play/pause, jump to start, step frames |
| Alt+Z | Section view (cut at Y = 0) |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| F1 | Full shortcut list |

## Physics model (summary)

- **Units:** mm, µs and mg, which make velocity km/s, force kN, pressure GPa and energy J.
- **Lattice:** cubic, spacing *h*, picked automatically from a particle budget. The default half model mirrors the scene across Y = 0, which doubles the resolution.
- **Bonds:** between face and edge neighbours, with stiffness taken from Young's modulus. Each material has its own behaviour model:
  - **Metals:** Johnson–Cook-style. Strain hardening and strain-rate hardening raise the flow stress, plastic work heats the metal and heat softens it. Deformation is permanent, so a dent stays a dent. There are 19 metal materials, each with its own density (magnesium 1.77 to DU 18.6 g/cm³).
  - **Polymers** (rubber, polycarbonate, nylon, acrylic): viscoelastic. They stiffen with strain rate and stretch, are stronger in compression than tension, and part of the deformation springs back over time (rubber recovers fully).
  - **Fibre laminates** (Kevlar, Dyneema, GRP): very strong and rate-sensitive in tension, but they kink in compression and partly recover.
  - **Ceramics:** brittle. They fracture in tension and break into powder under crushing.
- **Contact:** penalty contact with damping and friction between all particles closer than *h*, with stiffness from the bulk modulus. Contact gets stiffer under strong compression, following each material's Hugoniot slope, so shock fronts steepen.
- **Shock waves and spall:** each particle carries a mean stress computed from the forces acting on it. Pressure alone cannot make metal yield, so a compressive shock that reflects off a free face turns into tension. When that tension exceeds the material's spall strength (RHA 3.5 GPa, mild steel 1.7 GPa, aluminium 1.0–1.4 GPa, ceramics about 0.5 GPa), the material tears and a scab flies off. The Pressure colour mode shows the waves (blue = tension).
- **HESH:** a thin case of plastic explosive (PE4/C4) flattens against the plate, then a delayed base fuze (280 µs) detonates it. The contact shock spalls a scab off the rear face without perforating. Try the "HESH vs 70 mm RHA" and "Flyer-plate spall test" examples.
- **Explosives:** a detonation front moves from the fuse initiation point at velocity *D*. Products become SPH gas with P = Pcj·(φ/φ₀)³, which drives fragments, flyer plates and liners. ERA and fillers also shock-initiate when hit hard.
- **HEAT (PER theory):** when the detonation front reaches each liner element, the element is driven inward at its Gurney velocity. That velocity depends on how much explosive is behind it, and the element is tilted forward by the Taylor angle. The cone visibly collapses from apex to base. Each element then splits on the axis into a fast jet and a slow slug, conserving momentum. The jet gets a tip-to-tail velocity gradient and stretches, and it breaks into particles after about 1.5 µs per mm of charge diameter. Jet particles keep full copper density, with jet mass scaled for the lattice being coarser than a real ~3.5 %-calibre jet. The Shell panel shows the PER estimate (jet tip/tail, jet mass, standoff, expected penetration).
- **Crater flow:** at a crater bottom, material moves sideways out of the penetrator's path instead of piling up ahead of it. This applies to jet impacts and to impacts of crushed material.
- **Calibration:** bond yield is scaled by 0.6, because a bond lattice is stiffer than the metal it represents. A DU long rod at 1650 m/s reaches roughly P/L ≈ 0.5 at the default resolution, rising with resolution (real ≈ 0.9). A 100 mm copper HEAT charge reaches about 5 calibres in RHA.
- **Colour modes:** Density, Permanent set (how much deformation each particle keeps), and Pressure / shock.
- **Results:** penetration depth, perforation, residual velocity, intact core, spall, jet tip speed and line-of-sight thickness and areal density, plus history charts.

This model is qualitative and meant for teaching. Calibrate it with the material table (● tab) and the strength scale (⚙ tab).
