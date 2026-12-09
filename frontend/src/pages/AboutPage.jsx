import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { WarnIcon } from '../components/Icons.jsx'

const REALM_ACCOUNTS = [
  {
    username: 'admin',
    name: 'Election Admin',
    roleLabel: 'Administrator',
    badgeClass: 'pill--admin',
    scope:
      'Tworzenie nowych referendów oraz zamykanie aktywnych głosowań. Brak prawa głosu i brak dostępu do liczenia wyników.',
  },
  {
    username: 'commission1',
    name: 'Commission Member 1',
    roleLabel: 'Komisja',
    badgeClass: 'pill--commission',
    scope:
      'Pobranie swojej części klucza przed otwarciem głosowania oraz przekazanie jej po zamknięciu urny do policzenia wyników.',
  },
  {
    username: 'commission2',
    name: 'Commission Member 2',
    roleLabel: 'Komisja',
    badgeClass: 'pill--commission',
    scope:
      'Pobranie swojej części klucza przed otwarciem głosowania oraz przekazanie jej po zamknięciu urny do policzenia wyników.',
  },
  {
    username: 'commission3',
    name: 'Commission Member 3',
    roleLabel: 'Komisja',
    badgeClass: 'pill--commission',
    scope:
      'Pobranie swojej części klucza przed otwarciem głosowania oraz przekazanie jej po zamknięciu urny do policzenia wyników.',
  },
  {
    username: 'voter1',
    name: 'Jan Kowalski',
    roleLabel: 'Wyborca',
    badgeClass: 'pill--ok',
    scope:
      'Oddanie jednego anonimowego głosu w każdym otwartym referendum oraz późniejsza weryfikacja własnego potwierdzenia.',
  },
  {
    username: 'voter2',
    name: 'Anna Nowak',
    roleLabel: 'Wyborca',
    badgeClass: 'pill--ok',
    scope:
      'Oddanie jednego anonimowego głosu w każdym otwartym referendum oraz późniejsza weryfikacja własnego potwierdzenia.',
  },
]

