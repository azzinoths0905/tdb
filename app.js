import { createRoundStore, roundKey } from "./storage.js?v=22";
import { createLibrary } from "./library.js?v=22";
import { createDeckPicker, createCatalog, cardFor } from "./deck.js?v=22";
import { preparePoseSheet, renderPose } from "./poses.js?v=22";

const byId = (id) => document.getElementById(id);
const drawButton = byId("draw");
const resetButton = byId("reset");
const cardView = byId("card");
const status = byId("status");
const timerButton = byId("start-timer");
const installButton = byId("install");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

const types = { truth: "真心话", dare: "大冒险", bonus: "特别牌" };
const requirements = {
  props: "道具", food: "食物", shower: "淋浴", foot: "足部互动",
  rimming: "舔肛", anal: "肛交",
};
const main = document.querySelector("main");
let deckPicker;
let library;
let roundStore;
let round = null;
let storageNoticeShown = false;
let noticeTimeout;

function notice(message, local = false) {
  const toast = byId("notice");
  clearTimeout(noticeTimeout);
  toast.textContent = message;
  toast.toggleAttribute("data-local", local);
  toast.hidden = false;
  noticeTimeout = setTimeout(() => { toast.hidden = true; }, 2600);
}

function syncRound() {
  if (!roundStore?.changed()) return false;
  stopTimer();
  lastAction = -Infinity;
  cancelSwipe();
  round = roundStore.load();
  // Never reveal a card or apply an obsolete editor to a different game.
  if (main.dataset.screen === "game" || history.state?.editing) {
    document.querySelector("dialog[open]")?.close();
    navigate("quick", true);
    notice(round ? "其他页面已更新牌局，可继续最新进度" : "其他页面已结束牌局");
  } else {
    showResume();
  }
  return true;
}

window.addEventListener("storage", event => {
  if (event.key === roundKey || event.key === null) syncRound();
});
window.addEventListener("pageshow", syncRound);

async function persist() {
  const result = await roundStore.save(round);
  if (result === "conflict") syncRound();
  if (result === "unavailable" && !storageNoticeShown) {
    notice("无法保存到本机，离开页面后进度可能丢失");
    storageNoticeShown = true;
  }
}

let catalog;

function timerSeconds(card) {
  return card?.timer && card.duration > 0 ? card.duration : 0;
}

let depth = 0;
let returning = false;
const positions = new Map();
history.scrollRestoration = "manual";
function displayScreen(screen, direction = "forward") {
  if (screen !== "game") pauseTimer();
  const toast = byId("notice");
  if (toast.hasAttribute("data-local")) toast.hidden = true;
  cancelSwipe();
  finishFlip();
  main.dataset.screen = screen;
  byId("immerse").hidden = screen !== "game";
  setImmersive(screen === "game" && !!history.state?.immersive);
  byId("nav-back").hidden = screen === "home";
  byId("nav-back").setAttribute("aria-label", history.state?.editing ? "返回牌桌，放弃未保存的设置" : "返回上一页");
  if (screen === "quick" || screen === "home") showResume();
  if (screen === "game") showCard();
  if (screen === "setup") {
    library.showEditorTitle();
    deckPicker.open(library.current()?.settings ?? round?.settings, history.state?.editing);
  }
  const previous = direction === "back" ? positions.get(depth) : null;
  const heading = byId({home:"enter", quick:"quick-title", setup:"setup-title", game:"round"}[screen]);
  const focus = previous?.focus?.checkVisibility?.() ? previous.focus : heading;
  focus.focus({preventScroll:true});
  window.scrollTo(0, previous?.y ?? 0);
  if (!reduceMotion.matches) {
    const panel = main.querySelector({home:".intro", quick:".quick", setup:".settings", game:".play"}[screen]);
    panel.animate([
      {opacity:0.9, transform:`translateX(${direction === "back" ? -6 : 8}px)`},
      {opacity:1, transform:"translateX(0)"}
    ], {duration:150, easing:"ease-out"});
  }
}

