import { changeDeck, decksKey, loadDecks } from "./storage.js?v=22";

const byId = id => document.getElementById(id);

export function createLibrary({catalog, describe, forPlay, start, edit, openSheet, confirmAction, notice}) {
  let decks = loadDecks(catalog);
  const list = byId("saved-decks");
  const expand = byId("all-saved");
  const sheet = byId("save-sheet");
  const name = byId("deck-name");
  const error = byId("name-error");
  let editing, saved;
  function refresh() {
    decks = loadDecks(catalog);
    render();
  }
  window.addEventListener("storage", event => {
    if (event.key === decksKey || event.key === null) refresh();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) refresh();
  });
  expand.addEventListener("click", () => {
    expand.setAttribute("aria-expanded", String(expand.getAttribute("aria-expanded") !== "true"));
    render();
  });

  function remove(deck) {
    confirmAction("删除常用牌组？", `「${deck.name}」会从本机移除，正在玩的牌局不受影响。`, "删除", async () => {
      const result = await changeDeck(catalog, deck, null);
      if (result === "unavailable") return notice("未能删除，请检查浏览器存储权限");
      refresh();
      if (result === "conflict") return notice("牌组已在其他页面变更，请重新确认");
      notice("已删除常用牌组", true);
    });
  }

  function render() {
    byId("library").hidden = !decks.length;
    list.replaceChildren();
    expand.hidden = decks.length <= 2;
    const expanded = expand.getAttribute("aria-expanded") === "true";
    expand.textContent = expanded ? "收起" : `全部 ${decks.length} 组`;
    for (const deck of expanded ? decks : decks.slice(0, 2)) {
      const settings = forPlay(deck.settings);
      const row = document.createElement("div");
      row.className = "saved-row";
      const play = document.createElement("button");
      play.className = "saved-start";
      play.type = "button";
      play.disabled = !settings.indices.length;
      play.setAttribute("aria-label", `开始「${deck.name}」，共 ${settings.indices.length} 张`);
      const title = document.createElement("strong");
      title.textContent = deck.name;
      const detail = document.createElement("small");
      detail.textContent = play.disabled ? "无匹配牌，请编辑筛选" : describe(settings);
      play.append(title, detail);
      play.addEventListener("click", () => start(settings, deck.name));
      row.append(play);
      for (const [action, label, run] of [["edit", "编辑", () => edit(deck.id)], ["delete", "删除", () => remove(deck)]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "deck-action " + action;
        button.textContent = label;
        button.setAttribute("aria-label", `${label}「${deck.name}」`);
        button.addEventListener("click", run);
        row.append(button);
      }
      list.append(row);
    }
  }

  function showEditorTitle() {
    const deck = decks.find(item => item.id === history.state?.savedId);
    editing = deck;
    saved = null;
    byId("setup-title").textContent = deck ? "编辑常用牌组" : "自定义牌组";
    byId("save-deck").querySelector("span").textContent = deck ? "更新常用" : "存为常用";
  }

  function save(settings) {
    const deck = editing;
    byId("save-title").textContent = deck ? "更新常用牌组" : "存为常用牌组";
    byId("save-detail").textContent = describe(settings) + " · 仅保存在本机";
    name.value = deck?.name ?? "";
    error.textContent = "";
    byId("save-form").onsubmit = async event => {
      event.preventDefault();
      const value = name.value.trim();
      if (!value) {
        error.textContent = "请填写牌组名称";
        return name.focus();
      }
      const submit = sheet.querySelector('[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      const result = await changeDeck(catalog, deck, {name:value, settings});
      submit.disabled = false;
      if (result !== "saved") {
        error.textContent = result === "duplicate" ? "已有同名牌组，请换个名字" :
          result === "conflict" ? "牌组已在其他页面变更，请返回选牌页重新编辑" :
          "无法保存，请检查浏览器的存储权限和可用空间";
        return name.focus();
      }
      refresh();
      saved = {name:value, settings};
      if (deck) editing = decks.find(item => item.id === deck.id);
      sheet.close();
      notice(deck ? "常用牌组已更新" : "已保存，可在选牌页一键开局", true);
    };
    openSheet("save-sheet");
    name.focus();
    name.select();
  }

  name.addEventListener("input", () => { error.textContent = ""; });
  render();
  function nameFor(settings) {
    if (saved && settings.indices.length === saved.settings.indices.length &&
        settings.indices.every((id, i) => saved.settings.indices[i] === id)) return saved.name;
    return editing?.name ?? "";
  }
  return {current:() => editing, showEditorTitle, save, nameFor};
}
