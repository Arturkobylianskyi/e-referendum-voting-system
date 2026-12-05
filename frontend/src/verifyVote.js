import { normalizeHex, verifyReceiptCommitment } from './crypto.js'

export async function evaluateVerification({
  referendum,
  commitmentInput,
  receiptVote = '',
  receiptSalt = '',
}) {
  const refId = referendum?.id ?? null
  const normQuery = normalizeHex(commitmentInput)

  if (!normQuery) {
    return {
      kind: 'warn',
      refId,
      blockIndex: null,
      chainWarning: false,
      title: 'Podaj kod potwierdzenia',
      detail:
        'Wklej kod z potwierdzenia albo wczytaj plik .json pobrany po oddaniu głosu.',
    }
  }

  if (referendum.status === 'KEY_CEREMONY') {
    return {
      kind: 'info',
      refId,
      blockIndex: null,
      chainWarning: false,
      title: 'Referendum jest jeszcze w przygotowaniu',
      detail: `Komisja pobiera udziały klucza szyfrującego (${referendum.claimedShares} z ${referendum.tallySharesTotal}). Głosowanie jeszcze się nie rozpoczęło, więc w rejestrze nie ma jeszcze żadnych kart.`,
    }
  }

  const blocks = Array.isArray(referendum.blocks) ? referendum.blocks : []
  const matched = blocks.find(
    (block) => normalizeHex(block.commitmentHex) === normQuery,
  )

  if (!matched) {
    return {
      kind: 'warn',
      refId,
      blockIndex: null,
      chainWarning: referendum.chainValid === false,
      title: 'Nie znaleziono kodu w tym referendum',
      detail:
        'Sprawdź, czy kod został wpisany bez błędów i czy wybrano właściwe referendum z listy powyżej.',
    }
  }

  const chainWarning = referendum.chainValid === false
  const hasFullReceipt = Boolean(
    receiptVote && receiptVote.trim() && receiptSalt && receiptSalt.trim(),
  )

  if (referendum.status === 'OPEN') {
    if (hasFullReceipt) {
      const commitMatches = await verifyReceiptCommitment(
        receiptVote,
        receiptSalt,
        matched.commitmentHex,
      )
      if (!commitMatches) {
        return {
          kind: 'err',
          refId,
          blockIndex: matched.index,
          chainWarning,
          title: `Niespójny plik potwierdzenia dla wpisu #${matched.index}`,
          detail:
            'Kod potwierdzenia zgadza się z rejestrem, ale obliczony lokalnie skrót SHA-256(głos:salt) z pliku .json nie odpowiada temu zobowiązaniu.',
        }
      }
    }

    return {
      kind: 'ok',
      refId,
      blockIndex: matched.index,
      chainWarning,
      title: `Twoja karta znajduje się w rejestrze (wpis #${matched.index})`,
      detail:
        'Referendum jest nadal otwarte — karta pozostaje zaszyfrowana ([SEALED]). Po zakończeniu głosowania i opublikowaniu wyników wczytaj plik potwierdzenia (.json), aby potwierdzić zgodność policzonej odpowiedzi.',
    }
  }

  if (referendum.status === 'CLOSED') {
    if (hasFullReceipt) {
      const commitMatches = await verifyReceiptCommitment(
        receiptVote,
        receiptSalt,
        matched.commitmentHex,
      )
      if (!commitMatches) {
        return {
          kind: 'err',
          refId,
          blockIndex: matched.index,
          chainWarning,
          title: `Niespójny plik potwierdzenia dla wpisu #${matched.index}`,
          detail:
            'Kod potwierdzenia zgadza się z rejestrem, ale obliczony lokalnie skrót SHA-256(głos:salt) z pliku .json nie odpowiada temu zobowiązaniu.',
        }
      }
    }

    return {
      kind: 'info',
      refId,
      blockIndex: matched.index,
      chainWarning,
      title: `Twoja karta znajduje się w rejestrze (wpis #${matched.index})`,
      detail: `Głosowanie zostało zamknięte i trwa liczenie głosów przez komisję (${referendum.submittedShares} z ${referendum.tallyThreshold} wymaganych udziałów). Karta pozostaje zaszyfrowana ([SEALED]) do zakończenia odszyfrowywania.`,
    }
  }

  // status === 'TALLIED'
  const isInvalidBlock =
    typeof matched.status === 'string' && matched.status.startsWith('[INVALID:')

  if (hasFullReceipt) {
    const commitMatches = await verifyReceiptCommitment(
      receiptVote,
      receiptSalt,
      matched.commitmentHex,
    )
    const statusMatches = matched.status === receiptVote
    const saltMatches =
      !matched.revealedSalt || matched.revealedSalt === receiptSalt

    if (commitMatches && statusMatches && saltMatches) {
      return {
        kind: 'ok',
        refId,
        blockIndex: matched.index,
        chainWarning,
        title: `Potwierdzono: Twój głos został prawidłowo policzony (wpis #${matched.index})`,
        detail: `Lokalna weryfikacja pliku potwierdzenia (SHA-256) zakończyła się pomyślnie — zobowiązanie zgadza się z blokiem #${matched.index}, a karta została policzona jako „${matched.status}”.`,
      }
    }

    if (commitMatches && isInvalidBlock) {
      return {
        kind: 'err',
        refId,
        blockIndex: matched.index,
        chainWarning,
        title: `Karta z wpisu #${matched.index} została oznaczona jako nieważna`,
        detail: `Zobowiązanie SHA-256 z pliku potwierdzenia zgadza się z blokiem #${matched.index}, jednak podczas liczenia karta otrzymała status ${matched.status}.`,
      }
    }

    return {
      kind: 'err',
      refId,
      blockIndex: matched.index,
      chainWarning,
      title: `Wykryto niezgodność dla wpisu #${matched.index}`,
      detail: `Dane z pliku potwierdzenia nie zgadzają się z zapisem w rejestrze (${matched.status}). Upewnij się, że wczytujesz właściwy plik .json dla tego referendum.`,
    }
  }

  if (isInvalidBlock) {
    return {
      kind: 'warn',
      refId,
      blockIndex: matched.index,
      chainWarning,
      title: `Twoja karta znajduje się w rejestrze (wpis #${matched.index}) — oznaczona jako nieważna`,
      detail: `Zapisany status: ${matched.status}. Wczytaj plik potwierdzenia (.json), aby zweryfikować lokalnie skrót SHA-256.`,
    }
  }

  return {
    kind: 'ok',
    refId,
    blockIndex: matched.index,
    chainWarning,
    title: `Twoja karta znajduje się w rejestrze (wpis #${matched.index})`,
    detail: `Zapisana odpowiedź w rejestrze: „${matched.status}”. Aby dodatkowo potwierdzić w przeglądarce zgodność zobowiązania SHA-256(głos:salt), wczytaj pobrany wcześniej plik potwierdzenia (.json).`,
  }
}

export function parseReceiptJson(rawText) {
  const data = JSON.parse(String(rawText || ''))
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Plik potwierdzenia musi zawierać obiekt JSON.')
  }
  const commitmentHex =
    typeof data.commitmentHex === 'string' ? data.commitmentHex.trim() : ''
  if (!commitmentHex) {
    throw new Error('Brak pola commitmentHex w pliku potwierdzenia.')
  }
  const referendumId =
    data.referendumId !== undefined &&
    data.referendumId !== null &&
    String(data.referendumId).trim() !== ''
      ? Number(data.referendumId)
      : null
  return {
    referendumId: Number.isFinite(referendumId) ? referendumId : null,
    commitmentHex,
    vote: typeof data.vote === 'string' ? data.vote : '',
    salt: typeof data.salt === 'string' ? data.salt : '',
  }
}
