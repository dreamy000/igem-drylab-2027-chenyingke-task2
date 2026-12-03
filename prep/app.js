"use strict";

const DATA = JSON.parse(document.getElementById("structure-data").textContent);
const CUTOFF = 5000; // PDB coordinates are stored to 0.001 Å.
const PRIMARY = "#8bd6bd";
const PARTNER = "#f6b470";
const CONTACT = "#ecda8e";
const PICKED = "#ffffff";
const MODELS = {
  "1EMA": {
    title: "Green fluorescent protein", context: "Chromophore pocket", chains: "Chain A",
    primary: "GFP · Chain A", partner: "Chromophore · CRO", target: "CRO", anchor: "CRO A:66",
    legend: ["GFP · A", "CRO A:66"], rotation: [36, 28, -12], magnification: 1.18,
    note: "CRO A:66 is covalently embedded in GFP. Its own atoms are excluded from the contact list."
  },
  "1M17": {
    title: "EGFR kinase + erlotinib", context: "Ligand pocket", chains: "Chain A",
    primary: "EGFR · Chain A", partner: "Erlotinib · AQ4", target: "AQ4", anchor: "AQ4 A:999",
    legend: ["EGFR · A", "AQ4 A:999"], rotation: [24, -38, 15], magnification: 1.35,
    note: "AQ4 A:999 is erlotinib. Contacts describe the pocket around the bound ligand."
  },
  "1BRS": {
    title: "Barnase–barstar complex", context: "Protein interface", chains: "Chains A + D",
    primary: "Barnase · Chain A", partner: "Barstar · Chain D", target: null,
    legend: ["Barnase · A", "Barstar · D"], rotation: [16, 32, -20], magnification: 1.31,
    note: "Each chain is compared with the other. Use A or D to inspect one face of the interface."
  }
};
const STYLE_NAMES = {
  cartoon: "Cartoon", stick: "Stick", ball: "Ball & stick",
  sphere: "Sphere", line: "Wireframe", surface: "Surface"
};
const SHOWN_STYLES = Object.keys(STYLE_NAMES);
const el = id => document.getElementById(id);
const structureButtons = [...el("structures").querySelectorAll("button")];
const filterButtons = [...el("filters").querySelectorAll("button")];
const targetTag = (settings, atom) => settings.target && atom.resn === settings.target;
const isPartner = (settings, atom) => settings.target ? targetTag(settings, atom) : atom.chain === "D";
const keyFor = atom => [atom.chain, atom.resi, (atom.icode || "").trim(), atom.resn].join("|");
const codeFor = atom => atom.resn + " " + atom.resi + (atom.icode || "").trim();
const identity = atom => atom.chain + ":" + codeFor(atom);
const angstrom = d2 => (Math.sqrt(d2) / 1000).toFixed(3) + " Å";
const heavy = atom => !["H", "D", "T"].includes(atom.elem.toUpperCase());
const toInteger = atom => [atom.x, atom.y, atom.z].map(value => Math.round(value * 1000));

// Compute every residue's exact minimum so the same result powers labels and inspection.
function analyze(atoms, settings) {
  const residues = new Map();
  const sides = [[], []];
  for (const atom of atoms.filter(heavy)) {
    const side = Number(isPartner(settings, atom));
    const key = keyFor(atom);
    if (!residues.has(key)) {
      residues.set(key, {key, anchor: atom, contact: false, d2: Infinity});
    }
    const residue = residues.get(key);
    if (atom.atom === "CA" && !targetTag(settings, atom)) residue.anchor = atom;
    sides[side].push({atom, residue, xyz: toInteger(atom)});
  }
  if (!sides[0].length || !sides[1].length) throw Error("Missing a comparison component.");

  function consider(a, b, d2) {
    if (d2 >= a.residue.d2) return;
    Object.assign(a.residue, {d2, from: a.atom, to: b.atom, contact: d2 <= CUTOFF ** 2});
  }
  for (const a of sides[0]) {
    const [x, y, z] = a.xyz;
    for (const b of sides[1]) {
      const [bx, by, bz] = b.xyz;
      const d2 = (x - bx) ** 2 + (y - by) ** 2 + (z - bz) ** 2;
      consider(a, b, d2);
      if (!settings.target) consider(b, a, d2);
    }
  }
  const contacts = [...residues.values()].filter(r => r.contact).sort((a, b) => a.d2 - b.d2);
  return {residues, contacts};
}

