const byId = id => document.getElementById(id);

function checkbox(text, parent) {
  const label = document.createElement("label");
  const input = document.createElement("input");
  const caption = document.createElement("span");
  input.type = "checkbox";
  input.value = text;
  caption.textContent = text;
  label.append(input, caption);
  parent.append(label);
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
  let options, timed, durations;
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
      // For "无需道具" keep other excluded requirements untouched.
      for (const input of options) {
        if (key === "requirements" && shortcut(input.value)) continue;
        input.checked = !enable || shortcut(input.value);
      }
      refresh();
    });
  }
  byId("deck-filters").append(group);
  return {
    key, valuesFor,
    restore(saved) {
      for (const input of options) input.checked = !saved || saved.has(input.value);
    },
    read() {
      syncParent(all, options);
      if (timed) syncParent(timed, durations);
      const chosen = new Set(options.filter(input => input.checked).map(input => input.value));
      if (button) {
        const active = key === "requirements" ? [...chosen].every(shortcut) :
          options.every(input => input.checked === shortcut(input.value));
        button.setAttribute("aria-pressed", String(active));
      }
      return all.checked ? null : chosen;
    },
  };
}

export function createDeckPicker({catalog, types, requirements, timerSeconds, applyDeck}) {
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
  const groups = facets.map(facet => buildGroup(facet, catalog, refresh));
  const levels = [...document.querySelectorAll('[name="free-level"]')];
  const allLevels = byId("all-levels");
  const lists = byId("deck-groups");
  const apply = byId("apply");
  let editing, filters, omitted, matches, indices, activeLevels, shouldShuffle;

  function updateCount() {
    // Manual exclusions survive narrowing and widening the filters.
    indices = matches.filter(entry => !omitted.has(entry.index)).map(entry => entry.index);
    const count = indices.length;
    const empty = !activeLevels.length ? "请至少选择一个尺度" :
      !matches.length ? "没有匹配的牌，请调整筛选" : "请至少选一张牌";
    byId("deck-count").textContent = count ? `已选 ${count} / ${matches.length} 张` : empty;
    apply.disabled = !count;
    shouldShuffle = !editing || count !== editing.indices.length ||
      indices.some((index, i) => index !== editing.indices[i]);
    const action = !editing ? "开始游戏" : shouldShuffle ? "保存并重新洗牌" : "保存设置";
    apply.textContent = count ? `${action} · ${count} 张` : empty;
  }

  function renderList(type, title, entries, expanded) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    const toggle = document.createElement("button");
    details.dataset.type = type;
    toggle.type = "button";
    toggle.className = "quiet";
    details.append(summary, toggle);
    function update() {
      const count = entries.filter(entry => !omitted.has(entry.index)).length;
      summary.textContent = `${title} · ${count} / ${entries.length}`;
      toggle.textContent = count === entries.length ? "取消全选" : "全选";
      toggle.setAttribute("aria-pressed", count === entries.length ? "true" : count ? "mixed" : "false");
    }
    function select(index, checked) {
      if (checked) omitted.delete(index);
      else omitted.add(index);
    }
    function populate() {
      if (!details.open || details.querySelector("input")) return;
      for (const {card, index, level} of entries) {
        const input = checkbox(`尺度 ${level} · ${card.textFree ?? card.text}`, details);
        input.value = index;
        input.checked = !omitted.has(index);
      }
    }
    details.addEventListener("toggle", populate);
    details.addEventListener("change", event => {
      select(Number(event.target.value), event.target.checked);
      update();
      updateCount();
    });
    toggle.addEventListener("click", () => {
      const checked = entries.some(entry => omitted.has(entry.index));
      for (const input of details.querySelectorAll("input")) {
        input.checked = checked;
        select(Number(input.value), checked);
      }
      update();
      updateCount();
    });
    update();
    details.open = expanded;
    if (expanded) populate();
    lists.append(details);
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
    matches = catalog.filter(({level,card}) => activeLevels.includes(level) &&
      groups.every(({key,valuesFor}) => !filters.has(key) || valuesFor(card).every(v => filters.get(key).has(v))));
    byId("clear-filters").disabled = !filters.size;
    byId("filter-count").textContent = filters.size ? `已启用 ${filters.size} 项` : "";
    updateCount();
    const expanded = [...lists.querySelectorAll("details[open]")].map(el => el.dataset.type);
    lists.replaceChildren();
    for (const [type,title] of Object.entries(types)) {
      const entries = matches.filter(({card}) => card.type === type);
      if (entries.length) renderList(type, title, entries, expanded.includes(type));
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
  apply.addEventListener("click", () => {
    if (!indices.length) return;
    applyDeck({levels:activeLevels, indices, filters, omitted}, shouldShuffle);
  });

  return {
    open(settings, isEditing) {
      editing = isEditing ? settings : null;
      omitted = new Set(settings?.omitted);
      for (const input of levels) input.checked = (settings?.levels ?? ["1"]).includes(input.value);
      for (const group of groups) group.restore(settings?.filters?.get(group.key));
      byId("filter-panel").open = false;
      lists.replaceChildren();
      refresh();
    },
  };
}
