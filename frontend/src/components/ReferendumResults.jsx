import { useState } from 'react'
import { Link } from 'react-router-dom'

const BAR_COLORS = ['#1D4ED8', '#5B7FE0', '#9DB2EE', '#B8C7F4', '#D1DCF8']

function formatVotesLabel(count) {
  if (count === 1) return 'głos'
  const mod10 = count % 10
  const mod100 = count % 100
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'głosy'
  return 'głosów'
}

export default function ReferendumResults({ referendum, isCommission }) {
  const [pemCopyMessage, setPemCopyMessage] = useState('')

  if (referendum.status === 'KEY_CEREMONY') {
    const claimed = Number(referendum.claimedShares || 0)
    const total = Number(referendum.tallySharesTotal || 0)
    const pct = total > 0 ? Math.min(100, (claimed / total) * 100) : 0

    return (
      <div className="card card--lg">
        <div className="row row--between">
          <h2 className="section-title">Referendum w przygotowaniu</h2>
          <span className="pill pill--key-ceremony tabular">
            Pobrane udziały: {claimed} z {total}
          </span>
        </div>

        <p className="muted note-inline">
          Trwa dystrybucja udziałów klucza szyfrującego (Shamir{' '}
          {referendum.tallyThreshold} z {total}). Głosowanie otworzy się
          automatycznie po pobraniu wszystkich {total} udziałów przez członków
          komisji.
        </p>

        <div
          className="share-progress-bar"
          role="progressbar"
          aria-label="Postęp pobrania udziałów klucza"
          aria-valuenow={claimed}
          aria-valuemin={0}
          aria-valuemax={total}
        >
          <div
            className="share-progress-bar__fill"
            style={{ '--bar-width': `${pct.toFixed(1)}%` }}
          />
        </div>

        {isCommission ? (
          <div>
            <Link to="/commission" className="btn btn--primary">
              Przejdź do panelu komisji
            </Link>
          </div>
        ) : null}
      </div>
    )
  }

  if (referendum.status === 'CLOSED') {
    const submitted = Number(referendum.submittedShares || 0)
    const threshold = Number(referendum.tallyThreshold || 0)
    const pct = threshold > 0 ? Math.min(100, (submitted / threshold) * 100) : 0
    const sealedCount = Array.isArray(referendum.blocks)
      ? referendum.blocks.length
      : 0

    return (
      <div className="card card--lg">
        <div className="row row--between">
          <h2 className="section-title">
            Głosowanie zamknięte — oczekiwanie na odszyfrowanie
          </h2>
          <span className="pill pill--closed tabular">
            Wgrane udziały: {submitted} z {threshold}
          </span>
        </div>

        <p className="muted note-inline">
          Urna została zamknięta ({sealedCount}{' '}
          {sealedCount === 1 ? 'zaszyfrowana karta' : 'zaszyfrowanych kart'} w
          rejestrze). Wyniki zostaną obliczone i opublikowane automatycznie po
          przekazaniu co najmniej {threshold} zweryfikowanych udziałów klucza
          przez komisję.
        </p>

        <div
          className="share-progress-bar"
          role="progressbar"
          aria-label="Postęp przekazania udziałów do liczenia"
          aria-valuenow={submitted}
          aria-valuemin={0}
          aria-valuemax={threshold}
        >
          <div
            className="share-progress-bar__fill"
            style={{ '--bar-width': `${pct.toFixed(1)}%` }}
          />
        </div>

        <div className="row">
          {isCommission ? (
            <Link to="/commission" className="btn btn--primary">
              Przejdź do panelu komisji
            </Link>
          ) : null}
          <Link to={`/verify?id=${referendum.id}`} className="btn btn--secondary">
            Sprawdź obecność karty w rejestrze
          </Link>
        </div>
      </div>
    )
  }

  // status === 'TALLIED'
  const answers = Array.isArray(referendum.allowedAnswers)
    ? referendum.allowedAnswers
    : []
  const resultsMap = referendum.results || {}
  const entries = answers.map((label) => ({
    label,
    votes: Number(resultsMap[label] || 0),
  }))
  const validTotal = entries.reduce((sum, entry) => sum + entry.votes, 0)
  const invalidTotal = Number(referendum.invalidBallots || 0)
  const totalBallots = validTotal + invalidTotal

  async function handleCopyPrivatePem() {
    if (!referendum.revealedTallyPrivateKeyPem) return
    try {
      await navigator.clipboard.writeText(referendum.revealedTallyPrivateKeyPem)
      setPemCopyMessage('Skopiowano klucz prywatny PEM do schowka.')
    } catch {
      setPemCopyMessage('Zaznacz i skopiuj klucz ręcznie z ramki poniżej.')
    }
  }

  return (
    <>
      <div className="kpi-grid">
        <div className="kpi-box kpi-box--ok">
          <span className="kpi-box__label">Ważne głosy</span>
          <span className="kpi-box__value">{validTotal}</span>
          <span className="kpi-box__meta">zweryfikowane i policzone</span>
        </div>

        <div className={`kpi-box${invalidTotal > 0 ? ' kpi-box--warn' : ''}`}>
          <span className="kpi-box__label">Nieważne karty</span>
          <span className="kpi-box__value">{invalidTotal}</span>
          <span className="kpi-box__meta">odrzucone podczas liczenia</span>
        </div>

        <div className="kpi-box">
          <span className="kpi-box__label">Łącznie kart</span>
          <span className="kpi-box__value">{totalBallots}</span>
          <span className="kpi-box__meta">wszystkie głosy w rejestrze</span>
        </div>
      </div>

      <div className="card card--lg">
        <div className="row row--between">
          <h2 className="section-title">Wyniki głosowania</h2>
          <Link
            to={`/verify?id=${referendum.id}`}
            className="btn btn--secondary btn--sm"
          >
            Sprawdź swój głos →
          </Link>
        </div>

        {totalBallots === 0 ? (
          <p className="muted note-inline">
            W tym referendum nie oddano żadnych kart do głosowania.
          </p>
        ) : null}

        <div className="stack">
          {entries.map((entry, idx) => {
            const pct = validTotal > 0 ? (entry.votes / validTotal) * 100 : 0
            const pctLabel = `${pct.toFixed(1).replace('.', ',')}%`
            const color = BAR_COLORS[idx % BAR_COLORS.length]

            return (
              <div key={entry.label} className="result-row">
                <div className="result-row__head">
                  <span className="result-row__label">{entry.label}</span>
                  <span className="tabular">
                    <strong>{pctLabel}</strong>{' '}
                    <span className="subtle">
                      · {entry.votes} {formatVotesLabel(entry.votes)}
                    </span>
                  </span>
                </div>
                <div className="result-bar" role="presentation">
                  <div
                    className="result-bar__fill result-bar__fill--dynamic"
                    style={{
                      '--bar-width': `${pct.toFixed(2)}%`,
                      '--bar-color': color,
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {referendum.revealedTallyPrivateKeyPem ? (
        <details className="disclosure">
          <summary>
            Opublikowany klucz prywatny liczenia (dla zewnętrznego audytu)
          </summary>
          <div className="disclosure__body">
            <p className="muted note-inline">
              Po odtworzeniu klucza przez komisję (Shamir{' '}
              {referendum.tallyThreshold} z {referendum.tallySharesTotal})
              system ujawnia klucz prywatny RSA-OAEP (
              <code className="mono">revealedTallyPrivateKeyPem</code>), aby
              każdy niezależny audytor mógł odszyfrować pola{' '}
              <code className="mono">encryptedOpening</code> z rejestru i
              zweryfikować wszystkie ważne oraz nieważne karty.
            </p>
            <div className="row">
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={handleCopyPrivatePem}
              >
                Kopiuj klucz PEM
              </button>
              {pemCopyMessage ? (
                <span role="status" className="receipt-status">
                  {pemCopyMessage}
                </span>
              ) : null}
            </div>
            <pre
              className="code-box code-box--pre"
              role="region"
              aria-label="Opublikowany klucz prywatny liczenia w formacie PEM"
              tabIndex={0}
            >
              <code>{referendum.revealedTallyPrivateKeyPem}</code>
            </pre>
          </div>
        </details>
      ) : null}
    </>
  )
}