let viewer;
let state;
let labelFrame = 0;
let spinning = false;
const savedStyles = new Map();
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

function notice(message = "", error = false) {
  el("notice").hidden = !message;
  el("notice").textContent = message;
  el("notice").dataset.error = String(error);
}

function dot(color) {
  const element = document.createElement("i");
  element.className = "dot";
  element.style.setProperty("--swatch", color);
  element.setAttribute("aria-hidden", "true");
  return element;
}

function makeLegend() {
  const items = [...state.settings.legend, "Contact ≤ 5 Å"].map((caption, index) => {
    const item = document.createElement("span");
    if (index === 2) item.className = "contact";
    item.append(dot([PRIMARY, PARTNER, CONTACT][index]), caption);
    return item;
  });
  el("legend").replaceChildren(...items);
}

function updateStyles() {
  const groupIds = ["primary-styles", "partner-styles"];
  for (const [index, id] of groupIds.entries()) {
    const modes = index === 1 && state.settings.target
      ? SHOWN_STYLES.filter(name => name !== "cartoon")
      : SHOWN_STYLES;
    const buttons = modes.map(mode => {
      const button = document.createElement("button");
      button.className = "chip";
      button.type = "button";
      button.dataset.mode = mode;
      button.textContent = STYLE_NAMES[mode];
      button.setAttribute("aria-pressed", state.styles[index].has(mode));
      button.addEventListener("click", () => {
        const selected = state.styles[index];
        if (selected.has(mode)) {
          if (selected.size === 1) {
            el("style-help").textContent = "Turn on another layer before removing this one.";
            return;
          }
          selected.delete(mode);
        } else {
          selected.add(mode);
        }
        button.setAttribute("aria-pressed", selected.has(mode));
        el("style-help").textContent = "Keep at least one layer on per component.";
        draw();
      });
      return button;
    });
    el(id).replaceChildren(...buttons);
  }
}

function componentStyle(modes, colorfunc) {
  const result = {};
  if (modes.has("cartoon")) result.cartoon = {colorfunc};
  if (modes.has("line")) result.line = {colorfunc, linewidth: 1};
  if (modes.has("stick") || modes.has("ball")) {
    result.stick = {colorfunc, radius: modes.has("stick") ? 0.19 : 0.13};
  }
  if (modes.has("sphere") || modes.has("ball")) {
    result.sphere = {colorfunc, scale: modes.has("sphere") ? 0.92 : 0.31};
  }
  return result;
}

function syncSurface(index, color) {
  const scene = state;
  const active = scene.surfaces[index];
  if (!scene.styles[index].has("surface")) {
    if (active) viewer.removeSurface(active.id);
    scene.surfaces[index] = null;
  } else if (!active) {
    const task = viewer.addSurface($3Dmol.SurfaceType.VDW, {color, opacity: 0.37}, scene.groups[index]);
    const info = {id: task.surfid, pending: true};
    scene.surfaces[index] = info;
    task.then(() => {
      if (state !== scene || scene.surfaces[index] !== info) return;
      info.pending = false;
      viewer.render();
      surfaceNotice();
    }).catch(error => {
      if (state !== scene || scene.surfaces[index] !== info) return;
      viewer.removeSurface(info.id);
      scene.surfaces[index] = null;
      scene.styles[index].delete("surface");
      if (!scene.styles[index].size) scene.styles[index].add(index === 1 && scene.settings.target ? "ball" : "cartoon");
      updateStyles();
      draw();
      notice("Surface could not be generated.", true);
      console.error(error);
    });
  }
}

function surfaceNotice() {
  notice(state.surfaces.some(s => s?.pending) ? "Building surface…" : "");
}

