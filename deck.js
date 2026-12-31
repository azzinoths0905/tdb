const byId = id => document.getElementById(id);

// A pair-only selection uses the same variant for the checklist, filters and table.
export function cardFor(entry, filters) {
  const pair = filters?.get("pair");
  return pair?.size === 1 && pair.has("适用双人") ? entry.pair : entry.card;
}

export function createCatalog(data) {
  const catalog = new Map();
  for (const level of ["1", "2", "3", "4"]) {
    if (!Array.isArray(data[level]) || !data[level].length) throw Error("Missing level " + level);
    for (const card of data[level]) {
      const index = card.id;
      if (!Number.isSafeInteger(index) || index < 0 || catalog.has(index)) throw Error("Invalid card ID");
      const pair = card.text2 ? {
        ...card, textFree: card.text2, pick: null, allin: false,
        np: card.allin || card.pick ? 2 : card.np,
        pose: card.pose2 ?? card.pose,
        duration: card.duration2 ?? card.duration,
        requires: card.requires2 ?? card.requires,
      } : card;
      catalog.set(index, {level, card, pair, index});
    }
  }
  return catalog;
}

function checkbox(text, parent) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  const caption = document.createElement("span");
  input.type = "checkbox";
  input.value = text;
  caption.textContent = text;
  label.append(input, caption);
  parent?.append(label);
  return input;
}

function syncParent(parent, children) {
  const count = children.filter(option => option.checked).length;
  parent.checked = count === children.length;
  parent.indeterminate = count > 0 && !parent.checked;
}

// A shortcut changes the same inputs as the expanded filter, never a second set of rules.
function buildGroup({key, name, valuesFor, shortcut}, catalog, refresh) {
  const values = [...new Set(catalog.flatMap(({card}) => valuesFor(card)))];
  const group = document.createElement("fieldset");
  group.className = "multi-filter";
  const legend = document.createElement("legend");
  legend.textContent = name;
  group.append(legend);
  const all = checkbox("全选", group);
  let options, timed, durations, previous;
  if (key === "time") {
    const untimed = checkbox("无需计时", group);
    timed = checkbox("需要计时", group);
    const row = document.createElement("div");
    row.className = "duration-options";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "计时时长");
    group.append(row);
    durations = values.filter(v => v !== untimed.value)
      .sort((a,b) => parseInt(a) - parseInt(b)).map(value => checkbox(value, row));
    options = [untimed, ...durations];
  } else {
    options = values.map(value => checkbox(value, group));
  }
  group.addEventListener("change", event => {
    previous = undefined;
    if (event.target === all) {
      for (const input of options) input.checked = all.checked;
    } else if (event.target === timed) {
      for (const input of durations) input.checked = timed.checked;
    }
    refresh();
  });
  const button = document.querySelector(`#shortcuts [data-filter="${key}"]`);
  if (button) {
    button.addEventListener("click", () => {
      const enable = button.getAttribute("aria-pressed") !== "true";
      const checked = options.filter(input => input.checked).map(input => input.value);
      if (enable) previous = checked.length < options.length ? checked : undefined;
      const keep = key === "requirements" && checked.some(shortcut);
      for (const input of options) {
        if (!enable && previous) input.checked = previous.includes(input.value);
        else if (!keep || !shortcut(input.value)) input.checked = !enable || shortcut(input.value);
      }
      if (!enable) previous = undefined;
      refresh();
    });
  }
  byId("deck-filters").append(group);
  return {
    key, valuesFor,
    restore(saved, original) {
      previous = original;
      for (const input of options) input.checked = !saved || saved.has(input.value);
    },
    get previous() { return previous; },
    read() {
      syncParent(all, options);
      if (timed) syncParent(timed, durations);
      const chosen = new Set(options.filter(input => input.checked).map(input => input.value));
      if (button) {
        const active = key === "requirements" ? chosen.size > 0 && [...chosen].every(shortcut) :
          options.every(input => input.checked === shortcut(input.value));
        button.setAttribute("aria-pressed", String(active));
      }
      return all.checked ? null : chosen;
    },
  };
}

