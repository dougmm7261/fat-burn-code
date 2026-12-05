import { quotes } from './quotes.js';

const DAY_MS = 86_400_000;
const JOURNEY_DAYS = 90;
const LB_PER_KG = 2.2046226218;
const OZ_PER_L = 33.814022702;
const defaults = { unit: 'lb', waterUnit: 'oz', goalWeight: null, cardioGoal: null, waterGoal: null, mindsetGoal: null };
const byId = (id) => document.getElementById(id);
const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDate = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const wholeOrDecimal = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fixedDecimal = new Intl.NumberFormat('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const form = byId('log-form');
const settingsForm = byId('settings-form');
const chart = byId('weight-chart');
const syncButton = byId('sync-label').closest('button');
const signIn = byId('sign-in');
const state = { settings: null, entries: {}, ready: false, visitor: false, range: 7, metric: 'weight' };
const fallbackStart = rememberFirstVisit();
let toastTimer;
let lastQuoteNotice;
let renderedDate;

function localDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function calendarDate(date) {
  return new Date(`${date}T00:00:00Z`);
}

function rememberFirstVisit() {
  const today = localDate();
  try {
    const key = 'fat-burn-code:first-visit';
    const saved = localStorage.getItem(key);
    if (/^\d{4}-\d{2}-\d{2}$/.test(saved ?? '') && Number.isFinite(calendarDate(saved).getTime())) return saved;
    localStorage.setItem(key, today);
  } catch { /* storage is optional before program setup */ }
  return today;
}

function offsetDate(date, offset) {
  return new Date(calendarDate(date).getTime() + offset * DAY_MS).toISOString().slice(0, 10);
}

function daysBetween(first, last) {
  return Math.round((calendarDate(last) - calendarDate(first)) / DAY_MS);
}

function currentJourney() {
  const today = localDate();
  const settings = { ...defaults, startDate: fallbackStart, ...state.settings };
  const elapsed = daysBetween(settings.startDate, today);
  const day = Math.min(JOURNEY_DAYS, Math.max(1, elapsed + 1));
  const end = offsetDate(settings.startDate, JOURNEY_DAYS - 1);
  return { today, settings, elapsed, day, end };
}

function weightDisplay(value, unit, round = fixedDecimal) {
  return round.format(value * (unit === 'lb' ? LB_PER_KG : 1));
}

function waterDisplay(value, unit) {
  return wholeOrDecimal.format(value * (unit === 'oz' ? OZ_PER_L : 1));
}

function setText(id, value) {
  const element = byId(id);
  if (element) element.textContent = value;
}

function setSyncStatus(label) {
  setText('sync-label', label);
  syncButton.disabled = label !== 'Reconnect';
  syncButton.dataset.status = label.toLowerCase();
}

function setVisitor(visitor) {
  state.visitor = visitor;
  syncButton.hidden = visitor;
  signIn.hidden = !visitor;
  setText('log-open-label', visitor ? 'Sign in to log' : 'Log check-in');
}

function updateNavigation() {
  const current = ['#trends', '#timeline'].includes(location.hash) ? location.hash : '#today';
  for (const link of document.querySelectorAll('.rail-nav a[href]')) {
    const active = link.hash === current;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function showToast(message) {
  const toast = byId('toast');
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 5200);
}

async function progressRequest(payload) {
  const options = payload ? {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  } : { cache: 'no-store' };
  const response = await fetch('/api/progress', options);
  let result;
  try { result = await response.json(); } catch { result = null; }
  if (!response.ok || !result || !('entries' in result)) {
    const error = new Error(result?.error || 'Could not connect to your log. Try again.');
    error.status = response.status;
    throw error;
  }
  state.entries = result.entries;
  state.settings = result.settings;
}

function takeToday(entry, settings) {
  const cardio = entry?.cardio;
  const water = entry?.water;
  const food = entry?.food;
  const mindset = entry?.mindset;
  return [
    { key: 'cardio', title: 'Cardio', descriptor: settings.cardioGoal == null ? 'Minutes of movement' : `${wholeOrDecimal.format(settings.cardioGoal)} min target`, value: cardio == null ? '—' : `${wholeOrDecimal.format(cardio)} min`, complete: cardio != null && (settings.cardioGoal == null ? cardio > 0 : cardio >= settings.cardioGoal), fill: fraction(cardio, settings.cardioGoal) },
    { key: 'water', title: 'Hydration', descriptor: settings.waterGoal == null ? 'Water logged' : `${waterDisplay(settings.waterGoal, settings.waterUnit)} ${settings.waterUnit} target`, value: water == null ? '—' : `${waterDisplay(water, settings.waterUnit)} ${settings.waterUnit}`, complete: water != null && (settings.waterGoal == null ? water > 0 : water + 0.00001 >= settings.waterGoal), fill: fraction(water, settings.waterGoal) },
    { key: 'food', title: 'Food plan', descriptor: 'Eating to your plan', value: food === 'planned' ? 'On plan' : food === 'zag' ? 'Zag' : '—', complete: food === 'planned', fill: food === 'planned' ? 100 : 0 },
    { key: 'mindset', title: 'Mindset reps', descriptor: settings.mindsetGoal == null ? 'Intentional practice' : `${settings.mindsetGoal} rep target`, value: mindset == null ? '—' : `${mindset} ${mindset === 1 ? 'rep' : 'reps'}`, complete: mindset != null && (settings.mindsetGoal == null ? mindset > 0 : mindset >= settings.mindsetGoal), fill: fraction(mindset, settings.mindsetGoal) },
  ];
}

function fraction(value, goal) {
  if (!value) return 0;
  return goal > 0 ? Math.min(100, Math.round(value / goal * 100)) : 100;
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value != null) node.textContent = value;
  return node;
}

function renderHabits(today, settings) {
  const actions = takeToday(state.entries[today], settings);
  const completed = actions.filter((habit) => habit.complete).length;
  setText('habit-count', `${completed} / 4`);
  const rows = actions.map((habit) => {
    const row = element('div', `habit-row${habit.complete ? ' is-complete' : ''}`);
    const icon = element('span', `habit-icon habit-${habit.key}`);
    icon.setAttribute('aria-hidden', 'true');
    const svgNamespace = 'http://www.w3.org/2000/svg';
    const graphic = document.createElementNS(svgNamespace, 'svg');
    graphic.setAttribute('class', 'icon');
    const symbol = document.createElementNS(svgNamespace, 'use');
    symbol.setAttribute('href', `#i-${habit.key}`);
    graphic.append(symbol);
    icon.append(graphic);
    const copy = element('span', 'habit-copy');
    copy.append(element('strong', '', habit.title), element('small', '', habit.descriptor));
    const value = element('span', 'habit-value', habit.value);
    const meter = element('span', 'habit-meter');
    meter.style.setProperty('--fill', `${habit.fill}%`);
    meter.setAttribute('aria-hidden', 'true');
    copy.append(meter);
    row.append(icon, copy, value);
    return row;
  });
  byId('habit-list').replaceChildren(...rows);
}

function renderTimeline({ today, settings, end }) {
  const days = Array.from({ length: JOURNEY_DAYS }, (_, index) => {
    const date = offsetDate(settings.startDate, index);
    const logged = Boolean(state.entries[date]);
    const isToday = date === today;
    const status = logged ? 'logged' : isToday ? 'today' : date > today ? 'future' : 'missed';
    const button = element('button', 'timeline-day', String(index + 1));
    button.type = 'button';
    button.dataset.date = date;
    button.dataset.state = status;
    button.disabled = date > today;
    if (isToday) button.setAttribute('aria-current', 'date');
    button.setAttribute('aria-label', `Day ${index + 1}, ${longDate.format(calendarDate(date))}${logged ? ', logged' : ''}`);
    button.title = button.getAttribute('aria-label');
    return button;
  });
  const logCount = Object.keys(state.entries).filter((date) => date >= settings.startDate && date <= end).length;
  setText('timeline-summary', `${logCount} / ${JOURNEY_DAYS} days logged`);
  byId('timeline-grid').replaceChildren(...days);
}

function measureEntries(settings, end, metric) {
  return Object.entries(state.entries)
    .filter(([date, entry]) => date >= settings.startDate && date <= end && entry[metric] != null)
    .sort(([first], [last]) => first.localeCompare(last))
    .map(([date, entry]) => ({ date, value: entry[metric] }));
}

function renderTrend(journey) {
  const { settings, today, end } = journey;
  const lastDay = today < settings.startDate ? settings.startDate : today > end ? end : today;
  const rangeEdge = offsetDate(lastDay, 1 - state.range);
  const firstDay = rangeEdge > settings.startDate ? rangeEdge : settings.startDate;
  const isWeight = state.metric === 'weight';
  const all = measureEntries(settings, lastDay, state.metric);
  const series = all.filter(({ date }) => date >= firstDay);
  const latest = all.at(-1);
  const scaleValue = (value) => isWeight ? value * (settings.unit === 'lb' ? LB_PER_KG : 1) : value;

  setText('trend-metric-label', isWeight ? 'Weight trend' : 'Energy trend');
  setText('weight-value', latest ? (isWeight ? weightDisplay(latest.value, settings.unit) : String(latest.value)) : '—');
  setText('weight-unit', isWeight ? settings.unit : '/ 10');
  const change = latest && all.length > 1 ? scaleValue(latest.value - all[0].value) : null;
  const delta = change == null ? (latest ? 'Baseline logged' : 'Awaiting first check-in') : `${change > 0 ? '+' : ''}${(isWeight ? fixedDecimal : wholeOrDecimal).format(Math.abs(change) < 0.00001 ? 0 : change)} ${isWeight ? settings.unit : 'pts'} from start`;
  setText('weight-delta', delta);
  setText('trend-goal', isWeight && settings.goalWeight != null ? `Target ${weightDisplay(settings.goalWeight, settings.unit)} ${settings.unit}` : '');
  setText('chart-start', shortDate.format(calendarDate(firstDay)));
  setText('chart-end', lastDay === firstDay ? '' : shortDate.format(calendarDate(lastDay)));
  const empty = byId('chart-empty');
  empty.hidden = series.length > 0;
  const emptyCopy = byId('chart-empty-copy') ?? empty.querySelector('p');
  if (emptyCopy) emptyCopy.textContent = latest ? 'Pick a longer range or add a check-in.' : `Log your ${isWeight ? 'first weigh-in' : 'energy level'} to set a baseline.`;
  for (const button of document.querySelectorAll('[data-range]')) button.setAttribute('aria-pressed', String(Number(button.dataset.range) === state.range));
  for (const button of document.querySelectorAll('[data-metric]')) button.setAttribute('aria-pressed', String(button.dataset.metric === state.metric));
  chart.setAttribute('aria-label', series.length ? `${series.length} ${isWeight ? 'weight' : 'energy'} ${series.length === 1 ? 'entry' : 'entries'} in range. Latest in range: ${isWeight ? `${weightDisplay(series.at(-1).value, settings.unit)} ${settings.unit}` : `${series.at(-1).value} out of 10`}.` : 'No measurements in range');
  drawChart(series.map(({ date, value }) => ({ date, value: scaleValue(value) })), firstDay, lastDay, isWeight);
}

function drawChart(series, firstDay, lastDay, isWeight) {
  const { width, height } = chart.getBoundingClientRect();
  if (!width || !height) return;
  const scale = Math.min(window.devicePixelRatio || 1, 3);
  chart.width = Math.round(width * scale);
  chart.height = Math.round(height * scale);
  const ctx = chart.getContext('2d');
  ctx.scale(scale, scale);
  const pad = { left: 7, right: 50, top: 14, bottom: 8 };
  const plotWidth = Math.max(1, width - pad.left - pad.right);
  const plotHeight = Math.max(1, height - pad.top - pad.bottom);
  const color = '#d4d4d4';
  const values = series.map((point) => point.value);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 1;
  const gap = Math.max((max - min) * 0.18, 0.5);
  const floor = isWeight ? min - gap : 1;
  const ceiling = isWeight ? max + gap : 10;
  const duration = daysBetween(firstDay, lastDay);
  const baseline = pad.top + plotHeight;

  ctx.lineWidth = 1;
  ctx.font = '11px ui-monospace, monospace';
  ctx.textBaseline = 'middle';
  for (let index = 0; index <= 3; index += 1) {
    const y = pad.top + index * plotHeight / 3;
    ctx.strokeStyle = '#ffffff17';
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + plotWidth, y);
    ctx.stroke();
    if (series.length) {
      ctx.fillStyle = '#a6a6a6';
      const label = ceiling - (ceiling - floor) * index / 3;
      ctx.fillText((isWeight ? fixedDecimal : wholeOrDecimal).format(label), width - pad.right + 14, y);
    }
  }
  if (!series.length) return;
  const points = series.map(({ date, value }) => ({
    x: pad.left + (duration ? daysBetween(firstDay, date) / duration : 0.5) * plotWidth,
    y: baseline - (value - floor) / (ceiling - floor) * plotHeight,
  }));
  function trace() {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
  }
  if (points.length > 1) {
    trace();
    ctx.lineTo(points.at(-1).x, baseline);
    ctx.lineTo(points[0].x, baseline);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, pad.top, 0, baseline);
    fill.addColorStop(0, `${color}38`);
    fill.addColorStop(1, `${color}00`);
    ctx.fillStyle = fill;
    ctx.fill();
    trace();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  const point = points.at(-1);
  ctx.fillStyle = `${color}40`;
  ctx.beginPath();
  ctx.arc(point.x, point.y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
  ctx.fill();
}

function renderQuote(day) {
  const quote = quotes[day - 1];
  const dayText = `Doug Allen · Day ${quote.sourceDay ?? quote.day}`;
  setText('quote-text', `“${quote.text}”`);
  setText('quote-attribution', dayText);
  setText('daily-quote-text', `“${quote.text}”`);
  setText('daily-quote-attribution', dayText);
  setText('daily-quote-page', `Fat Burn Code · p. ${quote.page}`);
}

function maybeShowQuote({ today, settings, elapsed, day }) {
  if (elapsed < 0 || elapsed >= JOURNEY_DAYS || document.hidden || document.querySelector('dialog[open]')) return;
  const notice = `${settings.startDate}:${today}:${day}`;
  let last = lastQuoteNotice;
  try { last = localStorage.getItem('fat-burn-code:last-quote') || last; } catch { /* storage can be unavailable */ }
  if (last === notice) return;
  lastQuoteNotice = notice;
  try { localStorage.setItem('fat-burn-code:last-quote', notice); } catch { /* memory keeps it closed this visit */ }
  byId('quote-dialog').showModal();
}

function render(showQuote = false) {
  const journey = currentJourney();
  const { today, settings, elapsed, day } = journey;
  renderedDate = today;
  setText('top-date', longDate.format(calendarDate(today)));
  setText('day-number', String(day).padStart(2, '0'));
  setText('phase-label', elapsed >= JOURNEY_DAYS ? '90 days complete' : `Phase ${Math.ceil(day / 30)} of 3`);
  const logged = Object.keys(state.entries).length;
  setText('progress-caption', elapsed < 0 ? `Starts ${shortDate.format(calendarDate(settings.startDate))}` : `${logged} of ${JOURNEY_DAYS} days logged`);
  byId('progress-ring').style.setProperty('--progress', `${Math.max(0, Math.min(JOURNEY_DAYS, elapsed + 1)) / JOURNEY_DAYS * 100}%`);
  renderQuote(day);
  renderHabits(today, settings);
  renderTrend(journey);
  renderTimeline(journey);
  if (showQuote) maybeShowQuote(journey);
}

function field(target, name) {
  return target.elements.namedItem(name);
}

function setNumber(target, name, value, conversion = 1) {
  const input = field(target, name);
  input.value = value == null ? '' : String(Math.round(value * conversion * 100) / 100);
  input.dataset.displayValue = input.value;
  input.dataset.canonicalValue = value ?? '';
  input.dataset.conversion = conversion;
}

function readNumber(target, name, conversion = 1) {
  const input = field(target, name);
  if (input.value && input.value === input.dataset.displayValue && String(conversion) === input.dataset.conversion) {
    return Number(input.dataset.canonicalValue);
  }
  const value = input.valueAsNumber;
  return Number.isFinite(value) ? value / conversion : null;
}

function setFieldMessage(target, message = '') {
  const feedback = target.querySelector('[data-form-error]');
  if (!feedback) {
    if (message) showToast(message);
    return;
  }
  feedback.textContent = message;
  feedback.hidden = !message;
}

function fillLog(date) {
  const { settings } = currentJourney();
  const entry = state.entries[date] ?? {};
  setText('log-day-label', `Day ${daysBetween(settings.startDate, date) + 1} · ${longDate.format(calendarDate(date))}`);
  setText('log-water-unit', settings.waterUnit);
  setText('log-weight-unit', settings.unit);
  field(form, 'logDate').value = date;
  field(form, 'food').value = entry.food ?? '';
  field(form, 'journal').value = entry.journal ?? '';
  setNumber(form, 'cardio', entry.cardio);
  setNumber(form, 'water', entry.water, settings.waterUnit === 'oz' ? OZ_PER_L : 1);
  setNumber(form, 'mindset', entry.mindset);
  setNumber(form, 'weight', entry.weight, settings.unit === 'lb' ? LB_PER_KG : 1);
  setNumber(form, 'energy', entry.energy);
  setFieldMessage(form);
}

function openLog(date) {
  const { today, settings, end } = currentJourney();
  if (today < settings.startDate) {
    showToast(`Your cycle starts ${shortDate.format(calendarDate(settings.startDate))}.`);
    return;
  }
  const latest = today < end ? today : end;
  const dateInput = field(form, 'logDate');
  dateInput.min = settings.startDate;
  dateInput.max = latest;
  fillLog(date || latest);
  byId('log-dialog').showModal();
}

function openSettings() {
  const { settings } = currentJourney();
  const startField = field(settingsForm, 'startDate');
  startField.value = settings.startDate;
  startField.disabled = Object.keys(state.entries).length > 0;
  setText('start-date-note', startField.disabled ? 'The start date is locked while check-ins are saved.' : 'Choose Day 1 of your cycle.');
  field(settingsForm, 'unit').value = settings.unit;
  field(settingsForm, 'waterUnit').value = settings.waterUnit;
  setNumber(settingsForm, 'cardioGoal', settings.cardioGoal);
  setNumber(settingsForm, 'mindsetGoal', settings.mindsetGoal);
  setNumber(settingsForm, 'goalWeight', settings.goalWeight, settings.unit === 'lb' ? LB_PER_KG : 1);
  setNumber(settingsForm, 'waterGoal', settings.waterGoal, settings.waterUnit === 'oz' ? OZ_PER_L : 1);
  settingsForm.dataset.unit = settings.unit;
  settingsForm.dataset.waterUnit = settings.waterUnit;
  setText('settings-weight-unit', settings.unit);
  setText('settings-water-unit', settings.waterUnit);
  setFieldMessage(settingsForm);
  byId('settings-dialog').showModal();
}

function changeSettingsUnit(name, value, amountName, preferred, factor, label) {
  const last = settingsForm.dataset[name];
  const canonical = readNumber(settingsForm, amountName, last === preferred ? factor : 1);
  setNumber(settingsForm, amountName, canonical, value === preferred ? factor : 1);
  settingsForm.dataset[name] = value;
  setText(label, value);
}

function renderCoach(topic) {
  const { today, settings, elapsed, end } = currentJourney();
  const entry = state.entries[today];
  const actions = takeToday(entry, settings);
  const nextMoves = {
    cardio: 'Put a movement break on your calendar and log the minutes you do.',
    water: 'Make water easy to reach and log what you drink.',
    food: 'Decide what your next meal will be and get it ready.',
    mindset: 'Take a moment to name why this matters to you, then log the rep.',
  };
  let message;
  if (topic === 'week') {
    const through = today < end ? today : end;
    const edge = offsetDate(through, -6);
    const from = edge < settings.startDate ? settings.startDate : edge;
    const entries = Object.entries(state.entries).filter(([date]) => date >= from && date <= through);
    const cardio = entries.reduce((total, [, item]) => total + (item.cardio ?? 0), 0);
    const food = entries.filter(([, item]) => item.food === 'planned').length;
    message = entries.length ? `Over the last seven days of your cycle, you logged ${entries.length} ${entries.length === 1 ? 'day' : 'days'}, ${wholeOrDecimal.format(cardio)} minutes of cardio, and ${food} ${food === 1 ? 'day' : 'days'} on your food plan. Which action was easiest to repeat? Make room for it again.` : 'Your weekly review starts with a check-in. Log the actions you took and what made one of them easier.';
  } else if (topic === 'zag' || entry?.food === 'zag') {
    message = 'A Zag day belongs in the log. Pick the next action you can take today, such as planning your next meal or making time to move. Use your journal to capture what will make the next choice easier.';
  } else if (elapsed < 0) {
    message = `Your cycle starts ${shortDate.format(calendarDate(settings.startDate))}. Pick the first action you want to make easy and give it a time and place.`;
  } else if (elapsed >= JOURNEY_DAYS) {
    message = 'Look across your 90-day log. Pick one habit you can carry forward and write down what made it repeatable.';
  } else if (!entry) {
    message = 'Start with one action you can repeat. Choose movement, water, your next meal, or a mindset rep, then log what you did.';
  } else {
    const next = actions.find((habit) => !habit.complete);
    message = next ? nextMoves[next.key] : 'All four actions are in place for today. Write down what made them work so you can repeat it tomorrow.';
  }
  byId('coach-output').replaceChildren(element('p', 'coach-message', message));
  for (const button of document.querySelectorAll('[data-coach]')) button.setAttribute('aria-pressed', String(button.dataset.coach === topic));
}

async function saveForm(target, dialog, payload, confirmation) {
  const submit = target.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  setFieldMessage(target);
  try {
    await progressRequest(payload);
    byId(dialog).close();
    setSyncStatus('Synced');
    render();
    showToast(confirmation);
  } catch (error) {
    setFieldMessage(target, error.message);
  } finally {
    submit.disabled = false;
  }
}

function handleOpen(name, date) {
  if (!state.ready && !state.visitor) {
    void connect();
    return;
  }
  if (state.visitor && (name === 'log' || name === 'settings')) {
    signIn.click();
    return;
  }
  if (name === 'log') openLog(date);
  if (name === 'settings') openSettings();
  if (name === 'quote') byId('quote-dialog').showModal();
  if (name === 'coach') {
    renderCoach('next');
    byId('coach-dialog').showModal();
  }
}

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('button, [data-open], [data-close]');
  if (!trigger) return;
  if (trigger.matches('[data-close]')) trigger.closest('dialog')?.close();
  const name = trigger.dataset.open ?? ({ 'quote-open': 'quote', 'log-open': 'log', 'coach-open': 'coach', 'settings-open': 'settings' })[trigger.id];
  if (name) {
    event.preventDefault();
    handleOpen(name);
  }
  if (trigger.dataset.date) handleOpen('log', trigger.dataset.date);
  if (trigger.dataset.range) {
    state.range = Number(trigger.dataset.range);
    renderTrend(currentJourney());
  }
  if (trigger.dataset.metric) {
    state.metric = trigger.dataset.metric;
    renderTrend(currentJourney());
  }
  if (trigger.dataset.coach) renderCoach(trigger.dataset.coach);
});