function draw() {
  const colors = [PRIMARY, PARTNER];
  const visible = new Set(currentContacts().map(r => r.key));
  for (const [index, base] of colors.entries()) {
    const modes = state.styles[index];
    const colorfunc = atom => {
      const key = keyFor(atom);
      if (state.selected?.key === key) return PICKED;
      return visible.has(key) ? CONTACT : base;
    };
    viewer.setStyle(state.groups[index], componentStyle(modes, colorfunc));
    syncSurface(index, base);
  }
  // Cartoon and surface layers have no side chains. Thin sticks mark the contacts
  // where no atom-level stick/sphere layer is already active.
  const overlay = currentContacts().filter(r => {
    const modes = state.styles[Number(isPartner(state.settings, r.anchor))];
    return !["stick", "ball", "sphere"].some(mode => modes.has(mode));
  }).flatMap(r => state.serialsByResidue.get(r.key));
  if (overlay.length) viewer.addStyle({serial: overlay}, {stick: {color: CONTACT, radius: 0.105}});

  viewer.removeAllShapes();
  const chosen = state.selected;
  if (chosen) {
    viewer.addStyle({serial: state.serialsByResidue.get(chosen.key)}, {stick: {color: PICKED, radius: 0.17}});
    if (Number.isFinite(chosen.d2)) {
      viewer.addLine({start: chosen.from, end: chosen.to, color: PICKED, dashed: true, dashLength: 0.23, gapLength: 0.13});
      for (const atom of [chosen.from, chosen.to]) {
        viewer.addSphere({center: atom, color: PICKED, radius: 0.19});
      }
    }
  }
  viewer.render();
  surfaceNotice();
  scheduleLabels();
}

function currentContacts() {
  return state.filter ? state.contacts.filter(r => r.anchor.chain === state.filter) : state.contacts;
}

function updateRecords() {
  const rows = currentContacts().map(r => {
    const row = document.createElement("button");
    row.className = "record";
    row.type = "button";
    row.dataset.residue = r.key;
    const name = document.createElement("span");
    name.className = "code";
    name.textContent = codeFor(r.anchor);
    const chain = document.createElement("span");
    chain.className = "chain";
    chain.textContent = "Chain " + r.anchor.chain;
    name.append(chain);
    const distance = document.createElement("span");
    distance.className = "distance";
    distance.textContent = angstrom(r.d2);
    row.append(dot(isPartner(state.settings, r.anchor) ? PARTNER : PRIMARY), name, distance);
    row.addEventListener("click", () => select(r));
    return row;
  });
  el("records").replaceChildren(...rows);
  el("records").scrollTop = 0;
  if (state.settings.target) {
    el("contact-count").textContent = state.contacts.length + " residues · ≤ 5 Å";
  } else {
    const a = state.contacts.filter(r => r.anchor.chain === "A").length;
    const d = state.contacts.length - a;
    el("contact-count").textContent = (state.filter ? rows.length + " shown" : "A " + a + " · D " + d) + " · ≤ 5 Å";
  }
  for (const button of filterButtons) button.setAttribute("aria-pressed", state.filter === button.dataset.chain);
  syncSelection();
}

function syncSelection() {
  const r = state.selected;
  for (const row of el("records").children) row.setAttribute("aria-pressed", row.dataset.residue === r?.key);
  el("popup").hidden = !r;
  if (!r) return;
  el("picked").textContent = identity(r.anchor);
  el("minimum").textContent = Number.isFinite(r.d2) ? angstrom(r.d2) : "Target";
  el("pair").textContent = Number.isFinite(r.d2)
    ? r.from.atom + " ↔ " + identity(r.to) + " " + r.to.atom + (r.contact ? "" : " · Outside 5 Å")
    : "This residue is the comparison target.";
}

function select(residue) {
  const next = state.selected === residue ? null : residue;
  if (next && state.filter && next.anchor.chain !== state.filter) {
    state.filter = "";
    updateRecords();
  }
  state.selected = next;
  syncSelection();
  draw();
  if (next) {
    const list = el("records");
    const row = [...list.children].find(item => item.dataset.residue === next.key);
    if (row) {
      const rowBounds = row.getBoundingClientRect();
      const listBounds = list.getBoundingClientRect();
      if (rowBounds.top < listBounds.top || rowBounds.bottom > listBounds.bottom) {
        list.scrollTop += rowBounds.top - listBounds.top;
      }
    }
  }
}

