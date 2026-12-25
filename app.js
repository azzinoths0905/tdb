import { createDeckPicker } from "./deck.js?v=17";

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
let gameSettings = null;
let catalog = [];

function timerSeconds(card) {
  return card?.timer && card.duration > 0 ? card.duration : 0;
}

let depth = 0;
let returning = false;
const positions = new Map();
history.scrollRestoration = "manual";
function displayScreen(screen, direction = "forward") {
  if (screen !== "game") pauseTimer();
  main.dataset.screen = screen;
  byId("immerse").hidden = screen !== "game";
  setImmersive(screen === "game" && !!history.state?.immersive);
  byId("nav-back").hidden = screen === "home";
  byId("nav-back").setAttribute("aria-label", history.state?.editing ? "返回牌桌，放弃未保存的设置" : "返回上一页");
  byId("resume").hidden = !gameSettings;
  if (screen === "setup") deckPicker.open(gameSettings, history.state?.editing);
  const previous = direction === "back" ? positions.get(depth) : null;
  const heading = byId({home:"enter", quick:"quick-title", setup:"setup-title", game:"round"}[screen]);
  const focus = previous?.focus?.checkVisibility?.() ? previous.focus : heading;
  focus.focus({preventScroll:true});
  window.scrollTo(0, previous?.y ?? 0);
  if (!reduceMotion.matches) {
    const panel = main.querySelector({home:".intro", quick:".quick", setup:".settings", game:".play"}[screen]);
    panel.animate([
      {opacity:0.6, transform:`translateX(${direction === "back" ? -16 : 20}px)`},
      {opacity:1, transform:"translateX(0)"}
    ], {duration:180, easing:"ease-out"});
  }
}