function navigate(screen, replace = false, savedId = null) {
  if (!replace) {
    positions.set(depth, {y:scrollY, focus:document.activeElement});
    depth++;
  }
  const state = { screen, depth, savedId, editing: screen === "setup" && main.dataset.screen === "game" };
  if (replace) history.replaceState(state, "");
  else history.pushState(state, "");
  displayScreen(screen);
}
function goBack() {
  if (returning) return;
  returning = true;
  history.back();
}
function showSheet(id) {
  // A forward navigation can revisit a diagram after a flip or a reshuffle.
  if (id === "pose-sheet" && (main.dataset.screen !== "game" ||
      history.state.cardId !== round.order[round.cursor-1] || !preparePoseSheet())) {
    goBack();
    return;
  }
  if (main.dataset.screen === "game") pauseTimer();
  byId(id).showModal();
}
function openSheet(id, state) {
  history.pushState({...history.state, ...state, sheet:id}, "");
  showSheet(id);
}
function confirmAction(title, description, action, onConfirm) {
  byId("confirm-title").textContent = title;
  byId("confirm-detail").textContent = description;
  byId("confirm-action").textContent = action;
  byId("confirm-action").onclick = () => {
    // Close the sheet's own history entry before starting another screen.
    window.addEventListener("popstate", onConfirm, {once:true});
    byId("confirm-sheet").close();
  };
  openSheet("confirm-sheet");
}
for (const button of document.querySelectorAll("[data-dismiss]")) {
  button.addEventListener("click", () => button.closest("dialog").close());
}

history.replaceState({screen:"home", depth}, "");
window.addEventListener("popstate", event => {
  returning = false;
  const sheet = document.querySelector("dialog[open]");
  if (sheet && sheet.id !== event.state?.sheet) sheet.close();
  const target = event.state?.screen;
  const screen = target === "quick" || target === "setup" || (target === "game" && round) ? target : "home";
  const nextDepth = event.state?.depth ?? 0;
  const direction = nextDepth < depth ? "back" : "forward";
  depth = nextDepth;
  if (main.dataset.screen !== screen) displayScreen(screen, direction);
  else if (screen === "game") setImmersive(!!event.state?.immersive);
  if (event.state?.sheet && !byId(event.state.sheet).open) showSheet(event.state.sheet);
});
function setImmersive(enabled) {
  if (main.classList.contains("immersive") === enabled) return;
  main.classList.toggle("immersive", enabled);
  byId("exit-immersive").hidden = !enabled;
  if (main.dataset.screen === "game") {
    byId(enabled ? "exit-immersive" : "immerse").focus({preventScroll:true});
  }
}

function enterImmersive() {
  history.pushState({...history.state, immersive:true}, "");
  setImmersive(true);
}
byId("immerse").addEventListener("click", enterImmersive);
byId("exit-immersive").addEventListener("click", goBack);
window.addEventListener("keydown", event => {
  if (main.dataset.screen !== "game" || event.repeat || event.ctrlKey || event.metaKey ||
      event.altKey || event.isComposing || document.querySelector("dialog[open]")) return;
  if (event.key.toLowerCase() === "f") {
    if (main.classList.contains("immersive")) goBack();
    else enterImmersive();
  } else if (event.key === "Escape" && main.classList.contains("immersive")) {
    goBack();
  }
});