function scheduleLabels() {
  if (!labelFrame) labelFrame = requestAnimationFrame(placeLabels);
}

function prepareLabels() {
  const layer = el("labels");
  layer.replaceChildren();
  for (const r of state.residues.values()) {
    const label = document.createElement("button");
    label.type = "button";
    label.className = "label";
    label.textContent = identity(r.anchor);
    label.style.setProperty("--tag", isPartner(state.settings, r.anchor) ? "#ffca8b" : "#b4ecda");
    label.hidden = true;
    label.addEventListener("click", () => select(r));
    r.label = label;
    // Contacts and a single optional selected non-contact are inserted below.
  }
}

function placeLabels() {
  labelFrame = 0;
  if (!state) return;
  const layer = el("labels");
  const bounds = layer.getBoundingClientRect();
  const selected = state.selected;
  const candidates = el("show-labels").checked ? currentContacts().filter(r => r !== selected) : [];
  if (selected) candidates.unshift(selected);
  const keep = new Set(candidates.map(r => r.label));
  for (const label of [...layer.children]) if (!keep.has(label)) label.remove();
  if (!candidates.length) return;

  function localRect(element, margin = 3) {
    const rect = element.getBoundingClientRect();
    return {x: rect.left - bounds.left - margin, y: rect.top - bounds.top - margin,
      w: rect.width + 2 * margin, h: rect.height + 2 * margin};
  }
  const reserved = [localRect(el("focus").parentElement)];
  if (selected) reserved.push(localRect(el("popup")));
  if (!el("notice").hidden) reserved.push(localRect(el("notice")));
  const positions = viewer.modelToScreen(candidates.map(r => r.contact ? r.from : r.anchor));
  const meanX = positions.reduce((sum, position) => sum + position.x, 0) / positions.length;
  const limit = bounds.width < 460 ? 8 : 12;
  let placed = 0;
  for (const [index, r] of candidates.entries()) {
    const label = r.label;
    if (!label.isConnected) layer.append(label);
    label.classList.toggle("selected", r === selected);
    label.hidden = false;
    const point = positions[index];
    const x = point.x - bounds.left - window.scrollX;
    const y = point.y - bounds.top - window.scrollY;
    const w = label.offsetWidth;
    const h = label.offsetHeight;
    const side = point.x < meanX ? -1 : 1;
    const gap = bounds.width < 460 ? 19 : 35;
    const horizontal = (direction, distance) => direction < 0 ? -w - distance : distance;
    const offsets = [
      [horizontal(side, gap), -h / 2], [horizontal(side, gap + 8), -h - 8],
      [horizontal(side, gap + 8), 8], [horizontal(-side, gap + 8), -h / 2],
      [horizontal(side, gap + 17), -h * 2], [horizontal(side, gap + 17), h]
    ];
    const choice = placed < limit && offsets.find(([dx, dy]) => {
      const left = x + dx;
      const top = y + dy;
      return left >= 7 && top >= 7 && left + w <= bounds.width - 7 && top + h <= bounds.height - 7 &&
        !reserved.some(box => left < box.x + box.w + 3 && left + w + 3 > box.x &&
          top < box.y + box.h + 3 && top + h + 3 > box.y);
    });
    label.hidden = !choice;
    if (choice) {
      const [dx, dy] = choice;
      label.style.left = x + dx + "px";
      label.style.top = y + dy + "px";
      const stemX = dx < 0 ? w - 2 : 0;
      const stemY = h / 2 - 1;
      const vx = -dx - stemX;
      const vy = -dy - stemY;
      label.style.setProperty("--stem-x", stemX + "px");
      label.style.setProperty("--stem-y", stemY + "px");
      label.style.setProperty("--stem-length", Math.hypot(vx, vy) + "px");
      label.style.setProperty("--stem-angle", Math.atan2(vy, vx) + "rad");
      reserved.push({x: x + dx, y: y + dy, w, h});
      placed++;
    }
  }
}

