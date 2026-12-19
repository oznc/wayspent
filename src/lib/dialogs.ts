import { Alert, AlertButton, Platform, ToastAndroid } from 'react-native';

// Alert.alert does nothing in a browser, so on web the same calls map to the browser's own dialogs.
// On Android and iOS these are the native Alert and Toast, unchanged.

export function showAlert(title: string, message?: string, buttons?: AlertButton[]): void {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  const text = message ? `${title}\n\n${message}` : title;
  const actions = (buttons ?? []).filter((b) => b.style !== 'cancel');
  const cancel = (buttons ?? []).find((b) => b.style === 'cancel');
  if (actions.length === 0 || (buttons ?? []).length === 1) {
    window.alert(text);
    (buttons?.[0] ?? null)?.onPress?.();
    return;
  }
  // A confirmation: OK runs the first action (e.g. "Delete trip"), Cancel runs the cancel button.
  if (window.confirm(`${text}\n\nOK = ${actions[0].text}`)) actions[0].onPress?.();
  else cancel?.onPress?.();
}

export function showToast(message: string): void {
  if (Platform.OS === 'android') {
    ToastAndroid.show(message, ToastAndroid.SHORT);
    return;
  }
  if (Platform.OS !== 'web') {
    Alert.alert(message);
    return;
  }
  const el = document.createElement('div');
  el.textContent = message;
  Object.assign(el.style, {
    position: 'fixed', left: '50%', bottom: '48px', transform: 'translateX(-50%)', zIndex: '9999',
    background: '#EEEDF2', color: '#1F1D24', padding: '10px 18px', borderRadius: '999px',
    font: '15px system-ui, sans-serif', boxShadow: '0 4px 16px rgba(0,0,0,.25)', transition: 'opacity .3s',
  } as CSSStyleDeclaration);
  document.body.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; }, 1800);
  setTimeout(() => el.remove(), 2200);
}

/** Web only: lets the browser download a file built in memory. */
export function downloadInBrowser(base64: string, fileName: string, mime: string): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