byId("enter").addEventListener("click", () => navigate("quick"));
for (const id of ["resume", "home-resume"]) {
  byId(id).addEventListener("click", () => {
    syncRound();
    if (round) navigate("game");
  });
}
byId("end-round").addEventListener("click", () => {
  if (syncRound() || !round) return;
  const target = round;
  confirmAction("结束当前牌局？", "本机的牌局进度会被清除，常用牌组会保留。", "结束牌局", async () => {
    if (syncRound() || round !== target) return notice("牌局已变更，请重新确认");
    const result = await roundStore.save(null);
    if (result === "conflict") {
      syncRound();
      return notice("牌局已变更，请重新确认");
    }
    if (result !== "saved") return notice("未能结束牌局，原进度仍在本机。请重试");
    stopTimer();
    round = null;
    showResume();
  });
});
byId("nav-back").addEventListener("click", goBack);
byId("custom").addEventListener("click", () => navigate("setup"));
for (const button of document.querySelectorAll(".presets button")) {
  button.addEventListener("click", () => {
    const level = button.dataset.level;
    startNew({levels:[level], indices:[...catalog.values()].filter(entry => entry.level === level).map(entry => entry.index)});
  });
}
byId("edit").addEventListener("click", () => navigate("setup"));
byId("guide").addEventListener("click", () => openSheet("guide-help"));

function startNew(settings, replace = false, name = "") {
  syncRound();
  const target = round;
  function start() {
    if (syncRound() || target !== round) return notice("牌局已变更，请重新确认");
    reshuffle(settings, name);
    navigate("game", replace);
  }
  if (round?.cursor) {
    confirmAction("开始新牌局？", `新牌局会替换「${roundTitle()}」的进度。已保存的常用牌组不会改变。`, "开始新局", start);
  } else start();
}

function applyDeck(selection) {
  if (history.state?.editing && syncRound()) return;
  if (!history.state?.editing || !round) return startNew(selection, true, library.nameFor(selection));

  // Preserve both sides of the cursor, including timers on undone cards.
  // Only shuffle new cards, and append them after the existing order.
  const added = new Set(selection.indices);
  const order = [];
  const times = {};
  let cursor = 0;
  round.order.forEach((id, i) => {
    if (!added.delete(id)) return;
    order.push(id);
    if (i < round.cursor) cursor++;
    const ms = round.times[i + 1];
    const max = timerSeconds(cardFor(catalog.get(id), selection.filters)) * 1000;
    if (ms != null && max) times[order.length] = Math.min(ms, max);
  });
  const removed = round.cursor && !selection.indices.includes(round.order[round.cursor - 1]);
  order.push(...shuffle([...added]));
  round = {settings:selection, order, cursor, times, name:round.name};
  lastAction = -Infinity;
  persist();
  goBack();
  if (removed) notice("已移除当前牌，其余进度已保留");
}

const levelNames = ["破冰", "升温", "进阶", "大胆"];
function deckTitle(settings) {
  if (settings.levels.length >= 3) return settings.levels.length === 4 ? "四档混合" : "三档混合";
  return settings.levels.map(level => levelNames[Number(level)-1]).join(" · ");
}
function describe(settings) {
  return `${deckTitle(settings)} · ${settings.indices.length} 张`;
}
function roundTitle() {
  return round.name || deckTitle(round.settings);
}
function showResume() {
  byId("current-game").hidden = !round;
  byId("home-resume").hidden = !round;
  byId("enter").className = round ? "quiet" : "primary";
  byId("enter-label").textContent = round ? "选牌组" : "进入牌桌";
  const total = round?.order.length;
  const progress = round && (round.cursor === total ? "已翻完" : `剩余 ${total - round.cursor} / ${total} 张`);
  const summary = byId("summary");
  if (!round) {
    summary.textContent = `四个尺度 · ${catalog.size} 张牌 · 自选牌组`;
    byId("resume-detail").textContent = "";
    return;
  }
  const name = document.createElement("b");
  name.textContent = roundTitle();
  const detail = document.createElement("span");
  detail.textContent = "· " + progress;
  summary.replaceChildren(name, detail);
  byId("resume-detail").textContent = round.name ? `${round.name} · ${progress}` : progress;
}

let duration = 0;
let timeLeft = 0;
let timerTask = null;
let deadline = 0;
let installPrompt = null;

