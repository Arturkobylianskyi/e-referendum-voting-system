import { Link } from 'react-router-dom'

function shortHex(hex, head = 14, tail = 8) {
  if (!hex) return '—'
  const str = String(hex)
  if (str.length <= head + tail + 2) return str
  return `${str.slice(0, head)}…${str.slice(-tail)}`
}

function BlockStatusPill({ status }) {
  if (status === '[SEALED]') {
    return <span className="pill pill--warn">Zaszyfrowana</span>
  }
  if (typeof status === 'string' && status.startsWith('[INVALID:')) {
    const reason = status.slice('[INVALID:'.length, -1).trim()
    return (
      <span className="pill pill--err">
        Nieważna{reason ? `: ${reason}` : ''}
      </span>
    )
  }
  return <span className="pill pill--ok">{status}</span>
}

export default function LedgerSection({ referendum, highlightedBlockIndex }) {
  const blocks = Array.isArray(referendum.blocks) ? referendum.blocks : []

  return (
    <>
      <div className="row row--between">
        <p className="muted ledger-intro">
          Każdy wpis (od bloku <code className="mono">#0</code>) reprezentuje
          jedną anonimową kartę zapisaną w publicznym łańcuchu bloków.
        </p>
        <Link
          to={`/verify?id=${referendum.id}`}
          className="btn btn--secondary btn--sm"
        >
          Sprawdź swój głos w tym rejestrze →
        </Link>
      </div>

      {blocks.length === 0 ? (
        <div className="card card--lg card--dashed card--align-start">
          <h2 className="card-title">Rejestr głosów jest jeszcze pusty</h2>
          <p className="muted empty-copy">
            Nie zapisano jeszcze żadnej karty w łańcuchu bloków tego referendum.
          </p>
        </div>
      ) : (
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-labelledby="ledger-caption"
        >
          <table className="data-table">
            <caption id="ledger-caption">
              Publiczny rejestr wpisów dla tego referendum ({blocks.length}{' '}
              {blocks.length === 1 ? 'blok' : 'bloków'} — pełne hashe i podpisy
              w kolumnie „Szczegóły techniczne”)
            </caption>
            <thead>
              <tr>
                <th scope="col">Nr</th>
                <th scope="col">Kod potwierdzenia</th>
                <th scope="col">Status</th>
                <th scope="col">Szczegóły techniczne</th>
              </tr>
            </thead>
            <tbody>
              {blocks.map((block) => {
                const isHighlighted = highlightedBlockIndex === block.index

                return (
                  <tr
                    key={block.index}
                    id={`block-row-${block.index}`}
                    className={isHighlighted ? 'is-highlighted' : undefined}
                  >
                    <th scope="row" className="tabular">
                      #{block.index}
                    </th>
                    <td
                      data-label="Kod potwierdzenia"
                      className="mono ledger-commit"
                    >
                      {shortHex(block.commitmentHex)}
                    </td>
                    <td data-label="Status">
                      <BlockStatusPill status={block.status} />
                    </td>
                    <td data-label="Szczegóły techniczne">
                      <details className="cell-details">
                        <summary>Dane techniczne</summary>
                        <div className="cell-details__box">
                          <div>
                            <strong>status (surowy):</strong>{' '}
                            <span className="mono">{block.status}</span>
                          </div>
                          <div>
                            <strong>previousHash:</strong>
                            <div className="mono break-all">
                              {block.previousHash}
                            </div>
                          </div>
                          <div>
                            <strong>currentHash:</strong>
                            <div className="mono break-all">
                              {block.currentHash}
                            </div>
                          </div>
                          <div>
                            <strong>commitmentHex:</strong>
                            <div className="mono break-all">
                              {block.commitmentHex}
                            </div>
                          </div>
                          <div>
                            <strong>cleanSignature:</strong>
                            <div className="mono break-all">
                              {block.cleanSignature}
                            </div>
                          </div>
                          <div>
                            <strong>encryptedOpening:</strong>
                            <div className="mono break-all">
                              {block.encryptedOpening}
                            </div>
                          </div>
                          <div>
                            <strong>revealedSalt:</strong>
                            <div className="mono break-all">
                              {block.revealedSalt ||
                                '— (ukryta do odszyfrowania wyników)'}
                            </div>
                          </div>
                        </div>
                      </details>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <details className="disclosure">
        <summary>
          Dane kryptograficzne dla audytorów (klucze publiczne referendum)
        </summary>
        <div className="disclosure__body">
          <div className="stack stack--sm">
            <span className="field__label">
              adminModulusN (klucz ślepych podpisów RSA)
            </span>
            <p className="code-box">{referendum.adminModulusN}</p>
          </div>
          <div className="stack stack--sm">
            <span className="field__label">adminPublicExponentE</span>
            <p className="code-box">{referendum.adminPublicExponentE}</p>
          </div>
          <div className="stack stack--sm">
            <span className="field__label">
              tallyPublicKey (klucz szyfrowania kart RSA-OAEP SPKI Base64)
            </span>
            <p className="code-box">{referendum.tallyPublicKey}</p>
          </div>
        </div>
      </details>
    </>
  )
}