function navigate(screen, replace = false) {
  if (!replace) {
    positions.set(depth, {y:scrollY, focus:document.activeElement});
    depth++;
  }
  const state = { screen, depth, editing: screen === "setup" && main.dataset.screen === "game" };
  if (replace) history.replaceState(state, "");
  else history.pushState(state, "");
  displayScreen(screen);
}
function goBack() {
  if (returning) return;
  returning = true;
  history.back();
}
function openSheet(id) {
  history.pushState({...history.state, sheet:id}, "");
  byId(id).showModal();
}
history.replaceState({screen:"home", depth}, "");
window.addEventListener("popstate", event => {
  returning = false;
  const sheet = document.querySelector("dialog[open]");
  if (sheet && sheet.id !== event.state?.sheet) sheet.close();
  const target = event.state?.screen;
  const screen = target === "quick" || target === "setup" || (target === "game" && gameSettings) ? target : "home";
  const nextDepth = event.state?.depth ?? 0;
  const direction = nextDepth < depth ? "back" : "forward";
  depth = nextDepth;
  if (main.dataset.screen !== screen) displayScreen(screen, direction);
  else if (screen === "game") setImmersive(!!event.state?.immersive);
  if (event.state?.sheet && !byId(event.state.sheet).open) byId(event.state.sheet).showModal();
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
byId("resume").addEventListener("click", () => navigate("game"));
byId("nav-back").addEventListener("click", goBack);
byId("custom").addEventListener("click", () => navigate("setup"));
for (const button of document.querySelectorAll(".presets button")) {
  button.addEventListener("click", () => {
    const level = button.dataset.level;
    gameSettings = {levels: [level], indices: catalog.filter(entry => entry.level === level).map(entry => entry.index)};
    reshuffle();
    navigate("game");
  });
}
byId("edit").addEventListener("click", () => navigate("setup"));
byId("guide").addEventListener("click", () => openSheet("guide-help"));

function applyDeck(selection, shouldShuffle) {
  const editing = history.state?.editing && gameSettings;
  gameSettings = selection;
  if (shouldShuffle) reshuffle();
  else showRound();
  if (editing) goBack();
  else navigate("game", true);
}

let pile = [];
let duration = 0;
let timeLeft = 0;
let interval = null;
let deadline = 0;
let installPrompt = null;

function showRound() {
  byId("round").textContent = `纯翻牌 · 尺度 ${gameSettings.levels.join("、")}`;
}

function updateControls() {
  const total = gameSettings.indices.length;
  drawButton.disabled = false;
  resetButton.hidden = !pile.length || pile.length === total;
  status.textContent = pile.length
    ? `剩余 ${pile.length} / ${total} 张`
    : "剩余 0 张";
}

function stopTimer() {
  clearInterval(interval);
  interval = null;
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

function prepareTimer(card) {
  stopTimer();
  duration = timerSeconds(card) * 1000;
  timeLeft = duration;
  const timer = byId("timer");
  timer.hidden = !duration;
  timer.classList.remove("finished");
  byId("timer-status").textContent = "";
  timerButton.textContent = "开始计时";
  if (duration) showTime();
}

function updateTimer() {
  if (interval === null) return;
  timeLeft = Math.max(0, deadline - Date.now());
  showTime();
  if (!timeLeft) {
    stopTimer();
    timerButton.textContent = "再计一次";
    byId("timer-status").textContent = "时间到";
    byId("timer").classList.add("finished");
    vibrate([80, 70, 80]);
  }
}

function pauseTimer() {
  if (interval === null) return;
  updateTimer();
  if (timeLeft) {
    stopTimer();
    timerButton.textContent = "继续计时";
    byId("timer-status").textContent = "已暂停";
  }
}

timerButton.addEventListener("click", () => {
  if (!duration) return;
  if (interval !== null) return pauseTimer();
  if (!timeLeft) timeLeft = duration;
  deadline = Date.now() + timeLeft;
  byId("timer").classList.remove("finished");
  timerButton.textContent = "暂停";
  byId("timer-status").textContent = "计时中";
  interval = setInterval(updateTimer, 100);
  updateTimer();
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) updateTimer();
});

function render(card) {
  const text = card ? (card.textFree ?? card.text) : "轻点牌背，或左右滑动翻牌";
  cardView.querySelector(".card-scroll").scrollTop = 0;
  cardView.dataset.state = card ? "drawn" : "ready";
  cardView.classList.toggle("has-card", Boolean(card));
  cardView.toggleAttribute("data-long", text.length > 65);
  byId("card-header").hidden = !card;
  byId("card-title").hidden = !!card;
  byId("kind").textContent = types[card?.type] ?? "";
  byId("card-text").textContent = text;
  drawButton.textContent = !card ? "翻开卡牌" : pile.length ? "翻下一张" : "重新洗牌";
  byId("flip").hidden = !!card;
  cardView.dataset.kind = card?.type ?? "";
  showRound();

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
  prepareTimer(card);
}

function reshuffle() {
  pile = gameSettings.indices.map(index => catalog[index].card);
  for (let i = pile.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pile[i], pile[j]] = [pile[j], pile[i]];
  }
  render(null);
  updateControls();
}

// Keep the previous face visible until the card is edge-on. The live face
// updates synchronously, so navigation and the timer never wait on an animation.
function flipCard(direction) {
  if (reduceMotion.matches) return;
  const oldFace = cardView.cloneNode(true);
  oldFace.querySelector("#flip").remove();
  oldFace.removeAttribute("id");
  oldFace.querySelectorAll("[id]").forEach(el => el.removeAttribute("id"));
  oldFace.inert = true;
  oldFace.setAttribute("aria-hidden", "true");
  cardView.after(oldFace);
  oldFace.querySelector(".card-scroll").scrollTop = cardView.querySelector(".card-scroll").scrollTop;
  const turn = angle => `perspective(1100px) rotateY(${angle * direction}deg)`;
  const outgoing = oldFace.animate([{transform:turn(0)}, {transform:turn(90)}],
    {duration:155, easing:"ease-in", fill:"forwards"});
  outgoing.onfinish = outgoing.oncancel = () => oldFace.remove();
  cardView.animate([
    {transform:turn(-90), filter:"brightness(1.35)"},
    {transform:turn(0), filter:"brightness(1)"},
  ], {delay:155, duration:220, easing:"ease-out", fill:"backwards"});
}

let lastAction = -Infinity;
function drawCard(direction = 1) {
  if (main.dataset.screen !== "game" || performance.now() - lastAction < 400) return;
  lastAction = performance.now();
  drawButton.focus({preventScroll:true});
  if (!pile.length) {
    reshuffle();
    return;
  }
  flipCard(direction);
  render(pile.pop());
  updateControls();
  vibrate(12);
}
drawButton.addEventListener("click", () => drawCard());
byId("flip").addEventListener("click", () => drawCard());

let swipe = null;
cardView.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0 || event.target.closest(".timer") || !pile.length) {
    swipe = null;
    return;
  }
  swipe = {id:event.pointerId, x:event.clientX, y:event.clientY};
  event.target.setPointerCapture(event.pointerId);
});
cardView.addEventListener("pointercancel", () => { swipe = null; });
cardView.addEventListener("pointerup", event => {
  if (event.pointerId !== swipe?.id) return;
  const dx = event.clientX - swipe.x;
  const dy = event.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) >= Math.max(42, cardView.clientWidth * .15) && Math.abs(dx) > Math.abs(dy) * 1.5) {
    drawCard(Math.sign(dx));
  }
});
resetButton.addEventListener("click", () => openSheet("shuffle-help"));
byId("confirm-shuffle").addEventListener("click", reshuffle);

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
  const response = await fetch("./cards-cn.json?v=3");
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  for (const level of ["1", "2", "3", "4"]) {
    if (!Array.isArray(data[level]) || !data[level].length) {
      throw new Error(`Missing level ${level}`);
    }
  }
  catalog = Object.entries(data).flatMap(([level, cards]) =>
    cards.map(card => ({level, card}))
  ).map((entry, index) => ({...entry, index}));
  deckPicker = createDeckPicker({catalog, types, requirements, timerSeconds, applyDeck});
  for (const button of document.querySelectorAll(".presets button")) button.disabled = false;
  byId("quick-status").textContent = "";
}