function showCard() {
  const {order, cursor, settings, times} = round;
  const remaining = order.length - cursor;
  byId("round").textContent = roundTitle();
  byId("round-progress").max = order.length;
  byId("round-progress").value = cursor;
  drawButton.disabled = false;
  byId("undo").disabled = cursor === 0;
  resetButton.hidden = !cursor || !remaining;
  status.textContent = remaining ? `剩余 ${remaining} / ${order.length} 张` : "剩余 0 张";
  render(cursor ? cardFor(catalog.get(order[cursor-1]), settings.filters) : null, times[cursor]);
}

function stopTimer() {
  clearTimeout(timerTask);
  timerTask = null;
}

function vibrate(pattern) {
  if (!document.hidden && navigator.userActivation?.hasBeenActive && !reduceMotion.matches) {
    navigator.vibrate?.(pattern);
  }
}

function showTime() {
  const seconds = Math.ceil(timeLeft / 1000);
  const clock = byId("remaining");
  const display = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  if (clock.textContent !== display) clock.textContent = display;
  clock.style.setProperty("--left", `${100 * timeLeft / duration}%`);
}

function prepareTimer(card, savedTime) {
  stopTimer();
  duration = timerSeconds(card) * 1000;
  timeLeft = savedTime ?? duration;
  const timer = byId("timer");
  timer.hidden = !duration;
  timer.classList.toggle("finished", savedTime === 0);
  byId("timer-status").textContent = savedTime == null ? "" : timeLeft ? "已暂停" : "时间到";
  timerButton.textContent = savedTime == null ? "开始计时" : timeLeft ? "继续计时" : "再计一次";
  if (duration) showTime();
}

function updateTimer(pausing = false) {
  timeLeft = Math.max(0, deadline - Date.now());
  showTime();
  if (!timeLeft) {
    stopTimer();
    timerButton.textContent = "再计一次";
    byId("timer-status").textContent = "时间到";
    byId("timer").classList.add("finished");
    round.times[round.cursor] = 0;
    persist();
    vibrate([80, 70, 80]);
  } else if (!pausing) {
    // Sleep until the displayed second changes. Pausing still uses the exact deadline.
    timerTask = setTimeout(updateTimer, timeLeft % 1000 || 1000);
  }
}

function pauseTimer() {
  if (timerTask === null) return;
  updateTimer(true);
  if (timeLeft) {
    stopTimer();
    timerButton.textContent = "继续计时";
    byId("timer-status").textContent = "已暂停";
    round.times[round.cursor] = timeLeft;
    persist();
  }
}

timerButton.addEventListener("click", () => {
  if (!duration) return;
  if (timerTask !== null) return pauseTimer();
  if (!timeLeft) timeLeft = duration;
  deadline = Date.now() + timeLeft;
  byId("timer").classList.remove("finished");
  timerButton.textContent = "暂停";
  byId("timer-status").textContent = "计时中";
  round.times[round.cursor] = timeLeft;
  persist();
  updateTimer();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseTimer();
});
window.addEventListener("pagehide", () => {
  pauseTimer();
  roundStore?.flush();
});

function render(card, savedTime) {
  const text = card ? (card.textFree ?? card.text) : "轻点牌背，或左右滑动翻牌";
  cardView.querySelector(".card-scroll").scrollTop = 0;
  cardView.dataset.state = card ? "drawn" : "ready";
  cardView.classList.toggle("has-card", Boolean(card));
  cardView.dataset.length = text.length > 65 ? "long" : text.length <= 32 ? "short" : "medium";
  byId("card-header").hidden = !card;
  byId("card-title").hidden = !!card;
  byId("kind").textContent = types[card?.type] ?? "";
  byId("card-text").textContent = text;
  renderPose(card?.pose);
  drawButton.textContent = !card ? "翻开卡牌" : round.cursor < round.order.length ? "翻下一张" : "重新洗牌";
  byId("flip").hidden = !!card;
  cardView.dataset.kind = card?.type ?? "";

  const details = byId("details");
  details.replaceChildren();
  const labels = [];
  if (card) {
    if (card.allin) labels.push("全员参与");
    if (card.np && !card.allin) labels.push(`${card.np} 人参与`);
    if (card.pick) labels.push("需要选人");
    if (card.requires?.length) {
      labels.push(`需要：${card.requires.map((key) => requirements[key] ?? key).join("、")}`);
    }
  }
  for (const label of labels) {
    const chip = document.createElement("span");
    chip.textContent = label;
    details.append(chip);
  }
  details.hidden = !labels.length;
  prepareTimer(card, savedTime);
}