const LIFECYCLE_STAGES = [
  {
    code: 'KEY_CEREMONY',
    label: 'W przygotowaniu',
    badgeClass: 'pill--key-ceremony',
    description:
      'Administrator tworzy referendum. Klucz do późniejszego liczenia głosów jest dzielony na 3 części - każdy z członków komisji pobiera swoją, po czym głosowanie otwiera się automatycznie.',
  },
  {
    code: 'OPEN',
    label: 'Otwarte',
    badgeClass: 'pill--open',
    description:
      'Wyborcy mogą oddawać anonimowe, zaszyfrowane głosy. Na serwerze nie ma w tym czasie klucza, który pozwalałby je odczytać.',
  },
  {
    code: 'CLOSED',
    label: 'Liczenie głosów',
    badgeClass: 'pill--closed',
    description:
      'Administrator zamyka głosowanie. Urna zostaje zablokowana, a oddane karty czekają na odszyfrowanie przez komisję.',
  },
  {
    code: 'TALLIED',
    label: 'Wyniki opublikowane',
    badgeClass: 'pill--tallied',
    description:
      'Gdy co najmniej 2 z 3 członków komisji przekaże swoje części klucza, system odszyfrowuje karty, zlicza głosy i publikuje oficjalne wyniki.',
  },
]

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
          <h1 className="page-title">O projekcie</h1>
          <p className="page-subtitle">
            Jak działa system, w jaki sposób chroni tajność głosowania oraz
            jakie role i konta testowe są dostępne w prototypie.
          </p>
        </div>
      </header>

      <section
        className="callout callout--warn"
        aria-label="Informacja o prototypie"
      >
        <WarnIcon size={24} />
        <div className="callout__body">
          <p className="callout__text">
            Aplikacja <strong>e-Referendum</strong> jest wyłącznie{' '}
            <strong>
              prototypem stworzonym na potrzeby pracy dyplomowej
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
              1 · Logowanie i role
            </span>
            <h3 className="card-title">Zewnętrzny system logowania</h3>
            <p className="muted about-card__text">
              Logowanie oraz podział ról (administrator, komisja, wyborca)
              obsługuje zewnętrzny serwer <strong>Keycloak</strong>. Aplikacja
              nie przechowuje haseł użytkowników, a każdy widzi wyłącznie
              funkcje zgodne ze swoimi uprawnieniami.
            </p>
          </article>

          <article className="card">
            <span className="pill pill--ok page-head__pill">
              2 · Tajność głosu
            </span>
            <h3 className="card-title">Anonimowa karta wyborcza</h3>
            <p className="muted about-card__text">
              Twój wybór jest szyfrowany bezpośrednio w przeglądarce i
              zatwierdzany tzw. ślepym podpisem. System potwierdza, że masz
              prawo głosu, ale nie widzi, na co głosujesz, a karta trafia do
              urny bez danych Twojego konta.
            </p>
          </article>

          <article className="card">
            <span className="pill pill--commission page-head__pill">
              3 · Wspólna kontrola
            </span>
            <h3 className="card-title">Podzielony klucz do liczenia</h3>
            <p className="muted about-card__text">
              Klucz potrzebny do odczytania głosów jest dzielony między 3
              członków komisji, a do otwarcia wyników potrzeba co najmniej 2 z
              nich. Podczas głosowania nikt - ani administrator, ani serwer -
              nie może podejrzeć oddanych kart.
            </p>
          </article>

          <article className="card">
            <span className="pill pill--admin page-head__pill">
              4 · Przejrzystość
            </span>
            <h3 className="card-title">Publiczny rejestr i potwierdzenie</h3>
            <p className="muted about-card__text">
              Wszystkie oddane karty zapisywane są w publicznym rejestrze z
              automatyczną kontrolą spójności. Po głosowaniu otrzymujesz kod i
              plik potwierdzenia, dzięki którym możesz sam sprawdzić, czy Twój
              głos trafił do urny i został prawidłowo policzony.
            </p>
          </article>
        </div>
      </section>

      <section aria-labelledby="flow-heading" className="card card--lg">
        <h2 id="flow-heading" className="section-title">
          Jak oddzielamy Twoją tożsamość od głosu
        </h2>
        <div className="about-flow-grid">
          <div className="card about-flow-card about-flow-card--auth">
            <span className="pill pill--open page-head__pill">
              Krok 1 · Zalogowany
            </span>
            <strong className="about-flow-card__endpoint">
              Potwierdzenie prawa głosu
            </strong>
            <p className="muted note-inline">
              System sprawdza, czy możesz głosować i czy nie oddałeś już
              wcześniej głosu, po czym podpisuje <strong>zakrytą</strong> kartę
              - nie poznając Twojego wyboru.
            </p>
          </div>

          <div className="card about-flow-card about-flow-card--anon">
            <span className="pill pill--ok page-head__pill">
              Krok 2 · Anonimowo
            </span>
            <strong className="about-flow-card__endpoint">
              Wysłanie karty do urny
            </strong>
            <p className="muted note-inline">
              Przeglądarka wysyła podpisaną i zaszyfrowaną kartę osobno,{' '}
              <strong>bez danych Twojego konta</strong>, dzięki czemu oddanego
              głosu nie da się powiązać z wyborcą.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="lifecycle-heading" className="card card--lg">
        <h2 id="lifecycle-heading" className="section-title">
          Etapy referendum
        </h2>
        <ol className="about-lifecycle-list">
          {LIFECYCLE_STAGES.map((stage) => (
            <li key={stage.code} className="about-lifecycle-item">
              <div className="row ref-header__pills">
                <span className={`pill ${stage.badgeClass}`}>
                  {stage.label}
                </span>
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
            Konta testowe
          </h2>
          <p className="muted note-inline">
            Poniżej znajduje się lista 6 kont demonstracyjnych dostępnych w
            systemie logowania Keycloak. Hasła testowe zapisano wyłącznie w
            lokalnej konfiguracji serwera logowania.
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
              6 kont demonstracyjnych (Administrator, Komisja, Wyborca)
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
                      {acc.roleLabel}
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
