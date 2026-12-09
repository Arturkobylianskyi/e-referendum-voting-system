import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const REALM_ACCOUNTS = [
  {
    username: 'admin',
    name: 'Election Admin',
    roleCode: 'ADMIN',
    roleLabel: 'Administrator',
    badgeClass: 'pill--admin',
    scope:
      'Tworzenie nowych referendów (KEY_CEREMONY) oraz zamykanie aktywnych głosowań (OPEN → CLOSED). Brak prawa głosu i brak dostępu do klucza liczenia.',
  },
  {
    username: 'commission1',
    name: 'Commission Member 1',
    roleCode: 'COMMISSION',
    roleLabel: 'Komisja',
    badgeClass: 'pill--commission',
    scope:
      'Jednorazowy odbiór udziału klucza podczas ceremonii (KEY_CEREMONY) oraz przekazanie udziału do progowego odszyfrowania wyników (CLOSED).',
  },
  {
    username: 'commission2',
    name: 'Commission Member 2',
    roleCode: 'COMMISSION',
    roleLabel: 'Komisja',
    badgeClass: 'pill--commission',
    scope:
      'Jednorazowy odbiór udziału klucza podczas ceremonii (KEY_CEREMONY) oraz przekazanie udziału do progowego odszyfrowania wyników (CLOSED).',
  },
  {
    username: 'commission3',
    name: 'Commission Member 3',
    roleCode: 'COMMISSION',
    roleLabel: 'Komisja',
    badgeClass: 'pill--commission',
    scope:
      'Jednorazowy odbiór udziału klucza podczas ceremonii (KEY_CEREMONY) oraz przekazanie udziału do progowego odszyfrowania wyników (CLOSED).',
  },
  {
    username: 'voter1',
    name: 'Jan Kowalski',
    roleCode: 'VOTER',
    roleLabel: 'Wyborca',
    badgeClass: 'pill--ok',
    scope:
      'Uzyskanie ślepego podpisu RSA (POST /authorize) i złożenie anonimowej, zaszyfrowanej karty w publicznym rejestrze (POST /ballots).',
  },
  {
    username: 'voter2',
    name: 'Anna Nowak',
    roleCode: 'VOTER',
    roleLabel: 'Wyborca',
    badgeClass: 'pill--ok',
    scope:
      'Uzyskanie ślepego podpisu RSA (POST /authorize) i złożenie anonimowej, zaszyfrowanej karty w publicznym rejestrze (POST /ballots).',
  },
]

const LIFECYCLE_STAGES = [
  {
    code: 'KEY_CEREMONY',
    label: 'W przygotowaniu',
    badgeClass: 'pill--key-ceremony',
    description:
      'Administrator tworzy referendum. Serwer generuje klucze RSA, szyfruje klucz prywatny liczenia kluczem AES-256-GCM i dzieli go schematem Shamira (2 z 3). Każdy z 3 członków komisji odbiera swój udział jednorazowo - po pobraniu wszystkich udziałów głosowanie otwiera się automatycznie.',
  },
  {
    code: 'OPEN',
    label: 'Otwarte',
    badgeClass: 'pill--open',
    description:
      'Na serwerze ani w bazie danych nie istnieje żaden jawny klucz odszyfrowujący. Wyborcy (VOTER) pobierają ślepe podpisy z /authorize i wysyłają anonimowe zaszyfrowane karty na /ballots.',
  },
  {
    code: 'CLOSED',
    label: 'Liczenie głosów',
    badgeClass: 'pill--closed',
    description:
      'Administrator zamyka głosowanie (POST /close). Urna zostaje zamrożona, klucz podpisujący administratora zostaje wykasowany, a karty pozostają zaszyfrowane ([SEALED]) do momentu przekazania udziałów komisji.',
  },
  {
    code: 'TALLIED',
    label: 'Wyniki opublikowane',
    badgeClass: 'pill--tallied',
    description:
      'Po przekazaniu 2 z 3 zweryfikowanych udziałów komisji serwer odtwarza klucz w pamięci, odszyfrowuje karty, publikuje wyniki oraz klucz prywatny liczenia (revealedTallyPrivateKeyPem) do niezależnego audytu.',
  },
]

function WarnIcon() {
  return (
    <svg
      className="callout__icon"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10" stroke="#9A3412" strokeWidth="2" />
      <path d="M12 7v6" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="16.5" r="1.2" fill="#9A3412" />
    </svg>
  )
}

