import { useStore } from '../store';
import { Avatar, Boxy, Icon, Nav } from '../components/ui';
import { appTheme } from '../theme';
import { ageOn, daysBetween, daysUntilChristmas, nextBirthday, possessive, shortDate } from '../lib';

export function Events() {
  const { people } = useStore();
  const now = new Date();
  const xmasDays = daysUntilChristmas(now);
  const bdays = people
    .map((p) => ({ p, when: nextBirthday(p.birthday, now) }))
    .filter((x): x is { p: typeof x.p; when: Date } => x.when != null)
    .map((x) => ({ ...x, days: daysBetween(now, x.when) }))
    .sort((a, b) => a.days - b.days);
  const missing = people.filter((p) => !p.birthday);

  return (
    <>
      <main className="screen">
        <div className="top"><div className="top-text"><h1>Coming up</h1></div></div>

        <a className="countdown" href="#/finder" style={{ textDecoration: 'none' }}>
          <div className="countdown-num"><b>{xmasDays}</b><small>{appTheme() === 'christmas' ? (xmasDays === 1 ? 'sleep' : 'sleeps') : xmasDays === 1 ? 'day' : 'days'}</small></div>
          <div>
            <h2 style={{ fontSize: 20 }}>Christmas</h2>
            <p>Dec 25 · tap to pick gifts for everyone</p>
          </div>
        </a>

        {bdays.length > 0 && (
          <div className="card">
            {bdays.map(({ p, when, days }) => {
              const age = ageOn(p.birthday, when);
              return (
                <a key={p.key} className="member-row" style={{ textDecoration: 'none', color: 'inherit' }}
                  href={p.isMe && p.kind === 'u' ? '#/me' : `#/${p.kind === 'u' ? 'p' : 'k'}/${p.id}`}>
                  <Avatar name={p.name} color={p.color} size={40} />
                  <div className="grow">
                    <b>{p.isMe ? 'Your' : possessive(p.name)} birthday{age != null && p.kind === 'k' ? ` · turns ${age}` : ''}</b>
                    <div className="hint" style={{ fontSize: 14 }}>{shortDate(when)}</div>
                  </div>
                  <span className="pill-count">{days === 0 ? 'Today!' : days === 1 ? 'Tomorrow' : `${days} days`}</span>
                </a>
              );
            })}
          </div>
        )}

        {missing.length > 0 && (
          <div className="note-card">
            <Icon name="calendar" size={26} />
            <span>
              No birthday yet for {missing.map((p) => (p.isMe ? 'you' : p.name)).join(', ')}.
              {missing.some((p) => p.isMe) && <> Add yours in <a href="#/family">your profile</a>.</>}
            </span>
          </div>
        )}

        {bdays.length === 0 && (
          <div className="empty"><Boxy size={90} mood="sleep" /><p>Birthdays show up here once people add them to their profile.</p></div>
        )}
      </main>
      <Nav active="events" />
    </>
  );
}