function shuffle(order) {
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function reshuffle(settings, name) {
  stopTimer();
  finishFlip();
  round = {settings, order:shuffle([...settings.indices]), cursor:0, times:{}, name};
  persist();
  lastAction = -Infinity;
}

let outgoingFace;
function finishFlip() {
  cardView.getAnimations().forEach(animation => animation.cancel());
  outgoingFace?.remove();
  outgoingFace = null;
}
// Only animate the visible face. Update the live content synchronously so
// controls, assistive tech and progress never have to wait for the animation.
function flipCard(direction) {
  finishFlip();
  const start = cardView.style.transform;
  cardView.style.transform = "";
  if (reduceMotion.matches) return;
  const oldFace = cardView.cloneNode(false);
  const scroll = cardView.querySelector(".card-scroll");
  const scrollCopy = scroll.cloneNode(true);
  oldFace.append(scrollCopy);
  if (!byId("timer").hidden) oldFace.append(byId("timer").cloneNode(true));
  oldFace.removeAttribute("id");
  oldFace.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
  oldFace.inert = true;
  oldFace.setAttribute("aria-hidden", "true");
  outgoingFace = oldFace;
  cardView.after(oldFace);
  if (scroll.scrollTop) scrollCopy.scrollTop = scroll.scrollTop;
  const turn = angle => `perspective(1100px) rotateY(${angle * direction}deg)`;
  const outgoing = oldFace.animate([{transform:start || turn(0)}, {transform:turn(90)}],
    {duration:125, easing:"ease-in", fill:"forwards"});
  outgoing.onfinish = outgoing.oncancel = () => {
    oldFace.remove();
    if (outgoingFace === oldFace) outgoingFace = null;
  };
  cardView.animate([{transform:turn(-90)}, {transform:turn(0)}],
    {delay:125, duration:175, easing:"ease-out", fill:"backwards"});
}

let lastAction = -Infinity;
let lastStep = 0;
function moveCard(step, direction) {
  if (main.dataset.screen !== "game" || syncRound()) return;
  if (step < 0 && !round.cursor) return;
  // Debounce double taps, but let a mistaken flip be undone immediately.
  if (performance.now() - lastAction < 320 && step === lastStep) {
    cancelSwipe();
    return;
  }
  lastStep = step;
  if (step > 0 && round.cursor === round.order.length) {
    openSheet("shuffle-help");
    return;
  }
  lastAction = performance.now();
  drawButton.focus({preventScroll:true});
  pauseTimer();
  flipCard(direction);
  round.cursor += step;
  showCard();
  persist();
  vibrate(12);
}
drawButton.addEventListener("click", () => moveCard(1, 1));
byId("flip").addEventListener("click", event => {
  // Captured mouse drags can synthesize a click even after leaving the card.
  // Keyboard and assistive activations have no pointer click count.
  if (!dragged || event.detail === 0) moveCard(1, 1);
});
byId("pose-open").addEventListener("click", event => {
  if ((dragged && event.detail !== 0) || syncRound() || !round) return;
  openSheet("pose-sheet", {cardId:round.order[round.cursor-1]});
});
byId("undo").addEventListener("click", () => moveCard(-1, -1));

let swipe = null;
let dragFrame = 0;
function cancelSwipe() {
  swipe = null;
  cancelAnimationFrame(dragFrame);
  dragFrame = 0;
  const transform = cardView.style.transform;
  cardView.style.transform = "";
  if (transform && !reduceMotion.matches) {
    cardView.animate([{transform}, {transform:"none"}], {duration:160, easing:"ease-out"});
  }
}
function followSwipe() {
  dragFrame = 0;
  if (!swipe) return;
  const tilt = Math.max(-1, Math.min(1, swipe.dx / swipe.width));
  cardView.style.transform = `perspective(1100px) translateX(${tilt * 34}px) rotateY(${tilt * 32}deg)`;
}
let dragged = false;
cardView.addEventListener("pointerdown", event => {
  if (!event.isPrimary) return cancelSwipe();
  dragged = false;
  if (event.button !== 0 || event.target.closest(".timer") || round.cursor === round.order.length) {
    cancelSwipe();
    return;
  }
  swipe = {id:event.pointerId, x:event.clientX, y:event.clientY, width:cardView.clientWidth, dx:0};
  event.target.setPointerCapture(event.pointerId);
});
function trackDrag(event) {
  if (event.pointerId !== swipe?.id) return;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  if (Math.hypot(dx, dy) > 10) dragged = true;
  if (!dragged || reduceMotion.matches) return;
  swipe.dx = Math.abs(dx) > 1.5 * Math.abs(dy) ? dx : 0;
  if (!dragFrame) dragFrame = requestAnimationFrame(followSwipe);
}
cardView.addEventListener("pointermove", trackDrag);
cardView.addEventListener("pointercancel", () => {
  dragged = true;
  cancelSwipe();
});
cardView.addEventListener("lostpointercapture", event => {
  if (event.pointerId === swipe?.id) cancelSwipe();
});
cardView.addEventListener("pointerup", event => {
  if (event.pointerId !== swipe?.id) return;
  trackDrag(event);
  const box = cardView.parentElement.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right ||
      event.clientY < box.top || event.clientY > box.bottom) dragged = true;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  if (Math.abs(dx) >= Math.max(42, swipe.width * .15) && Math.abs(dx) > Math.abs(dy) * 1.5) {
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    swipe = null;
    moveCard(1, Math.sign(dx));
  } else cancelSwipe();
});
resetButton.addEventListener("click", () => openSheet("shuffle-help"));
byId("confirm-shuffle").addEventListener("click", () => {
  if (syncRound() || !round) return;
  reshuffle(round.settings, round.name);
  showCard();
});