export function createDeckPicker({catalog, types, requirements, timerSeconds, applyDeck, saveDeck}) {
  const entries = [...catalog.values()];
  const facets = [
    {key:"type", name:"牌型", valuesFor:c => [types[c.type]]},
    {key:"players", name:"参与人数", valuesFor:c => [c.allin ? "全员参与" : c.np ? `${c.np} 人参与` : "未标注人数"]},
    {key:"pair", name:"双人适用性", valuesFor:c => [c.exclude2 || c.np > 2 ? "不适用双人" : "适用双人"],
      shortcut:value => value === "适用双人"},
    {key:"time", name:"计时", valuesFor:c => [timerSeconds(c) ? `${timerSeconds(c)} 秒` : "无需计时"],
      shortcut:value => value === "无需计时"},
    {key:"pick", name:"是否需要选人", valuesFor:c => [c.pick ? "需要选人" : "无需选人"]},
    {key:"requirements", name:"允许的特殊要求",
      valuesFor:c => c.requires?.length ? c.requires.map(key => requirements[key] ?? key) : ["无特殊要求"],
      shortcut:value => value !== "道具"},
  ];
  const groups = facets.map(facet => buildGroup(facet, entries, refresh));
  const levels = [...document.querySelectorAll('[name="free-level"]')];
  const allLevels = byId("all-levels");
  const lists = byId("deck-groups");
  const apply = byId("apply");
  const save = byId("save-deck");
  let editing, filters, omitted, matches, indices, activeLevels;

  function updateCount() {
    // Manual exclusions survive narrowing and widening the filters.
    indices = matches.filter(entry => !omitted.has(entry.index)).map(entry => entry.index);
    const count = indices.length;
    const empty = !activeLevels.length ? "请至少选择一个尺度" :
      !matches.length ? "没有匹配的牌，请调整筛选" : "请至少选一张牌";
    byId("deck-count").textContent = count ? `已选 ${count} / ${matches.length} 张` : empty;
    save.disabled = apply.disabled = !count;
    const action = editing ? "保存设置" : "开始游戏";
    apply.textContent = count ? `${action} · ${count} 张` : empty;
  }

  function createList(type, title) {
    let visible = [];
    const rows = new Map();
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const toggle = document.createElement("button");
    details.dataset.type = type;
    toggle.type = "button";
    toggle.className = "quiet";
    details.append(summary, toggle);
    function update() {
      const count = visible.filter(entry => !omitted.has(entry.index)).length;
      summary.textContent = `${title} · ${count} / ${visible.length}`;
      toggle.textContent = count === visible.length ? "取消全选" : "全选";
      toggle.setAttribute("aria-pressed", count === visible.length ? "true" : count ? "mixed" : "false");
    }
    function select(index, checked) {
      if (checked) omitted.delete(index);
      else omitted.add(index);
    }
    function populate() {
      if (!details.open) return;
      const labels = [];
      for (const entry of visible) {
        const {index, level} = entry;
        const card = cardFor(entry, filters);
        let input = rows.get(index);
        if (!input) {
          input = checkbox("");
          input.value = index;
          rows.set(index, input);
        }
        const label = `尺度 ${level} · ${card.textFree ?? card.text}`;
        if (input.nextSibling.textContent !== label) input.nextSibling.textContent = label;
        input.checked = !omitted.has(index);
        labels.push(input.parentElement);
      }
      if (details.childElementCount !== labels.length + 2 ||
          labels.some((label, i) => label !== details.children[i + 2])) {
        details.replaceChildren(summary, toggle, ...labels);
      }
    }
    details.addEventListener("toggle", populate);
    details.addEventListener("change", event => {
      select(Number(event.target.value), event.target.checked);
      update();
      updateCount();
    });
    toggle.addEventListener("click", () => {
      const checked = visible.some(entry => omitted.has(entry.index));
      for (const input of details.querySelectorAll("input")) {
        input.checked = checked;
        select(Number(input.value), checked);
      }
      update();
      updateCount();
    });
    return {
      details,
      show(items) {
        visible = items;
        if (!visible.length) {
          details.remove();
          return;
        }
        update();
        if (details.open) populate();
        else if (details.childElementCount > 2) details.replaceChildren(summary, toggle);
      },
    };
  }
  const sections = Object.keys(types).map(type => ({type, ...createList(type, types[type])}));

  function matchesFilters(card, choices) {
    return groups.every(({key,valuesFor}) =>
      !choices.has(key) || valuesFor(card).every(value => choices.get(key).has(value)));
  }

  function refresh() {
    syncParent(allLevels, levels);
    activeLevels = levels.filter(input => input.checked).map(input => input.value);
    filters = new Map();
    for (const group of groups) {
      const chosen = group.read();
      if (chosen) filters.set(group.key, chosen);
    }
    // A card with several requirements must pass every one, even if one is allowed.
    matches = entries.filter(entry => activeLevels.includes(entry.level) && matchesFilters(cardFor(entry, filters), filters));
    byId("clear-filters").disabled = !filters.size;
    byId("filter-count").textContent = filters.size ? `已启用 ${filters.size} 项` : "";
    updateCount();
    let position = 0;
    for (const section of sections) {
      const items = matches.filter(({card}) => card.type === section.type);
      section.show(items);
      if (!items.length) continue;
      if (lists.children[position] !== section.details) lists.insertBefore(section.details, lists.children[position] ?? null);
      position++;
    }
  }

  byId("free-levels").addEventListener("change", event => {
    if (event.target === allLevels) {
      for (const input of levels) input.checked = allLevels.checked;
    }
    refresh();
  });
  byId("clear-filters").addEventListener("click", () => {
    for (const group of groups) group.restore();
    refresh();
  });
  function selection() {
    // A saved deck must stay independent when the player keeps editing.
    const previous = Object.fromEntries(groups.filter(g => g.previous).map(g => [g.key, g.previous]));
    return {levels:activeLevels, indices, filters, previous, omitted:new Set(omitted)};
  }
  apply.addEventListener("click", () => {
    if (indices.length) applyDeck(selection());
  });
  save.addEventListener("click", () => {
    if (indices.length) saveDeck(selection());
  });

  return {
    // Recheck old saved decks against corrected tags without adding cards or
    // changing the order of a game that is already in progress.
    forPlay(settings) {
      if (!settings.filters.size) return settings;
      const indices = settings.indices.filter(i => matchesFilters(cardFor(catalog.get(i), settings.filters), settings.filters));
      return {...settings, indices};
    },
    open(settings, isEditing) {
      editing = isEditing ? settings : null;
      omitted = new Set(settings?.omitted);
      for (const input of levels) input.checked = (settings?.levels ?? ["1"]).includes(input.value);
      for (const group of groups) group.restore(settings?.filters?.get(group.key), settings?.previous?.[group.key]);
      byId("filter-panel").open = false;
      for (const section of sections) section.details.open = false;
      refresh();
    },
  };
}
