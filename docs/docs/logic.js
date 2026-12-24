/* Чистая логика без DOM — используется в app.js и тестируется в Node. */
(function (root) {
  "use strict";

  const DAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота"];
  const DAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
  const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  const DAY_MS = 86400000;

  /* ---------- даты (строки YYYY-MM-DD, арифметика в UTC, без часовых поясов) ---------- */
  const toUTC = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);
  const addDays = (s, n) => fromUTC(toUTC(s) + n * DAY_MS);
  /** 0 = понедельник … 6 = воскресенье */
  const weekday = (s) => (new Date(toUTC(s)).getUTCDay() + 6) % 7;
  const mondayOf = (s) => addDays(s, -weekday(s));

  /** Текущие дата и время в Москве (НАМТ — Нижний Новгород, UTC+3, без переходов). */
  function nowMsk(date = new Date()) {
    const msk = new Date(date.getTime() + 3 * 3600000);
    const iso = msk.toISOString();
    return { date: iso.slice(0, 10), minutes: msk.getUTCHours() * 60 + msk.getUTCMinutes() };
  }

  /* ---------- неделя над / под чертой ---------- */
  /**
   * anchor = {date, label:'над'|'под'} — любая известная дата с типом недели.
   * Возвращает 'над' | 'под' | null (если опоры нет).
   */
  function weekLabel(dateStr, anchor) {
    if (!anchor) return null;
    const diffWeeks = Math.round((toUTC(mondayOf(dateStr)) - toUTC(mondayOf(anchor.date))) / (7 * DAY_MS));
    const same = ((diffWeeks % 2) + 2) % 2 === 0;
    return same ? anchor.label : (anchor.label === "над" ? "под" : "над");
  }

  /** Опорная дата с известным типом недели: сначала ручная из config (week_anchor), иначе из таблицы замен. */
  function pickAnchor(repl, cfg, today) {
    const a = cfg && cfg.week_anchor;
    if (a && a.date && (a.label === "над" || a.label === "под")) return { ...a, source: "config" };
    const cand = ((repl && repl.days) || []).filter((d) => d.week === "над" || d.week === "под");
    if (cand.length) {
      cand.sort((x, y) => Math.abs(toUTC(x.date) - toUTC(today)) - Math.abs(toUTC(y.date) - toUTC(today)));
      return { date: cand[0].date, label: cand[0].week, source: "table" };
    }
    return null;
  }

  /* ---------- расписание ---------- */
  const groupNum = (name) => String(name).trim().split(/\s+/)[0];

  /**
   * Пары на день с учётом типа недели. week в данных: null = каждую неделю, 'над' | 'под' = только на такой неделе.
   * label=null (тип недели неизвестен) → показываем всё, недельные записи помечаем (only).
   */
  function lessonsFor(list, label) {
    const by = new Map();
    for (const e of list || []) {
      if (label && e.week && e.week !== label) continue;
      if (!by.has(e.pair)) by.set(e.pair, []);
      by.get(e.pair).push({ ...e, only: e.week || null });
    }
    return [...by.keys()].sort((a, b) => a - b).map((pair) => ({ pair: Number(pair), items: by.get(pair) }));
  }

  /** «Предмет Фамилия И.О.» → {title, teacher}. Если фамилию не нашли — всё в title. */
  function splitSubject(s) {
    const str = String(s || "").trim();
    const pairOf = str.match(/^(.*?)\s+([А-ЯЁ][а-яё]+)\s?\/\s?([А-ЯЁ][а-яё]+)$/);
    if (pairOf && pairOf[1]) return { title: pairOf[1], teacher: `${pairOf[2]} / ${pairOf[3]}` };
    const m = str.match(/^(.*?)\s+([А-ЯЁ][а-яё]+(?:-[А-ЯЁ][а-яё]+)?\s[А-ЯЁ]\.\s?[А-ЯЁ]?\.?.*)$/);
    return m && m[1] ? { title: m[1], teacher: m[2] } : { title: str, teacher: "" };
  }

  /* ---------- преподаватели ---------- */
  const mdk = (s) => String(s || "").replace(/МДК[\s.]*(?=\d)/g, "МДК.");

  // короткое название → полное; связываем только внутри одной группы
  const SHORT = {
    "ОПД": "Основы предпринимательской деятельности",
    "Философия": "Основы философии",
    "ИТ": "Информационные технологии в профессиональной деятельности",
  };

  /**
   * «МДК 01.02 Творогова Е.С.» и «МДК.01.02» — один предмет. Приводит написание к одному виду
   * и дописывает преподавателя там, где он не указан, если в расписании группы он для этого предмета один.
   */
  function fillTeachers(week, defaults) {
    const known = new Map();
    for (const e of Object.values(week || {}).flat()) {
      const { title, teacher } = splitSubject(mdk(e.subject));
      if (!teacher) continue;
      if (!known.has(title)) known.set(title, new Set());
      known.get(title).add(teacher);
    }
    const out = {};
    for (const [day, list] of Object.entries(week || {})) {
      out[day] = list.map((e) => {
        const subject = mdk(e.subject);
        const name = subject.trim();
        const t = known.get(name) || known.get(SHORT[name]);
        // сначала преподаватель из расписания самой группы, затем общий из config.default_teachers
        const teacher = t ? (t.size === 1 ? [...t][0] : "") : (defaults || {})[name];
        return { ...e, subject: teacher ? `${name} ${teacher}` : subject };
      });
    }
    return out;
  }

  /* ---------- замены ---------- */
  const pairNums = (p) => (String(p || "").match(/\d+/g) || []).map(Number);

  function repsForGroup(day, group) {
    if (!day) return [];
    const g = groupNum(group);
    return day.items.filter((i) => (i.groups || []).includes(g));
  }

  /** «с 5 на 2», «с 4 пары на 1» → {from, to}; иначе null. */
  function parseMove(r) {
    const re = /(?:^|[^а-яё])с\s+(\d)(?!\d)(?:\s*-?\s*(?:й|ой|ей))?(?:\s*пар[а-яё]*)?\s+на\s+(\d)(?![\d.:])/i;
    for (const field of ["who_replaces", "who_replaced", "note", "pair"]) {
      const m = String(r[field] || "").match(re);
      if (m && m[1] !== m[2]) return { from: Number(m[1]), to: Number(m[2]), field };
    }
    return null;
  }

  const isCancel = (s) => /отмен|снят|нет пар|не будет/i.test(String(s || ""));

  /**
   * Накладывает замены на пары дня (lessons — результат lessonsFor).
   * Переносы считаются от исходного расписания, поэтому цепочки и обмен парами не путаются.
   * Возвращает {cards:[{pair, items, moved, gone, reps}], noPair}.
   */
  function buildDay(lessons, reps, week) {
    const orig = new Map(lessons.map((l) => [l.pair, l.items]));
    const cards = new Map();
    const card = (p) => {
      if (!cards.has(p)) cards.set(p, { pair: p, items: orig.get(p) || [], moved: [], gone: [], reps: [] });
      return cards.get(p);
    };
    orig.forEach((_, p) => card(p));
    const noPair = [];
    for (const r of reps || []) {
      const mv = parseMove(r);
      if (mv) {
        card(mv.to).moved.push({ from: mv.from, items: orig.get(mv.from) || [], rep: r });
        card(mv.from).gone.push({ to: mv.to });
        continue;
      }
      const ps = pairNums(r.pair);
      if (!ps.length) noPair.push(r);
      for (const p of ps) {
        // в пустое место поставили преподавателя, чья единственная пара в этот день стоит в другое время — это перенос
        const g = !orig.has(p) && !isCancel(r.who_replaces) && !isCancel(r.note) ? guessLesson(r, lessons, week) : null;
        const from = g && g.pairs.length === 1 ? g.pairs[0] : null;
        const names = surnames(r.who_replaces);
        // переносим, только если на старом месте нет других преподавателей (например, второй подгруппы)
        if (from !== null && orig.get(from).every((e) => names.every((n) => surnames(e.subject).includes(n)))) {
          card(p).moved.push({ from, items: orig.get(from), rep: r });
          if (!card(from).gone.some((x) => x.to === p)) card(from).gone.push({ to: p });
        } else card(p).reps.push(r);
      }
    }
    return { cards: [...cards.values()].sort((a, b) => a.pair - b.pair), noPair };
  }

  /* ---------- замена без названия предмета ---------- */
  const surnames = (s) => (String(s || "").replace(/ё/g, "е").match(/[А-Я][а-я]{2,}(?:-[А-Я][а-я]+)?/g) || []);

  /** Название предмета без фамилий преподавателей («Иностранный язык Коржавина/Соколова» → «Иностранный язык»). */
  function cleanTitle(subject, names) {
    const title = splitSubject(subject).title;
    const plain = title.replace(/ё/g, "е");
    const cut = Math.min(...names.map((n) => plain.indexOf(n)).filter((i) => i > 0), title.length);
    return title.slice(0, cut).replace(/[\s\/,]+$/, "");
  }

  /**
   * По преподавателю из замены ищет предмет: сначала в этот же день, потом во всей неделе группы.
   * Возвращает {title, pairs} только если вариант ровно один, иначе null.
   * pairs — номера пар этого дня с тем же предметом и преподавателем.
   */
  function guessLesson(rep, dayLessons, week) {
    const names = surnames(rep.who_replaces);
    if (!names.length) return null;
    const has = (e) => { const own = surnames(e.subject); return names.every((n) => own.includes(n)); };
    const today = (dayLessons || []).flatMap((l) => l.items.filter(has).map((e) => ({ pair: l.pair, title: cleanTitle(e.subject, names) })));
    let titles = [...new Set(today.map((x) => x.title))];
    if (!today.length) titles = [...new Set(Object.values(week || {}).flat().filter(has).map((e) => cleanTitle(e.subject, names)))];
    if (titles.length !== 1 || !titles[0]) return null;
    return { title: titles[0], pairs: [...new Set(today.map((x) => x.pair))] };
  }

  /* ---------- праздники и каникулы ---------- */
  /** Запись config.holidays: {date, name} или {from, to, name}. Возвращает название или null. */
  function holidayName(cfg, date) {
    const h = ((cfg && cfg.holidays) || []).find((x) => x.date === date || (x.from <= date && date <= x.to));
    return h ? h.name : null;
  }

  /** «404/-» → «404», «204/» → «204», «-» → «». */
  const cleanRoom = (room) => String(room || "").split("/").map((x) => x.trim()).filter((x) => x && !/^[-—–]$/.test(x)).join("/");

  /** Только самостоятельная работа (без пары у другой подгруппы). */
  const isSelfStudy = (s) => /^\(?\s*(сам\.?\s*раб(ота)?|самостоятельная\s+работа)\.?\s*\)?$/i.test(String(s || "").trim());

  /* ---------- конец учебного дня ---------- */
  /**
   * Во сколько (в минутах) кончается последняя пара, на которую нужно идти. 0 — идти не нужно.
   * day — результат buildDay. Уехавшие, отменённые и самостоятельные пары не считаются.
   * null — есть замена без номера пары, когда закончится день, неизвестно.
   */
  function dayEnd(day, bells) {
    if (day.noPair.length) return null;
    let end = 0;
    for (const c of day.cards) {
      const real = c.reps.filter((r) => !r.free && !isCancel(r.who_replaces) && !isCancel(r.note));
      const own = !c.reps.length && !c.gone.length && c.items.some((e) => !isSelfStudy(e.subject));
      if ((c.moved.length || real.length || own) && bells[c.pair]) end = Math.max(end, toMin(bells[c.pair][1]));
    }
    return end;
  }

  /* ---------- звонки ---------- */
  const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
  function bellsFor(cfg, dateStr) {
    return weekday(dateStr) === 5 ? cfg.bells.sat : cfg.bells.weekday;
  }
  /** Состояние пары относительно текущего момента: 'now' | 'next' | 'done' | 'future' */
  function pairState(bells, pair, nowMin) {
    const b = bells[pair];
    if (!b) return "future";
    const s = toMin(b[0]), e = toMin(b[1]);
    if (nowMin >= s && nowMin < e) return "now";
    if (nowMin >= e) return "done";
    return "future";
  }

  const api = { DAYS, DAY_SHORT, MONTHS, toUTC, fromUTC, addDays, weekday, mondayOf, nowMsk, weekLabel,
    pickAnchor, groupNum, lessonsFor, splitSubject, pairNums, repsForGroup, parseMove, isCancel, buildDay, guessLesson, holidayName, cleanRoom, fillTeachers, dayEnd, toMin, bellsFor, pairState };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.L = api;
})(typeof window !== "undefined" ? window : globalThis);