field(form, 'logDate').addEventListener('change', (event) => {
  if (event.target.value && event.target.validity.valid) fillLog(event.target.value);
});
field(settingsForm, 'unit').addEventListener('change', (event) => changeSettingsUnit('unit', event.target.value, 'goalWeight', 'lb', LB_PER_KG, 'settings-weight-unit'));
field(settingsForm, 'waterUnit').addEventListener('change', (event) => changeSettingsUnit('waterUnit', event.target.value, 'waterGoal', 'oz', OZ_PER_L, 'settings-water-unit'));

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const { settings } = currentJourney();
  const date = field(form, 'logDate').value;
  const entry = {
    cardio: readNumber(form, 'cardio'),
    water: readNumber(form, 'water', settings.waterUnit === 'oz' ? OZ_PER_L : 1),
    food: field(form, 'food').value || null,
    mindset: readNumber(form, 'mindset'),
    weight: readNumber(form, 'weight', settings.unit === 'lb' ? LB_PER_KG : 1),
    energy: readNumber(form, 'energy'),
    journal: field(form, 'journal').value.trim(),
  };
  const hasData = Object.values(entry).some((value) => value != null && value !== '');
  if (!hasData && !state.entries[date]) {
    setFieldMessage(form, 'Add a measurement, action, or note to save this day.');
    return;
  }
  void saveForm(form, 'log-dialog', { kind: 'entry', date, startDate: settings.startDate, entry }, hasData ? 'Check-in saved.' : 'Check-in cleared.');
});

settingsForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const unit = field(settingsForm, 'unit').value;
  const waterUnit = field(settingsForm, 'waterUnit').value;
  const settings = {
    startDate: field(settingsForm, 'startDate').value,
    unit,
    waterUnit,
    goalWeight: readNumber(settingsForm, 'goalWeight', unit === 'lb' ? LB_PER_KG : 1),
    cardioGoal: readNumber(settingsForm, 'cardioGoal'),
    waterGoal: readNumber(settingsForm, 'waterGoal', waterUnit === 'oz' ? OZ_PER_L : 1),
    mindsetGoal: readNumber(settingsForm, 'mindsetGoal'),
  };
  void saveForm(settingsForm, 'settings-dialog', { kind: 'settings', settings }, 'Settings saved.');
});

let connecting = false;
async function connect() {
  if (connecting) return;
  connecting = true;
  setSyncStatus('Connecting');
  try {
    await progressRequest();
    state.ready = true;
    setVisitor(false);
    setSyncStatus('Synced');
    render(true);
  } catch (error) {
    state.ready = false;
    if (error.status === 401) {
      state.entries = {};
      state.settings = null;
      setVisitor(true);
      render(true);
    } else {
      setVisitor(false);
      setSyncStatus('Reconnect');
      showToast(error.message);
    }
  } finally {
    connecting = false;
  }
}

function newDay() {
  if ((!state.ready && !state.visitor) || renderedDate === localDate()) return;
  render(true);
}

syncButton.addEventListener('click', () => { void connect(); });
window.addEventListener('hashchange', updateNavigation);
new ResizeObserver(() => renderTrend(currentJourney())).observe(chart);
window.addEventListener('online', () => { if (!state.ready && !state.visitor) void connect(); });
document.addEventListener('visibilitychange', () => {
  newDay();
  if ((state.ready || state.visitor) && !document.hidden) maybeShowQuote(currentJourney());
});
for (const dialog of document.querySelectorAll('dialog:not(#quote-dialog)')) {
  dialog.addEventListener('close', () => { if (state.ready || state.visitor) maybeShowQuote(currentJourney()); });
}
window.setInterval(newDay, 60_000);
updateNavigation();
render();
void connect();
