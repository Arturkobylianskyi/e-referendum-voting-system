export const REFERENDUM_STATUS_ORDER = [
  'KEY_CEREMONY',
  'OPEN',
  'CLOSED',
  'TALLIED',
]

export const REFERENDUM_STATUS_META = {
  KEY_CEREMONY: {
    label: 'W przygotowaniu',
    badgeClass: 'pill--key-ceremony',
    showDot: false,
  },
  OPEN: {
    label: 'Otwarte',
    badgeClass: 'pill--open',
    showDot: true,
  },
  CLOSED: {
    label: 'Liczenie głosów',
    badgeClass: 'pill--closed',
    showDot: false,
  },
  TALLIED: {
    label: 'Wyniki opublikowane',
    badgeClass: 'pill--tallied',
    showDot: false,
  },
}

export function getStatusMeta(status) {
  return (
    REFERENDUM_STATUS_META[status] || {
      label: String(status || 'Nieznany'),
      badgeClass: 'pill--neutral',
      showDot: false,
    }
  )
}