export default function AboutPage() {
  const { hash } = useLocation()

  useEffect(() => {
    if (!hash) return
    const targetId = hash.slice(1)
    const el = document.getElementById(targetId)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [hash])

  return (
    <>
      <header className="page-head">
        <div className="page-head__copy">
          <span className="pill pill--neutral mono page-head__pill">DEMO</span>
          <h1 className="page-title">O projekcie i nota akademicka</h1>
          <p className="page-subtitle">
            Dokumentacja architektury bezpieczeństwa, zastrzeżenie o charakterze
            badawczo-dydaktycznym oraz zestawienie ról i kont demonstracyjnych
            zdefiniowanych w Keycloak.
          </p>
        </div>
      </header>

      <section
        className="callout callout--warn"
        aria-labelledby="disclaimer-heading"
      >
        <WarnIcon />
        <div className="callout__body">
          <h2 id="disclaimer-heading" className="callout__title">
            Nota akademicka - prototyp pracy dyplomowej
          </h2>
          <p className="callout__text">
            Aplikacja <strong>e-Referendum</strong> jest wyłącznie{' '}
            <strong>
              prototypem badawczo-dydaktycznym stworzonym na potrzeby pracy
              dyplomowej
            </strong>
            . Nie jest oficjalnym państwowym serwisem głosowania online, nie
            jest powiązana z usługami administracji publicznej i{' '}
            <strong>
              nie zbiera ani nie przetwarza prawdziwych danych osobowych ani
              numerów PESEL
            </strong>
            .
          </p>
        </div>
      </section>

      <section aria-labelledby="arch-heading" className="stack">
        <h2 id="arch-heading" className="section-title">
          Architektura bezpieczeństwa
        </h2>
        <div className="about-arch-grid">
          <article className="card">
            <span className="pill pill--open page-head__pill">
              1 · Tożsamość (OIDC + PKCE)
            </span>
            <h3 className="card-title">Zewnętrzny dostawca Keycloak</h3>
            <p className="muted about-card__text">
              Uwierzytelnianie oraz zarządzanie rolami (
              <code className="mono">ADMIN</code>,{' '}
              <code className="mono">COMMISSION</code>,{' '}
              <code className="mono">VOTER</code>) jest delegowane do serwera{' '}
              <strong>Keycloak</strong> (<code className="mono">localhost:8081</code>
              ) w standardzie OIDC Authorization Code + PKCE (
              <code className="mono">S256</code>). Kod frontendu nie zawiera
              haseł ani formularza logowania.
            </p>
          </article>

          <article className="card">
            <span className="pill pill--ok page-head__pill">
              2 · Tajność głosu (FOO)
            </span>
            <h3 className="card-title">Ślepe podpisy RSA Chauma</h3>
            <p className="muted about-card__text">
              Przeglądarka generuje 32-bajtową sól (<code className="mono">salt</code>
              ), liczy <code className="mono">SHA-256(głos:salt)</code>,
              szyfruje otwarcie kluczem <code className="mono">tallyPublicKey</code>{' '}
              (RSA-OAEP SHA-256), nakłada Full-Domain Hash (
              <code className="mono">MGF1-SHA256</code>) i zaślepia zobowiązanie
              czynnikiem <code className="mono">b</code>. Po podpisaniu w{' '}
              <code className="mono">/authorize</code> podpis jest odślepiany i
              wysyłany anonimowo na <code className="mono">/ballots</code>.
            </p>
          </article>

          <article className="card">
            <span className="pill pill--commission page-head__pill">
              3 · Brak pojedynczego punktu zaufania
            </span>
            <h3 className="card-title">
              Progowe odszyfrowanie (Shamir 2-z-3)
            </h3>
            <p className="muted about-card__text">
              Klucz prywatny liczenia każdego referendum jest owinięty
              szyfrowaniem AES-256-GCM (AAD powiązane z odciskiem klucza
              publicznego) i podzielony na 3 udziały Shamira (próg 2) nad ciałem
              skończonym. Podczas głosowania (<code className="mono">OPEN</code>)
              ani administrator, ani serwer nie posiada klucza pozwalającego
              odczytać oddane karty.
            </p>
          </article>

          <article className="card">
            <span className="pill pill--admin page-head__pill">
              4 · Audyt i weryfikacja
            </span>
            <h3 className="card-title">
              Rejestr bloków i pokwitowanie wyborcy
            </h3>
            <p className="muted about-card__text">
              Każda karta trafia do łańcucha bloków w PostgreSQL (indeksowanego
              od <code className="mono">#0</code>) z ciągłą weryfikacją skrótów
              (<code className="mono">chainValid</code>). Wyborca może lokalnie
              sprawdzić skrót SHA-256 swojego pliku{' '}
              <code className="mono">.json</code>, a po policzeniu serwer
              publikuje <code className="mono">revealedTallyPrivateKeyPem</code>{' '}
              do niezależnego audytu kart ważnych i{' '}
              <code className="mono">[INVALID]</code>.
            </p>
          </article>
        </div>
      </section>

      <section aria-labelledby="flow-heading" className="card card--lg">
        <h2 id="flow-heading" className="section-title">
          Rozdzielenie tożsamości od głosu w dwóch żądaniach HTTP
        </h2>
        <div className="about-flow-grid">
          <div className="card about-flow-card about-flow-card--auth">
            <span className="pill pill--open mono page-head__pill">
              Żądanie 1 · Z JWT
            </span>
            <strong className="mono about-flow-card__endpoint">
              POST /api/referendums/{'{id}'}/authorize
            </strong>
            <p className="muted note-inline">
              Zawiera <code className="mono">Authorization: Bearer &lt;JWT&gt;</code>.
              Serwer weryfikuje rolę <code className="mono">ROLE_VOTER</code> i
              pilnuje zasady jednego głosu na wyborcę, po czym podpisuje{' '}
              <strong>zaślepiony</strong> komunikat - nie poznaje treści wyboru.
            </p>
          </div>

          <div className="card about-flow-card about-flow-card--anon">
            <span className="pill pill--ok mono page-head__pill">
              Żądanie 2 · Bez JWT
            </span>
            <strong className="mono about-flow-card__endpoint">
              POST /api/referendums/{'{id}'}/ballots
            </strong>
            <p className="muted note-inline">
              Wysyłane całkowicie anonimowo{' '}
              <strong>bez nagłówka Authorization</strong> i z{' '}
              <code className="mono">credentials: &apos;omit&apos;</code>.
              Przekazuje <code className="mono">commitmentX</code>, odślepiony
              podpis <code className="mono">cleanSignature</code> oraz
              zaszyfrowane <code className="mono">encryptedOpening</code>.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="lifecycle-heading" className="card card--lg">
        <h2 id="lifecycle-heading" className="section-title">
          Cykl życia referendum (Shamir 2-z-3)
        </h2>
        <ol className="about-lifecycle-list">
          {LIFECYCLE_STAGES.map((stage) => (
            <li key={stage.code} className="about-lifecycle-item">
              <div className="row ref-header__pills">
                <span className={`pill ${stage.badgeClass}`}>
                  {stage.label}
                </span>
                <code className="mono subtle admin-table__meta">
                  {stage.code}
                </code>
              </div>
              <p className="muted note-inline">{stage.description}</p>
            </li>
          ))}
        </ol>
      </section>

      <section
        id="konta-testowe"
        aria-labelledby="accounts-heading"
        className="stack"
      >
        <div className="stack stack--sm">
          <h2 id="accounts-heading" className="section-title">
            Konta testowe w realmie Keycloak
          </h2>
          <p className="muted note-inline">
            Poniżej zestawiono 6 kont skonfigurowanych w pliku{' '}
            <code className="mono">ereferendum-realm.json</code> (realm{' '}
            <code className="mono">ereferendum</code>). Hasła demonstracyjne
            znajdują się wyłącznie w tym pliku konfiguracyjnym - logowanie
            odbywa się bezpośrednio w Keycloak.
          </p>
        </div>

        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-labelledby="accounts-table-caption"
        >
          <table className="data-table">
            <caption id="accounts-table-caption">
              6 kont demonstracyjnych zdefiniowanych w ereferendum-realm.json
              (ADMIN, COMMISSION, VOTER)
            </caption>
            <thead>
              <tr>
                <th scope="col">Login</th>
                <th scope="col">Nazwa</th>
                <th scope="col">Rola</th>
                <th scope="col">Zakres uprawnień</th>
              </tr>
            </thead>
            <tbody>
              {REALM_ACCOUNTS.map((acc) => (
                <tr key={acc.username}>
                  <th scope="row" className="mono">
                    {acc.username}
                  </th>
                  <td data-label="Nazwa">{acc.name}</td>
                  <td data-label="Rola">
                    <span className={`pill ${acc.badgeClass}`}>
                      {acc.roleLabel}{' '}
                      <span className="mono">({acc.roleCode})</span>
                    </span>
                  </td>
                  <td data-label="Zakres uprawnień" className="muted">
                    {acc.scope}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