for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("close", () => {
    if (history.state?.sheet === dialog.id) goBack();
  });
  dialog.addEventListener("click", event => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right ||
        event.clientY < box.top || event.clientY > box.bottom) dialog.close();
  });
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installButton.hidden = true;
});
if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone) {
  installButton.hidden = true;
}
installButton.addEventListener("click", async () => {
  if (!installPrompt) {
    openSheet("install-help");
    return;
  }
  const prompt = installPrompt;
  installPrompt = null;
  try {
    await prompt.prompt();
  } catch {
    openSheet("install-help");
  }
});

export async function loadDeck() {
  const response = await fetch("./cards-cn.json?v=22");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  catalog = createCatalog(data);
  roundStore = createRoundStore(catalog);
  round = roundStore.load();
  deckPicker = createDeckPicker({catalog, types, requirements, timerSeconds, applyDeck,
    saveDeck:settings => library.save(settings)});
  library = createLibrary({catalog, describe, forPlay:deckPicker.forPlay, start:(settings, name) => startNew(settings, false, name),
    edit:id => navigate("setup", false, id), openSheet, confirmAction, notice});
  showResume();
  for (const button of document.querySelectorAll(".presets button")) {
    button.querySelector("i").dataset.count = data[button.dataset.level].length + " 张";
    button.disabled = false;
  }
  byId("quick-status").textContent = "";
}
