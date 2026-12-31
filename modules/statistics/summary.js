function renderStats() {
  if (!enabled.statistics) return;
  const days = Array.from({ length: 7 }, (_, j) => localDay() + j - 6);
  const rows = days.map((k) => profile.days[k] || { ms: 0, n: 0, right: 0, terms: [] });
  const sum = (k) => rows.reduce((n, d) => n + d[k], 0);
  const mins = rows.map((v) => Math.floor(v.ms / 60000)),
    max = Math.max(1, ...mins);
  $('totalTime').textContent =
    sum('ms') > 0 && sum('ms') < 60000 ? '<1 min' : Math.floor(sum('ms') / 60000) + ' min';
  $('totalWords').textContent = new Set(rows.flatMap((r) => r.terms)).size;
  $('totalAccuracy').textContent = sum('n')
    ? Math.round((100 * sum('right')) / sum('n')) + '%'
    : 'Not tested';
  $('totals').textContent = [
    enabled.questions || enabled.vocabulary ? sum('right') + ' of ' + sum('n') + ' correct this week' : '',
    enabled.lessons
      ? topicIds.filter((id) => profile.completed[id]).length +
        ' of ' +
        topicIds.length +
        ' lessons completed'
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  document.querySelector('.week').innerHTML = days
    .map((day, i) => {
      const label = new Date(day * 86400000).toLocaleDateString('en-US', {
        weekday: 'short',
        timeZone: 'UTC',
      });
      return `<span>${mins[i]}<i style="height:${(mins[i] * 105) / max}px"></i>${label}</span>`;
    })
    .join('');
}
