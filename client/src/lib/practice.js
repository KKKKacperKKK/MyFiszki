export function normalizeAnswer(value, locale) {
  return value.trim().replace(/\s+/gu, ' ').normalize('NFC').toLocaleLowerCase(locale).normalize('NFC');
}

export function weekSummary(days) {
  const week = days.slice(-7);
  return {
    week,
    total: week.reduce((count, d) => count + d.reviews, 0),
    active: week.filter(d => d.reviews > 0).length,
  };
}

export function dailyPlan(decks, calendar, now) {
  const entries = calendar.days.find(day => day.date === calendar.today)?.entries ?? [];
  const counts = new Map();
  let due = 0;
  let later = null;
  for (const entry of entries) {
    const time = entry.nextReviewAt && Date.parse(entry.nextReviewAt);
    if (time === null || time <= now) {
      counts.set(entry.deckId, (counts.get(entry.deckId) ?? 0) + 1);
      due++;
    } else if (!later || time < later.time) {
      later = { time, deckId: entry.deckId };
    }
  }
  const byTime = new Map();
  for (const day of calendar.days) {
    for (const entry of day.entries) {
      const time = Date.parse(entry.nextReviewAt);
      if (time > now && time < (byTime.get(entry.deckId) ?? Infinity)) byTime.set(entry.deckId, time);
    }
  }
  const sorted = decks.filter(deck => deck.cardCount).map(deck => ({
    ...deck, due: counts.get(deck.id) ?? 0, next: byTime.get(deck.id) ?? Infinity,
  })).sort((a,b) => b.due - a.due || a.next - b.next || a.name.localeCompare(b.name, 'pl') || a.id - b.id);
  if (later) {
    later.name = decks.find(d => d.id === later.deckId)?.name;
    later.count = entries.filter(e => e.deckId === later.deckId && Date.parse(e.nextReviewAt) === later.time).length;
  }
  return { sorted, due, later };
}
