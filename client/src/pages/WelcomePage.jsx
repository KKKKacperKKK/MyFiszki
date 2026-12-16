import { Link } from 'react-router';
import { ThemeToggle } from '../components/ThemeToggle.jsx';
import { Riko } from '../components/Riko.jsx';
import { Wordmark } from '../components/Layout.jsx';
import { ButtonLink } from '../components/ui.jsx';
import { useDocumentTitle } from '../lib/hooks.js';

const features = [
  { title: 'Poznawaj słowa', text: 'Spróbuj przypomnieć sobie odpowiedź, a potem odwróć fiszkę i ją sprawdź.' },
  { title: 'Wracaj do powtórek', text: 'Plan dnia pokazuje, które fiszki warto dziś powtórzyć.' },
  { title: 'Słuchaj i wpisuj', text: 'Odsłuchuj słowa ze swoich zestawów i sprawdzaj, czy pamiętasz ich pisownię.' },
];

export default function WelcomePage() {
  useDocumentTitle('Fiszki do nauki języków');
  return <div className="public-home ambient-background">
    <header className="public-header">
      <Wordmark />
      <div className="flex items-center gap-2">
        <Link className="px-2 py-2 font-semibold text-accent underline" to="/login">Zaloguj się</Link>
        <ThemeToggle />
      </div>
    </header>
    <main>
      <section className="public-intro">
        <div>
          <h1>Ucz się języków z fiszkami</h1>
          <p>Na jednej stronie fiszki jest słowo lub pytanie, na drugiej odpowiedź. Twórz własne zestawy i wracaj do słów, które chcesz zapamiętać.</p>
          <div className="flex flex-wrap gap-3">
            <ButtonLink variant="primary" size="lg" to="/register">Utwórz konto</ButtonLink>
            <ButtonLink size="lg" to="/login">Zaloguj się</ButtonLink>
          </div>
        </div>
        <div className="public-hero riko-world" role="img" aria-label="Riko, ryś i maskotka MyFiszki">
          <img src="/art/coast.webp" width="1536" height="1024" alt="" />
          <Riko action="welcome" loop />
        </div>
      </section>
      <section className="public-features" aria-label="Jak działa MyFiszki">
        {features.map(({ title, text }) => <article className="paper" key={title}>
          <h2>{title}</h2>
          <p>{text}</p>
        </article>)}
      </section>
    </main>
  </div>;
}
