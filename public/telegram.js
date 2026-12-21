// Telegram Mini App SDK helper with graceful fallback for regular browsers.
const tg = typeof window !== 'undefined' ? window.Telegram?.WebApp : null;

export const isTelegram = Boolean(tg && (tg.initData || tg.platform && tg.platform !== 'unknown'));

let backHandler = null;

function applySafeAreas() {
  if (!tg) return;
  const root = document.documentElement.style;
  const safe = tg.safeAreaInset || {};
  const content = tg.contentSafeAreaInset || {};
  const top = (safe.top || 0) + (content.top || 0);
  const bottom = (safe.bottom || 0) + (content.bottom || 0);
  if (top > 0) root.setProperty('--tg-safe-top', `${top}px`);
  if (bottom > 0) root.setProperty('--tg-safe-bottom', `${bottom}px`);
  if (tg.viewportStableHeight) {
    root.setProperty('--tg-viewport-stable-height', `${tg.viewportStableHeight}px`);
  }
}

function hasManualTheme() {
  try {
    const s = localStorage.getItem('medx_theme');
    return s === 'dark' || s === 'light';
  } catch {
    return false;
  }
}

export function initTelegram(onBack) {
  if (!tg) return { isTelegram: false, user: null, platform: 'web' };
  backHandler = onBack;

  if (isTelegram) {
    document.documentElement.classList.add('tg-app');
    const isDark = hasManualTheme() ? localStorage.getItem('medx_theme') === 'dark' : tg.colorScheme === 'dark';
    document.documentElement.classList.toggle('tg-dark', isDark);
  }

  try {
    tg.ready();
    if (isTelegram) {
      tg.expand();
      if (typeof tg.disableVerticalSwipes === 'function') {
        tg.disableVerticalSwipes();
      }
      const isDark = document.documentElement.classList.contains('theme-dark') || (!hasManualTheme() && tg.colorScheme === 'dark');
      tg.setHeaderColor?.(isDark ? '#080d14' : '#f6f8fb');
      tg.setBackgroundColor?.(isDark ? '#080d14' : '#f6f8fb');
      tg.setBottomBarColor?.(isDark ? '#0f1723' : '#ffffff');
    }
  } catch {
    // Ignore unsupported methods on older Telegram clients.
  }

  applySafeAreas();
  try {
    tg.onEvent?.('viewportChanged', applySafeAreas);
    tg.onEvent?.('safeAreaChanged', applySafeAreas);
    tg.onEvent?.('contentSafeAreaChanged', applySafeAreas);
    tg.onEvent?.('themeChanged', () => {
      if (hasManualTheme()) return;
      const dark = tg.colorScheme === 'dark';
      document.documentElement.classList.toggle('theme-dark', dark);
      document.documentElement.classList.toggle('tg-dark', dark);
      try {
        tg.setHeaderColor?.(dark ? '#080d14' : '#f6f8fb');
        tg.setBackgroundColor?.(dark ? '#080d14' : '#f6f8fb');
        tg.setBottomBarColor?.(dark ? '#0f1723' : '#ffffff');
      } catch {}
    });
    if (tg.BackButton && backHandler) {
      tg.BackButton.onClick(() => backHandler());
    }
  } catch {}

  return {
    isTelegram,
    user: tg.initDataUnsafe?.user || null,
    platform: tg.platform || 'web',
    initData: tg.initData || '',
  };
}

export function setBackButtonVisible(visible) {
  if (!isTelegram || !tg?.BackButton) return;
  try {
    if (visible) tg.BackButton.show();
    else tg.BackButton.hide();
  } catch {}
}

export function haptic(type = 'light') {
  if (!isTelegram || !tg?.HapticFeedback) return;
  try {
    if (type === 'success' || type === 'error' || type === 'warning') {
      tg.HapticFeedback.notificationOccurred(type);
    } else if (type === 'selection') {
      tg.HapticFeedback.selectionChanged();
    } else {
      tg.HapticFeedback.impactOccurred(type);
    }
  } catch {}
}

export function supportsNativeQrScanner() {
  return Boolean(isTelegram && typeof tg?.showScanQrPopup === 'function');
}

export function scanQrNative(text = 'Retsept QR-kodini skanerlang') {
  return new Promise((resolve, reject) => {
    if (!supportsNativeQrScanner()) {
      reject(new Error('Telegram QR skaneri mavjud emas'));
      return;
    }
    let settled = false;
    const onClosed = () => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
      try { tg.offEvent?.('scanQrPopupClosed', onClosed); } catch {}
    };
    try {
      tg.onEvent?.('scanQrPopupClosed', onClosed);
      tg.showScanQrPopup({ text }, (raw) => {
        if (!settled) {
          settled = true;
          try { tg.offEvent?.('scanQrPopupClosed', onClosed); } catch {}
          try { tg.closeScanQrPopup?.(); } catch {}
          resolve(String(raw || '').trim());
        }
        return true;
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        try { tg.offEvent?.('scanQrPopupClosed', onClosed); } catch {}
        reject(err);
      }
    }
  });
}

export function getTelegramUser() {
  return tg?.initDataUnsafe?.user || null;
}

export function closeTelegramApp() {
  if (isTelegram) {
    try { tg.close(); } catch {}
  }
}