function setSpin(on) {
  spinning = on;
  el("spin").setAttribute("aria-pressed", on);
  viewer.spin(on ? "y" : false, 0.45, true);
}

function load(id) {
  if (state?.id === id) return;
  notice("Loading " + id + "…");
  setSpin(false);
  viewer.removeAllSurfaces();
  viewer.removeAllShapes();
  viewer.removeAllModels();
  const settings = MODELS[id];
  const model = viewer.addModel(DATA[id], "pdb", {keepH: true});
  const atoms = model.selectedAtoms({});
  const lists = [[], []];
  const serialsByResidue = new Map();
  for (const atom of atoms) {
    lists[Number(isPartner(settings, atom))].push(atom.serial);
    const key = keyFor(atom);
    if (!serialsByResidue.has(key)) serialsByResidue.set(key, []);
    serialsByResidue.get(key).push(atom.serial);
  }
  if (!savedStyles.has(id)) {
    savedStyles.set(id, [new Set(["cartoon"]), new Set([settings.target ? "ball" : "cartoon"])]);
  }
  state = {id, settings, styles: savedStyles.get(id), groups: lists.map(serial => ({serial})),
    surfaces: [null, null], selected: null, filter: "", serialsByResidue, ...analyze(atoms, settings)};
  model.setClickable({}, true, atom => {
    if (atom) select(state.residues.get(keyFor(atom)));
  });
  el("model-meta").textContent = id + " · " + settings.context;
  el("model-title").textContent = settings.title;
  el("model-chain").textContent = settings.chains;
  el("primary-name").textContent = settings.primary;
  el("partner-name").textContent = settings.partner;
  el("style-help").textContent = "Keep at least one layer on per component.";
  el("method").textContent = settings.note;
  el("filters").hidden = Boolean(settings.target);
  for (const button of structureButtons) button.setAttribute("aria-pressed", button.dataset.id === id);
  makeLegend();
  updateStyles();
  updateRecords();
  prepareLabels();
  draw();
  resetView();
}

function resetView() {
  const view = viewer.getView();
  view.splice(4, 6, 0, 0, 0, 1, 0, 0);
  viewer.setView(view);
  viewer.zoomTo();
  for (const [index, axis] of ["x", "y", "z"].entries()) viewer.rotate(state.settings.rotation[index], axis);
  const stage = el("stage");
  viewer.zoom(stage.clientWidth < stage.clientHeight ? 1.04 : state.settings.magnification);
  viewer.render();
  scheduleLabels();
}

function focusSite() {
  setSpin(false);
  const serial = [...new Set(
    state.contacts.flatMap(r => state.serialsByResidue.get(r.key)).concat(state.settings.target ? state.groups[1].serial : [])
  )];
  viewer.zoomTo({serial}, reducedMotion.matches ? 0 : 300);
  scheduleLabels();
}

try {
  viewer = $3Dmol.createViewer(el("scene"), {antialias: true, orthographic: true});
  if (!viewer) throw Error("WebGL unavailable.");
  // An opaque WebGL background also keeps the library's translucent surface pass visible.
  viewer.setBackgroundColor("#162f31", 1);
  viewer.setViewChangeCallback(scheduleLabels);
  for (const button of structureButtons) button.addEventListener("click", () => load(button.dataset.id));
  for (const button of filterButtons) button.addEventListener("click", () => {
    state.filter = button.dataset.chain;
    if (state.filter && state.selected?.anchor.chain !== state.filter) state.selected = null;
    updateRecords();
    draw();
  });
  el("show-labels").addEventListener("change", scheduleLabels);
  el("focus").addEventListener("click", focusSite);
  el("reset").addEventListener("click", () => { setSpin(false); resetView(); });
  el("spin").addEventListener("click", () => setSpin(!spinning));
  el("dismiss").addEventListener("click", () => select(null));
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && state.selected) select(null);
  });
  new ResizeObserver(() => { viewer.resize(); scheduleLabels(); }).observe(el("stage"));
  load("1EMA");
} catch (error) {
  notice("The 3D viewer could not start. Open this file in a WebGL-enabled Edge, Chrome or Firefox window.", true);
  console.error(error);
}
