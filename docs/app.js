/* Telegram Mini App «Расписание НАМТ» — чистый JS, без сборки и сервера. */
(function () {
  "use strict";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tg = window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData !== undefined ? window.Telegram.WebApp : null;

  const S = {
    tab: "schedule", sched: null, repl: { days: [] }, cfg: null, anchor: null,
    group: null,            // {course:"1", name:"26-2 ОРП"}
    sel: null,              // выбранная дата YYYY-MM-DD
    repScope: "mine", repDate: null, loading: true, error: null,
  };

  /* ---------- темы оформления ---------- */
  // цвет — фон экрана: для кружка в выборе и для шапки Telegram
  const THEMES = { auto: ["Как в Telegram", ""], light: ["Белая", "#f2f3f7"], dark: ["Тёмная", "#0f1114"],
    pink: ["Розовая", "#fde8f1"], blue: ["Синяя", "#0b1630"], green: ["Зелёная", "#0e1a14"], purple: ["Фиолетовая", "#16102a"], winter: ["Зимняя ❄", "#0a1a33"] };
  let theme = "auto";
  function applyTheme(name) {
    theme = THEMES[name] ? name : "auto";
    const root = document.documentElement;
    if (theme === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", theme);
    if (window.Winter) window.Winter[theme === "winter" ? "start" : "stop"]();
    const color = THEMES[theme][1] || "secondary_bg_color";
    try { tg && tg.setHeaderColor && tg.setHeaderColor(color); tg && tg.setBackgroundColor && tg.setBackgroundColor(color); } catch (e) {}
  }
  let themeOpen = false; // список тем свёрнут, пока не нажали «Выбрать тему»
  const themeHtml = () => `<div class="themes"><button class="btn small" data-act="themes" aria-expanded="${themeOpen}">Выбрать тему ${themeOpen ? "▴" : "▾"}</button>${!themeOpen ? "" : `<div>${Object.entries(THEMES).map(([k, [name, color]]) =>
    `<button class="theme ${k === theme ? "on" : ""}" data-act="theme" data-v="${k}"><i ${color ? `style="background:${color}"` : ""}></i>${name}</button>`).join("")}</div>`}</div>`;

  /* ---------- Telegram ---------- */
  if (tg) {
    document.documentElement.classList.add("tg");
    try { tg.ready(); tg.expand(); } catch (e) {}
    try { tg.setHeaderColor && tg.setHeaderColor("secondary_bg_color"); tg.setBackgroundColor && tg.setBackgroundColor("secondary_bg_color"); } catch (e) {}
  }
  const haptic = () => { try { tg && tg.HapticFeedback && tg.HapticFeedback.selectionChanged(); } catch (e) {} };

  /* ---------- хранилище: Telegram CloudStorage → localStorage ---------- */
  const store = {
    get(key) {
      return new Promise((res) => {
        const local = () => { try { return localStorage.getItem(key); } catch (e) { return null; } };
        if (tg && tg.CloudStorage && tg.isVersionAtLeast && tg.isVersionAtLeast("6.9")) {
          let done = false;
          const t = setTimeout(() => { if (!done) { done = true; res(local()); } }, 1500);
          tg.CloudStorage.getItem(key, (err, v) => { if (done) return; done = true; clearTimeout(t); res(!err && v ? v : local()); });
        } else res(local());
      });
    },
    set(key, val) {
      try { localStorage.setItem(key, val); } catch (e) {}
      try { if (tg && tg.CloudStorage && tg.isVersionAtLeast("6.9")) tg.CloudStorage.setItem(key, val); } catch (e) {}
    },
  };

  /* ---------- загрузка данных ---------- */
  async function getJSON(name, fallback) {
    const lsKey = "cache:" + name;
    try {
      const r = await fetch(`data/${name}?t=${Math.floor(Date.now() / 60000)}`, { cache: "no-cache" });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      try { localStorage.setItem(lsKey, JSON.stringify(j)); } catch (e) {}
      return j;
    } catch (e) {
      try { const c = localStorage.getItem(lsKey); if (c) return JSON.parse(c); } catch (e2) {}
      if (fallback !== undefined) return fallback;
      throw e;
    }
  }

  async function init() {
    render();
    try {
      const [sched, cfg, repl, saved] = await Promise.all([
        getJSON("schedule.json"), getJSON("config.json"), getJSON("replacements.json", { days: [] }), store.get("group"),
      ]);
      applyTheme(await store.get("theme"));
      autoNext = (await store.get("autonext")) === "1";
      S.sched = sched; S.cfg = cfg; S.repl = repl;
      if (saved) { try { const g = JSON.parse(saved); if (S.sched[g.course] && S.sched[g.course][g.name]) S.group = g; } catch (e) {} }
    } catch (e) {
      S.error = "Не удалось загрузить данные. Проверь интернет и открой приложение заново.";
    }
    S.loading = false;
    if (!S.error) {
      const now = L.nowMsk();
      S.anchor = L.pickAnchor(S.repl, S.cfg, now.date);
      S.sel = defaultDay(now.date);
      follow();
    }
    render();
    if (!S.error && !S.group) openPicker();
    setInterval(() => { if (!document.hidden && S.tab !== "changes" && $("#sheet").hidden) { follow(); render(true); } }, 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshRepl(); });
  }

  async function refreshRepl() {
    try { S.repl = await getJSON("replacements.json", S.repl); S.anchor = L.pickAnchor(S.repl, S.cfg, L.nowMsk().date); follow(); render(true); } catch (e) {}
  }

  const defaultDay = (today) => (L.weekday(today) === 6 ? L.addDays(today, 1) : today);

  /* ---------- помощники отображения ---------- */
  const fmtDay = (s) => { const [, m, d] = s.split("-").map(Number); return `${d} ${L.MONTHS[m - 1]}`; };
  const weekPill = (label) => label ? `<span class="pill ${label === "над" ? "over" : "under"}">${label} чертой</span>` : "";
  const dayRepl = (date) => S.repl.days.find((d) => d.date === date);
  const myReps = (date) => S.group ? L.repsForGroup(dayRepl(date), S.group.name) : [];

  function extLinks(root) {
    root.querySelectorAll("a[data-ext]").forEach((a) => a.addEventListener("click", (ev) => {
      // ссылки t.me открываем сразу чатом в Telegram, остальные — в браузере
      if (tg && tg.openTelegramLink && a.href.startsWith("https://t.me/")) { ev.preventDefault(); tg.openTelegramLink(a.href); }
      else if (tg && tg.openLink) { ev.preventDefault(); tg.openLink(a.href); }
    }));
  }

  /* ---------- следующий день после пар ---------- */
  const AFTER_MIN = 30; // через сколько минут после последней пары переключаться
  let autoNext = false, picked = false; // picked — человек сам выбрал день, не переключаем

  function dayPlan(date) {
    const week = L.fillTeachers(S.sched[S.group.course][S.group.name] || {}, S.cfg.default_teachers);
    const reps = myReps(date);
    const off = L.holidayName(S.cfg, date) && !reps.length;
    const label = L.weekLabel(date, S.anchor);
    const lessons = off ? [] : L.lessonsFor(week[L.DAYS[L.weekday(date)]] || [], label);
    return L.buildDay(lessons, reps, week);
  }
  const dayEnd = (date) => L.dayEnd(dayPlan(date), L.bellsFor(S.cfg, date));

  /** Сегодня, а если пары закончились больше получаса назад (или их нет) — следующий учебный день. */
  function studyDay() {
    const now = L.nowMsk();
    const end = dayEnd(now.date);
    if (end === null || (end && now.minutes < end + AFTER_MIN)) return now.date;
    for (let i = 1; i <= 30; i++) {
      const d = L.addDays(now.date, i);
      if (dayEnd(d) !== 0) return d;
    }
    return now.date;
  }
  function follow() { if (autoNext && !picked && S.group && !S.error) S.sel = studyDay(); }

  const autoHtml = () => `<div class="auto"><button role="switch" aria-checked="${autoNext}" data-act="autonext"><span>Следующий день после пар<small>через ${AFTER_MIN} минут после последней пары</small></span><i></i></button></div>`;

  /* ---------- экран: расписание ---------- */
  function viewSchedule() {
    if (!S.group) return `<div class="empty"><big>🎓</big>Выбери свою группу, чтобы увидеть расписание</div><div class="btnrow"><button class="btn primary" data-act="picker">Выбрать группу</button></div>`;
    const now = L.nowMsk();
    const mon = L.mondayOf(S.sel);
    const label = L.weekLabel(S.sel, S.anchor);
    const wd = L.weekday(S.sel);

    let h = `<div class="top"><button class="grp" data-act="picker">${esc(S.group.name)} <small>сменить</small></button>${weekPill(label)}</div>`;
    h += `<div class="sticky"><div class="weeknav"><button data-act="week" data-d="-7" aria-label="Предыдущая неделя">‹</button>
      <div class="mid">${fmtDay(mon)} – ${fmtDay(L.addDays(mon, 5))}${mon <= now.date && now.date <= L.addDays(mon, 6) ? "" : `<button class="today-btn" data-act="today">Сегодня</button>`}</div>
      <button data-act="week" data-d="7" aria-label="Следующая неделя">›</button></div>`;
    h += `<div class="days">` + L.DAY_SHORT.map((n, i) => {
      const date = L.addDays(mon, i);
      const cls = ["day", date === S.sel ? "sel" : "", date === now.date ? "today" : "", myReps(date).length ? "has" : "", L.holidayName(S.cfg, date) ? "holiday" : ""].join(" ");
      return `<button class="${cls}" data-act="day" data-date="${date}"><span class="dn">${n}</span><span class="dd">${Number(date.slice(8))}</span><span class="mark"></span></button>`;
    }).join("") + `</div></div>`;

    const week = L.fillTeachers(S.sched[S.group.course][S.group.name] || {}, S.cfg.default_teachers);
    const list = week[L.DAYS[wd]] || [];
    // в праздник обычные пары не показываем, но если на этот день есть замены, расписание остаётся
    const holiday = L.holidayName(S.cfg, S.sel);
    const off = holiday && !myReps(S.sel).length;
    const lessons = off ? [] : L.lessonsFor(list, label);
    const { cards, noPair } = L.buildDay(lessons, myReps(S.sel), week);
    const bells = L.bellsFor(S.cfg, S.sel);
    const isToday = S.sel === now.date;

    const repHtml = (r) => `<div class="chg"><b>Замена:</b> ${esc(r.who_replaces || "уточни в таблице")}${r.who_replaced ? ` <span class="dim">вместо ${esc(r.who_replaced)}</span>` : ""}${L.cleanRoom(r.room) ? ` · ауд. ${esc(L.cleanRoom(r.room))}` : ""}${r.note ? ` <span class="dim">(${esc(r.note)})</span>` : ""}</div>`;

    const roomHtml = (room) => { const v = L.cleanRoom(room); return v ? `<div class="room"><small>ауд.</small><b>${v.split("/").map(esc).join("/<br>")}</b></div>` : ""; };
    const row = (main, room) => `<div class="entry"><div class="main">${main}</div>${roomHtml(room)}</div>`;
    const entryHtml = (e, over = {}) => {
      const { title, teacher } = L.splitSubject(e.subject);
      const tag = !label && e.only ? `<span class="wk">${e.only}</span>` : "";
      const t = teacher || (title.includes(over.teacher) ? "" : over.teacher);
      // фамилии нет ни в таблице, ни в замене — подсказываем заглянуть в замены (самостоятельной преподаватель не нужен)
      const named = t || /[А-ЯЁ]\.\s?[А-ЯЁ]\.|\s[А-ЯЁ][а-яё]+(ова|ева|ина|ская)(?![а-яё])/.test(e.subject);
      const ask = named || /сам\.?\s*раб|самостоятельн/i.test(e.subject) ? "" : `<button class="noteach" data-tab="changes">ФИО преподавателя нет · смотри замены ›</button>`;
      return row(`<div class="sub">${tag}${esc(title)}</div>${t ? `<div class="meta">${esc(t)}</div>` : ""}${ask}`, over.room || e.room);
    };
    const titles = (items) => items.map((e) => esc(L.splitSubject(e.subject).title)).join(" / ");

    // пара, переехавшая на это место
    const movedHtml = (m) => {
      const r = m.rep;
      const mv = L.parseMove(r);
      // в строке переноса фамилия стоит в колонке «вместо кого» — это преподаватель переносимой пары
      // без «с N на M» (перенос определён по расписанию) преподаватель стоит в колонке «кто заменяет»
      const teacher = mv ? [r.who_replaces, r.who_replaced].filter((v, i) => v && mv.field !== ["who_replaces", "who_replaced"][i]).join(", ") : r.who_replaces;
      const note = mv && mv.field === "note" ? "" : r.note;
      const body = m.items.length
        ? m.items.map((e) => entryHtml(e, { teacher, room: r.room })).join("")
        : row(`<div class="sub">${esc(note || "Пара по замене")}</div>${teacher ? `<div class="meta">${esc(teacher)}</div>` : ""}`, r.room);
      return `<div class="moved"><span class="badge">↪ с ${m.from} пары</span>${body}</div>`;
    };

    // обычная замена: что было (зачёркнуто) → что будет
    const changedHtml = (c) => {
      const was = c.items.map((e) => {
        const { title, teacher } = L.splitSubject(e.subject);
        return `<div>${esc(title)}${teacher ? ` · ${esc(teacher)}` : ""}</div>`;
      }).join("");
      const will = c.reps.map((r) => {
        if (L.isCancel(r.who_replaces) || L.isCancel(r.note)) return `<div class="entry"><span class="badge">✕ пара отменена</span></div>`;
        const extra = [r.who_replaced ? `вместо ${r.who_replaced}` : "", r.note].filter(Boolean).join(" · ");
        // место в расписании пустое — пробуем узнать предмет по преподавателю
        const g = c.items.length ? null : L.guessLesson(r, lessons, week);
        if (g) {
          const hint = g.pairs.length ? `<div class="hint">В расписании это ${g.pairs.join(", ")} пара — возможно, её перенесли</div>` : "";
          return `<span class="badge">⇄ замена</span>` + row(`<div class="sub">${esc(g.title)}</div><div class="meta">${esc([r.who_replaces, r.note].filter(Boolean).join(" · "))}</div>${hint}`, r.room);
        }
        return `<span class="badge">⇄ замена</span>` + row(`<div class="sub">${esc(r.who_replaces || "уточни в таблице")}</div>${extra ? `<div class="meta">${esc(extra)}</div>` : ""}`, r.room);
      }).join("");
      return `${was ? `<div class="was">${was}</div>` : ""}${will}`;
    };

    if (autoNext && !picked && S.sel > now.date) h += `<div class="note">Сегодня пар больше нет — показан ${fmtDay(S.sel)}. <button class="today-btn" data-act="showtoday">Показать сегодня</button></div>`;
    if (noPair.length) h += noPair.map((r) => `<div class="lesson" style="grid-template-columns:1fr"><div><div class="sub">⚠ Замена (пара не указана)</div>${repHtml(r)}</div></div>`).join("");

    if (holiday && !off) h += `<div class="note">${esc(holiday)} — праздничный день, но в таблице есть замены. Уточни, будут ли пары.</div>`;
    if (!cards.length && !noPair.length) {
      h += off ? `<div class="empty"><big>🎉</big>Выходной · ${esc(holiday)}</div>` : `<div class="empty"><big>😴</big>Занятий нет</div>`;
    }
    for (const c of cards) {
      const b = bells[c.pair];
      // исходная пара уехала и ничего на её место не поставили
      const left = c.gone.length && !c.moved.length && !c.reps.length;
      const st = isToday ? L.pairState(bells, c.pair, now.minutes) : "future";
      const changed = c.moved.length || c.reps.length || c.gone.length;
      const cls = ["lesson", st === "now" && !left ? "now" : "", st === "done" ? "done" : "", changed ? "changed" : "", left ? "left" : ""].join(" ");
      if (left) {
        const to = c.gone.map((g) => g.to).join(", ");
        h += `<div class="slim"><b>${c.pair}</b><span>${c.items.length ? `<s>${titles(c.items)}</s>` : "Пара"}</span><em>→ на ${to} пару</em></div>`;
        continue;
      }
      let body = c.moved.map(movedHtml).join("");
      if (c.reps.length) body += changedHtml(c);
      else if (!c.gone.length) body += c.items.map((e) => entryHtml(e)).join("");
      if (c.gone.length) {
        const to = c.gone.map((g) => g.to).join(", ");
        body += `<div class="gone">${c.items.length ? `<s>${titles(c.items)}</s> ` : ""}→ перенесена на ${to} пару</div>`;
      }
      if (st === "now") {
        const tag = `<span class="nowtag">идёт · до ${b[1]}</span>`;
        body = body.includes('<span class="badge">') ? body.replace(/<span class="badge">[^<]*<\/span>/, (x) => x + tag) : `<div>${tag}</div>` + body;
      }
      h += `<div class="${cls}"><div class="num"><b>${c.pair}</b><span>${b ? b[0] + "<br>" + b[1] : ""}</span></div><div>${body}</div></div>`;
    }

    if (!label) h += `<div class="note">Тип недели (над/под чертой) определить не удалось — показаны обе недели. Он берётся из таблицы замен.</div>`;
    h += `<div class="note"><a data-ext href="${esc(S.cfg.schedule_sheets[S.group.course])}" target="_blank" rel="noopener">Открыть исходную таблицу расписания</a></div>`;
    h += autoHtml();
    h += themeHtml();
    h += `<div class="feedback">Нашли ошибку или есть идея, как улучшить приложение?<br><a class="btn" data-ext href="https://t.me/sold0t" target="_blank" rel="noopener">✈ Написать @sold0t</a></div>`;
    return h;
  }

  /* ---------- экран: замены ---------- */
  function repDates() {
    const now = L.nowMsk().date;
    const all = S.repl.days.map((d) => d.date);
    let ds = all.filter((d) => d >= L.addDays(now, -1));
    if (!ds.length) ds = all.slice(-3);
    return ds;
  }
  function pickRepDate(ds) {
    if (S.repDate && ds.includes(S.repDate)) return S.repDate;
    const now = L.nowMsk().date;
    return ds.find((d) => d >= now) || ds[ds.length - 1] || null;
  }

  function viewChanges() {
    const ds = repDates();
    S.repDate = pickRepDate(ds);
    const now = L.nowMsk().date;
    let h = `<h2>Замены</h2>`;
    if (S.group) h += `<div class="seg"><button data-act="scope" data-v="mine" class="${S.repScope === "mine" ? "on" : ""}">Моя группа · ${esc(L.groupNum(S.group.name))}</button><button data-act="scope" data-v="all" class="${S.repScope === "all" ? "on" : ""}">Все группы</button></div>`;
    else S.repScope = "all";

    if (!ds.length) {
      h += `<div class="empty"><big>✅</big>В таблице пока нет замен</div>`;
    } else {
      h += `<div class="chips">` + ds.map((d) => {
        const day = dayRepl(d);
        const n = S.repScope === "mine" && S.group ? L.repsForGroup(day, S.group.name).length : day.items.length;
        const wd = L.weekday(d);
        const name = d === now ? "Сегодня" : d === L.addDays(now, 1) ? "Завтра" : `${L.DAY_SHORT[wd] || "Вс"}, ${fmtDay(d)}`;
        return `<button class="chip ${d === S.repDate ? "on" : ""}" data-act="repdate" data-date="${d}">${name}<small>${n}</small></button>`;
      }).join("") + `</div>`;

      const day = dayRepl(S.repDate);
      const lbl = L.weekLabel(S.repDate, S.anchor);
      h += `<div class="top" style="margin-bottom:8px"><span class="dim">${L.DAY_SHORT[L.weekday(S.repDate)] || "Вс"}, ${fmtDay(S.repDate)}</span>${weekPill(lbl)}</div>`;
      let items = S.repScope === "mine" && S.group ? L.repsForGroup(day, S.group.name) : day.items.slice();
      items.sort((a, b) => (a.groups[0] || "").localeCompare(b.groups[0] || "", "ru", { numeric: true }) || (L.pairNums(a.pair)[0] || 0) - (L.pairNums(b.pair)[0] || 0));
      if (!items.length) h += `<div class="empty"><big>✅</big>${S.repScope === "mine" ? "Для твоей группы замен нет" : "Замен нет"}</div>`;
      const mineNum = S.group && L.groupNum(S.group.name);
      for (const r of items) {
        const mine = mineNum && r.groups.includes(mineNum);
        h += `<div class="rep ${mine && S.repScope === "all" ? "mine" : ""}"><div class="h"><div>${esc(r.group)}</div><span>${r.pair ? "пара " + esc(r.pair) : ""}</span></div>
          <div class="b">${r.who_replaces ? esc(r.who_replaces) : `<i>преподаватель не указан</i>`}${r.who_replaced ? ` <i>вместо ${esc(r.who_replaced)}</i>` : ""}${r.room ? ` · ауд. ${esc(r.room)}` : ""}${r.note ? ` <i>(${esc(r.note)})</i>` : ""}</div></div>`;
      }
    }
    const upd = S.repl.updated_at ? new Date(S.repl.updated_at).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
    h += `<div class="note">${upd ? `Таблица менялась: ${upd} (МСК). ` : ""}Данные подтягиваются каждые ~10 минут.</div>`;
    h += `<div class="btnrow"><a class="btn" data-ext href="${esc(S.cfg.zamena_sheet)}" target="_blank" rel="noopener">Открыть таблицу замен</a></div>`;
    return h;
  }

  /* ---------- экран: звонки ---------- */
  function viewBells() {
    const now = L.nowMsk();
    const row = (bells, active) => Object.keys(bells).sort((a, b) => a - b).map((p) => {
      const [s, e] = bells[p];
      const cur = active && L.pairState(bells, p, now.minutes) === "now";
      return `<div class="bell ${cur ? "now" : ""}"><b>${p === "0" ? "0 пара" : p + " пара"}</b><span class="t">${s} – ${e}</span></div>`;
    }).join("");
    const sat = L.weekday(now.date) === 5;
    return `<h2>Звонки</h2><div class="dim" style="margin:0 0 8px">Понедельник – пятница</div>${row(S.cfg.bells.weekday, !sat)}
      <div class="brk">Большой перерыв 11:40 – 12:10</div>
      <div class="dim" style="margin:14px 0 8px">Суббота</div>${row(S.cfg.bells.sat, sat)}`;
  }

  /* ---------- выбор группы ---------- */
  function openPicker(course) {
    const courses = Object.keys(S.sched).sort();
    course = course || (S.group && S.group.course) || courses[0];
    const names = Object.keys(S.sched[course]);
    const el = $("#sheet");
    el.innerHTML = `<div class="panel"><h3>Выбери группу</h3>
      <div class="seg">${courses.map((c) => `<button data-act="pcourse" data-c="${c}" class="${c === course ? "on" : ""}">${c} курс</button>`).join("")}</div>
      <div class="gl">${names.map((n) => `<button data-act="pgroup" data-c="${esc(course)}" data-n="${esc(n)}" class="${S.group && S.group.name === n ? "on" : ""}">${esc(n)}</button>`).join("")}</div></div>`;
    el.hidden = false;
    if (tg && tg.BackButton) { tg.BackButton.show(); tg.BackButton.onClick(closePicker); }
  }
  function closePicker() {
    $("#sheet").hidden = true;
    if (tg && tg.BackButton) { tg.BackButton.hide(); tg.BackButton.offClick(closePicker); }
  }

  /* ---------- рендер и события ---------- */
  function render(keepScroll) {
    const v = $("#view");
    const y = keepScroll ? v.scrollTop : 0;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.tab));
    if (S.loading) v.innerHTML = `<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>`;
    else if (S.error) v.innerHTML = `<div class="empty"><big>📡</big>${esc(S.error)}</div>`;
    else v.innerHTML = S.tab === "schedule" ? viewSchedule() : S.tab === "changes" ? viewChanges() : viewBells();
    v.scrollTop = y;
    extLinks(v);
    const dot = $("#chg-dot");
    if (dot) { const now = L.nowMsk().date; dot.hidden = !(S.group && S.repl.days.some((d) => d.date >= now && L.repsForGroup(d, S.group.name).length)); }
  }

  function shiftDay(dir) {
    let d = L.addDays(S.sel, dir);
    if (L.weekday(d) === 6) d = L.addDays(d, dir);
    S.sel = d; picked = true; render();
  }

  document.addEventListener("click", (ev) => {
    const t = ev.target.closest("[data-act],[data-tab]");
    if (!t) { if (ev.target.id === "sheet") closePicker(); return; }
    if (t.dataset.tab) { S.tab = t.dataset.tab; haptic(); render(); $("#view").scrollTop = 0; return; }
    const a = t.dataset.act;
    if (a === "picker") openPicker();
    else if (a === "pcourse") openPicker(t.dataset.c);
    else if (a === "pgroup") {
      S.group = { course: t.dataset.c, name: t.dataset.n };
      store.set("group", JSON.stringify(S.group));
      picked = false; follow();
      haptic(); closePicker(); render();
    }
    else if (a === "day") { picked = true; S.sel = t.dataset.date; haptic(); render(true); }
    else if (a === "week") { picked = true; S.sel = L.addDays(S.sel, Number(t.dataset.d)); haptic(); render(true); }
    else if (a === "today") { picked = false; S.sel = defaultDay(L.nowMsk().date); follow(); render(true); }
    else if (a === "showtoday") { picked = true; S.sel = L.nowMsk().date; haptic(); render(true); }
    else if (a === "autonext") {
      autoNext = !autoNext; store.set("autonext", autoNext ? "1" : "0");
      picked = false; S.sel = defaultDay(L.nowMsk().date); follow(); haptic(); render(true);
    }
    else if (a === "themes") {
      themeOpen = !themeOpen; haptic(); render(true);
      if (themeOpen) $(".themes").scrollIntoView({ block: "center" });
    }
    else if (a === "theme") { applyTheme(t.dataset.v); store.set("theme", theme); themeOpen = false; haptic(); render(true); }
    else if (a === "scope") { S.repScope = t.dataset.v; haptic(); render(true); }
    else if (a === "repdate") { S.repDate = t.dataset.date; haptic(); render(true); }
  });

  // свайп влево/вправо — соседний день
  let tx = 0, ty = 0;
  document.addEventListener("touchstart", (e) => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (S.tab !== "schedule" || !S.group || !$("#sheet").hidden) return;
    const dx = e.changedTouches[0].clientX - tx, dy = e.changedTouches[0].clientY - ty;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 2) { haptic(); shiftDay(dx < 0 ? 1 : -1); }
  }, { passive: true });

  init();
})();
